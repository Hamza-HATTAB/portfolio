import { ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Request } from 'express';
import { prisma } from '../lib/prisma';
import { LEGACY_WORKSPACE_ID } from '../lib/workspace';
import type { Principal } from './decorators';
import {
  DEMO_ISSUER, DEMO_MANAGER_SUBJECT, DEMO_SUBJECT, SESSION_SECONDS, signSession, verifyToken,
} from './tokens';
import { corsOrigins } from '../lib/cors';
import { hostedDemoSeedEnabled, localDemoEnabled } from '../demo/demo-config';

export function checkBrowserOrigin(request: Request) {
  const origin = request.get('Origin');
  if (origin && origin !== `${request.protocol}://${request.get('Host')}` && !corsOrigins().includes(origin)) {
    throw new ForbiddenException('Request origin is not allowed');
  }
}

@Injectable()
export class AuthService {
  private demoSigningKey() {
    const secret = process.env.AUTH_DEMO_SECRET;
    return secret && Buffer.byteLength(secret) >= 32 ? secret : undefined;
  }

  demoEnabled() {
    return process.env.ALLOW_DEMO_AUTH === 'true';
  }

  async bearer(token: string): Promise<Principal | null> {
    const secret = process.env.AUTH_JWT_SECRET;
    const issuer = process.env.AUTH_JWT_ISSUER;
    if (!secret || Buffer.byteLength(secret) < 32 || !issuer || issuer === DEMO_ISSUER) return null;
    const claims = verifyToken(token, { secret, issuer, audience: process.env.AUTH_JWT_AUDIENCE });
    if (!claims) return null;

    const identity = { issuer: claims.iss, subject: claims.sub };
    const where = { issuer_subject: identity };
    const select = { id: true };
    const displayName = claims.name || claims.sub;
    const user = await prisma.user.findUnique({ where, select })
      ?? await prisma.user.upsert({
        where, select, create: { ...identity, displayName }, update: { displayName },
      });
    return { type: 'USER', id: user.id };
  }

  async apiKey(token: string): Promise<Principal | null> {
    const match = /^([A-Za-z0-9_-]{1,64})\.([A-Za-z0-9_-]{32,256})$/.exec(token);
    if (!match) return null;
    const [, prefix, secret] = match;
    const key = await prisma.apiKey.findUnique({
      where: {
        keyHash: createHash('sha256').update(secret).digest('hex'),
        prefix,
        active: true,
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      select: { id: true, workspaceId: true, scopes: true },
    });
    return key && { type: 'API_KEY', ...key };
  }

  async session(token: string): Promise<Principal | null> {
    const secret = this.demoSigningKey();
    if (!this.demoEnabled() || !secret) return null;
    const claims = verifyToken(token, { secret, issuer: DEMO_ISSUER });
    if (!claims || (claims.sub !== DEMO_SUBJECT && !(localDemoEnabled() && claims.sub === DEMO_MANAGER_SUBJECT))) return null;

    const user = await prisma.user.findUnique({
      where: { issuer_subject: { issuer: DEMO_ISSUER, subject: claims.sub } },
      select: { id: true },
    });
    return user && { type: 'USER', id: user.id, workspaceId: LEGACY_WORKSPACE_ID, demo: true };
  }

  async issueDemoSession(requestId: string, operator = false) {
    if (!this.demoEnabled()) throw new NotFoundException('Demo session endpoint is disabled');
    const secret = this.demoSigningKey();
    if (!secret) throw new ServiceUnavailableException('Set a stable AUTH_DEMO_SECRET of at least 32 bytes in the local API environment');
    const manager = localDemoEnabled() && !operator;
    const subject = manager ? DEMO_MANAGER_SUBJECT : DEMO_SUBJECT;
    const membership = await this.provisionDemoIdentity(requestId, manager);
    return {
      workspaceId: membership.workspaceId,
      role: membership.role,
      demo: true,
      token: signSession({
        iss: DEMO_ISSUER, sub: subject, exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS,
      }, secret),
    };
  }

  async provisionDemoIdentity(requestId: string, manager: boolean) {
    if (!this.demoEnabled() || (manager && !localDemoEnabled() && !hostedDemoSeedEnabled())) {
      throw new NotFoundException('Demo identity provisioning is disabled');
    }
    const identity = { issuer: DEMO_ISSUER, subject: manager ? DEMO_MANAGER_SUBJECT : DEMO_SUBJECT };
    const displayName = manager ? 'Responsable de démonstration (identité fictive)' : 'Demo operator';
    return prisma.$transaction(async (tx) => {
      await tx.user.createMany({ data: { ...identity, displayName }, skipDuplicates: true });
      const user = await tx.user.findUniqueOrThrow({ where: { issuer_subject: identity } });
      const created = await tx.membership.createMany({
        data: { userId: user.id, workspaceId: LEGACY_WORKSPACE_ID, role: manager ? 'MANAGER' : 'OPERATOR' },
        skipDuplicates: true,
      });
      const membership = await tx.membership.findUniqueOrThrow({
        where: { workspaceId_userId: { workspaceId: LEGACY_WORKSPACE_ID, userId: user.id } },
      });
      if (membership.revokedAt) throw new ForbiddenException('Demo membership is revoked');
      if (created.count) {
        await tx.auditEvent.create({
          data: {
            workspaceId: membership.workspaceId,
            actorType: 'USER',
            actorId: user.id,
            action: 'membership.grant',
            entityType: 'Membership',
            entityId: membership.id,
            entityVersion: 1,
            requestId,
            after: { role: membership.role, userId: user.id },
            reason: 'Demo session',
          },
        });
      }
      return membership;
    });
  }
}
