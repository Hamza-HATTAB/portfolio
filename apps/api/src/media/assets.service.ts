import {
  ConflictException, Injectable, Logger, NotFoundException, PreconditionFailedException,
  StreamableFile, UnprocessableEntityException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { mkdir, open, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Readable } from 'node:stream';
import type { Request } from 'express';
import { z } from 'zod';
import sharp from 'sharp';
import { BlobEvidence } from './blob-evidence';
import type { Principal } from '../auth/decorators';
import { demoReplayEnabled } from '../demo/demo-config';
import { demoManifest, demoWorkspace, fixtureFile, fixtureId } from '../demo/demo-manifest';
import { requireLocalReplay } from '../demo/fixture-registry';
import type { EvidenceAsset } from '../generated/prisma/client';
import { prisma } from '../lib/prisma';

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const MAX_DECODE_PIXELS = 16_000_000;
const UPLOAD_TTL_MS = 15 * 60 * 1000;

export const createAssetSchema = z.object({
  product: z.string().trim().min(1).max(80),
  mime: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  byteLength: z.number().int().min(1).max(MAX_UPLOAD_BYTES),
}).strict();

const mimeSignatures = {
  jpeg: Buffer.from('ffd8ff', 'hex'),
  png: Buffer.from('89504e470d0a1a0a', 'hex'),
  riff: Buffer.from('RIFF'),
  webp: Buffer.from('WEBP'),
};

function detectMime(content: Buffer) {
  if (content.subarray(0, 3).equals(mimeSignatures.jpeg)) return 'image/jpeg';
  if (content.subarray(0, 8).equals(mimeSignatures.png)) return 'image/png';
  if (content.subarray(0, 4).equals(mimeSignatures.riff)
    && content.subarray(8, 12).equals(mimeSignatures.webp)) {
    return 'image/webp';
  }
  return null;
}

async function readContent(request: Request, byteLength: number): Promise<Buffer> {
  const declared = request.get('Content-Length');
  if (declared !== undefined && Number(declared) !== byteLength) {
    throw new UnprocessableEntityException('Content length does not match the upload reservation');
  }

  const content = Buffer.alloc(byteLength);
  let received = 0;
  // The response can still report 422 if a chunked upload exceeds its reservation.
  for await (const chunk of request.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    if (received + chunk.length > byteLength) {
      throw new UnprocessableEntityException('Content length exceeds the upload reservation');
    }
    chunk.copy(content, received);
    received += chunk.length;
  }
  if (received !== byteLength) {
    throw new UnprocessableEntityException('Content length does not match the upload reservation');
  }
  return content;
}

interface AssetContext {
  workspaceId: string;
  principal: Principal;
  requestId: string;
}

@Injectable()
export class AssetsService {
  private readonly directory = resolve(process.env.EVIDENCE_STORAGE_DIR || './var/evidence');
  private readonly blob = process.env.EVIDENCE_BLOB_CONTAINER_URL
    ? new BlobEvidence(process.env.EVIDENCE_BLOB_CONTAINER_URL) : undefined;
  private readonly logger = new Logger(AssetsService.name);

  async create(input: z.infer<typeof createAssetSchema>, { workspaceId, principal, requestId }: AssetContext) {
    const id = randomUUID();
    const expiresAt = new Date(Date.now() + UPLOAD_TTL_MS);
    await prisma.$transaction([
      prisma.evidenceAsset.create({
        data: { ...input, id, workspaceId, objectKey: id, expiresAt, createdById: principal.id },
      }),
      prisma.auditEvent.create({
        data: {
          workspaceId,
          actorType: principal.type,
          actorId: principal.id,
          requestId,
          action: 'evidence.reserve',
          entityType: 'EvidenceAsset',
          entityId: id,
          entityVersion: 1,
          after: { ...input, expiresAt: expiresAt.toISOString(), status: 'PENDING' },
        },
      }),
    ]);
    return {
      id,
      uploadUrl: `/v1/workspaces/${encodeURIComponent(workspaceId)}/assets/${id}/content`,
      expiresAt,
    };
  }

  async installDemoPng(id: string, product: 'rayon' | 'allergen', content: Buffer, context: AssetContext) {
    requireLocalReplay(context.workspaceId);
    const input = createAssetSchema.parse({ product,
      mime: 'image/png', byteLength: content.length });
    const { workspaceId, principal, requestId } = context;
    const existing = await prisma.evidenceAsset.findUnique({ where: { id, workspaceId } });
    if (existing?.status === 'READY') {
      if (existing.product !== input.product || existing.sha256 !== createHash('sha256').update(content).digest('hex')) {
        throw new ConflictException('Stored demonstration asset does not match its manifest');
      }
      const path = this.blob ? await this.blob.open(existing.objectKey) : await this.openLocal(existing.objectKey);
      if (path) {
        path.destroy();
        return existing;
      }
      const mime = detectMime(content);
      if (mime !== existing.mime || !mime) throw new ConflictException('Stored demo evidence MIME does not match');
      await this.decodeDimensions(content);
      if (this.blob) await this.blob.write(existing.objectKey, content, mime);
      else await this.storeLocal(existing.objectKey, content);
      return existing;
    }
    const expiresAt = new Date(Date.now() + UPLOAD_TTL_MS);
    const asset = await prisma.evidenceAsset.upsert({
      where: { id, workspaceId },
      create: { ...input, id, workspaceId, objectKey: id, expiresAt, createdById: principal.id },
      update: { expiresAt },
    });
    await this.storeVerified(asset, content, { workspaceId, principal, requestId });
    return prisma.evidenceAsset.findUniqueOrThrow({ where: { id, workspaceId } });
  }

  async upload(id: string, request: Request, { workspaceId, principal, requestId }: AssetContext) {
    const asset = await prisma.evidenceAsset.findUnique({ where: { id, workspaceId } });
    if (!asset) throw new NotFoundException('Evidence asset was not found');
    if (asset.status !== 'PENDING') throw new ConflictException('Evidence content is already stored');
    if (!asset.expiresAt || asset.expiresAt <= new Date()) {
      throw new PreconditionFailedException('Upload reservation has expired');
    }
    const mime = request.get('Content-Type')?.trim().toLowerCase();
    const encoding = request.get('Content-Encoding')?.trim().toLowerCase();
    if ((mime !== asset.mime && mime !== 'application/octet-stream') || (encoding && encoding !== 'identity')) {
      throw new UnprocessableEntityException('Content type or encoding does not match the upload reservation');
    }
    if (!asset.byteLength || asset.byteLength < 0 || asset.byteLength > MAX_UPLOAD_BYTES) {
      throw new UnprocessableEntityException('Invalid upload reservation size');
    }

    const content = await readContent(request, asset.byteLength);
    return this.storeVerified(asset, content, { workspaceId, principal, requestId });
  }

  private async storeVerified(asset: EvidenceAsset, content: Buffer, { workspaceId, principal, requestId }: AssetContext) {
    const { id } = asset;
    const verifiedMime = detectMime(content);
    if (!verifiedMime || verifiedMime !== asset.mime) {
      throw new UnprocessableEntityException('Image bytes do not match the declared MIME type');
    }
    const dimensions = await this.decodeDimensions(content);
    const sha256 = createHash('sha256').update(content).digest('hex');
    const objectKey = randomUUID();
    if (this.blob) {
      await this.blob.write(objectKey, content, verifiedMime);
    } else {
      await this.storeLocal(objectKey, content);
    }

    let result: 'READY' | 'CONFLICT' | 'EXPIRED';
    try {
      result = await prisma.$transaction(async (tx) => {
        const updated = await tx.evidenceAsset.updateMany({
          where: { id, workspaceId, status: 'PENDING', expiresAt: { gt: new Date() } },
          data: { ...dimensions, objectKey, status: 'READY', sha256, mime: verifiedMime, byteLength: content.length },
        });
        if (!updated.count) {
          const current = await tx.evidenceAsset.findUnique({ where: { id, workspaceId } });
          return current?.status === 'PENDING' ? 'EXPIRED' : 'CONFLICT';
        }
        await tx.auditEvent.create({
          data: {
            workspaceId,
            actorType: principal.type,
            actorId: principal.id,
            requestId,
            action: 'evidence.store',
            entityType: 'EvidenceAsset',
            entityId: id,
            entityVersion: 2,
            before: { status: 'PENDING' },
            after: { status: 'READY', sha256, mime: verifiedMime, byteLength: content.length },
          },
        });
        return 'READY';
      });
    } catch (error) {
      // If PostgreSQL disconnected while committing, the file may already be referenced.
      this.logger.error(`Could not confirm custody commit for evidence asset ${id}`);
      throw error;
    }

    if (result !== 'READY') {
      await this.removeUnclaimedObject(objectKey);
      if (result === 'EXPIRED') throw new PreconditionFailedException('Upload reservation has expired');
      throw new ConflictException('Evidence content is already stored');
    }
    return { id, sha256, status: result };
  }

  async view(id: string, workspaceId: string) {
    return (await this.openVerified(id, workspaceId)).stream;
  }

  async openVerified(id: string, workspaceId: string) {
    const asset = await prisma.evidenceAsset.findUnique({ where: { id, workspaceId, status: 'READY' } });
    if (!asset?.mime || !asset.byteLength || !/^[a-f0-9-]{36}$/.test(asset.objectKey)) {
      throw new NotFoundException('Evidence content was not found');
    }
    let content: Readable | Buffer | null = (this.blob
      ? await this.blob.open(asset.objectKey) : await this.openLocal(asset.objectKey)) ?? null;
    if (!content && workspaceId === demoWorkspace && demoReplayEnabled()) {
      const entry = demoManifest().assets.find(item => fixtureId(item.key) === id);
      if (entry) {
        const bytes = fixtureFile(entry.path);
        if (createHash('sha256').update(bytes).digest('hex') === asset.sha256) content = bytes;
      }
    }
    if (!content) throw new NotFoundException('Evidence content was not found');
    const stream = Buffer.isBuffer(content)
      ? new StreamableFile(content, { type: asset.mime, length: asset.byteLength })
      : new StreamableFile(content, { type: asset.mime, length: asset.byteLength });
    return { stream, sha256: asset.sha256 };
  }

  private async decodeDimensions(content: Buffer) {
    try {
      const image = sharp(content, { limitInputPixels: MAX_DECODE_PIXELS, failOn: 'error' });
      const { width, height, pages } = await image.metadata();
      if (!width || !height || width * height > MAX_DECODE_PIXELS || (pages ?? 1) !== 1) {
        throw new Error('Invalid image dimensions or frame count');
      }
      await image.resize(1, 1, { fit: 'fill', fastShrinkOnLoad: false }).toBuffer();
      return { width, height };
    } catch {
      throw new UnprocessableEntityException('Image could not be decoded within the supported limits');
    }
  }

  private async storeLocal(key: string, content: Buffer) {
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    await writeFile(join(this.directory, key), content, { flag: 'wx', mode: 0o600, flush: true }).catch(async (error) => {
      if (error.code !== 'EEXIST') await this.removeUnclaimedObject(key);
      throw error;
    });
  }

  private async openLocal(key: string) {
    const file = await open(join(this.directory, key), constants.O_RDONLY | constants.O_NOFOLLOW).catch((error) => {
      if (error.code === 'ENOENT' || error.code === 'EACCES') return null;
      throw error;
    });
    return file?.createReadStream();
  }

  private async removeUnclaimedObject(key: string) {
    try {
      if (this.blob) await this.blob.remove(key);
      else await unlink(join(this.directory, key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.logger.warn('Could not remove unclaimed evidence content');
    }
  }
}
