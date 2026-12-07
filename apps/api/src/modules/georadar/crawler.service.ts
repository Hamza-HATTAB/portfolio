import { Injectable } from '@nestjs/common';
import { parseGeoRobots } from '@portfolio/contracts';
import { Resolver } from 'node:dns/promises';
import type { IncomingMessage } from 'node:http';
import { request } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import type { GeoFetchStatus } from '../../generated/prisma/enums';
import {
  decideRobots, extractPageSnapshot, GEO_CRAWLER_AGENT, type RobotsDecision, type RobotsEvaluator,
} from './page-facts';

const maxDecodedBytes = 1024 * 1024;
const maxRedirects = 3;
const crawlTimeMs = 20_000;

type FetchMode = 'html' | 'robots';
type FetchResult = {
  status: GeoFetchStatus;
  finalUrl?: string;
  httpStatus?: number;
  body?: Buffer;
  text?: string;
  robots?: RobotsDecision;
};

export type CrawlPage = {
  requestedUrl: string;
  finalUrl?: string;
  httpStatus?: number;
  fetchStatus: GeoFetchStatus;
  fetchedAt: Date;
  robotsDecision: RobotsDecision;
  snapshot?: ReturnType<typeof extractPageSnapshot>;
};

const nonPublicIPv4 = new BlockList();
for (const [network, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['168.63.129.16', 32], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
] as const) nonPublicIPv4.addSubnet(network, bits, 'ipv4');

const globalIPv6 = new BlockList();
globalIPv6.addSubnet('2000::', 3, 'ipv6');
const nonPublicIPv6 = new BlockList();
for (const [network, bits] of [
  ['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20],
] as const) nonPublicIPv6.addSubnet(network, bits, 'ipv6');

export function isPublicGeoAddress(address: string) {
  const family = isIP(address);
  if (family === 4) return !nonPublicIPv4.check(address, 'ipv4');
  return family === 6 && !address.includes('%') &&
    globalIPv6.check(address, 'ipv6') && !nonPublicIPv6.check(address, 'ipv6');
}

class CrawlError extends Error {
  constructor(readonly status: GeoFetchStatus) { super(status); }
}

export function parseGeoUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new CrawlError('BLOCKED_SSRF');
  }

  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (url.protocol !== 'https:' || (url.port && url.port !== '443') || url.username || url.password ||
    url.href.length > 4096 || !host ||
    (isIP(host) ? !isPublicGeoAddress(host) :
      !host.includes('.') || /(?:^|\.)(?:localhost|local|internal|invalid|test|onion)$/i.test(host))) {
    throw new CrawlError('BLOCKED_SSRF');
  }
  if (!isIP(host)) url.hostname = host;
  url.hash = '';
  return url;
}

export function geoCanonicalHost(url: URL) {
  return url.hostname.replace(/^www\./, '');
}

type ResolveAddresses = (host: string, signal: AbortSignal) => Promise<string[]>;

async function resolveBothFamilies(host: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const resolver = new Resolver();
  const cancel = () => resolver.cancel();
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const queries = await Promise.allSettled([resolver.resolve4(host), resolver.resolve6(host)]);
    signal.throwIfAborted();
    return queries.flatMap((result) => {
      if (result.status === 'fulfilled') return result.value;
      if (['ENODATA', 'ENOTFOUND'].includes((result.reason as NodeJS.ErrnoException).code ?? '')) return [];
      throw result.reason;
    });
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}

export async function resolvePublicGeoAddress(url: URL, signal: AbortSignal, resolve: ResolveAddresses = resolveBothFamilies) {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host) ? [host] : await resolve(host, signal);
  if (!addresses.length) throw new CrawlError('NETWORK_ERROR');
  if (!addresses.every(isPublicGeoAddress)) throw new CrawlError('BLOCKED_SSRF');
  return addresses[0];
}

function requestPinned(url: URL, address: string, mode: FetchMode, signal: AbortSignal) {
  return new Promise<IncomingMessage>((resolve, reject) => {
    const family = isIP(address);
    const req = request(url, {
      agent: false,
      signal,
      family,
      lookup: (_host, _options, callback) => callback(null, address, family),
      headers: {
        'User-Agent': GEO_CRAWLER_AGENT,
        Accept: mode === 'html' ? 'text/html, application/xhtml+xml' : 'text/plain',
        'Accept-Encoding': 'gzip, deflate, br',
      },
    }, resolve);
    req.once('error', reject);
    req.end();
  });
}

function decodeBody(response: IncomingMessage, mime: string, signal: AbortSignal) {
  const encoding = response.headers['content-encoding']?.trim().toLowerCase();
  const decoders = {
    gzip: createGunzip, deflate: createInflate, br: createBrotliDecompress,
  } as const;
  const decoder = encoding && Object.hasOwn(decoders, encoding)
    ? decoders[encoding as keyof typeof decoders]()
    : undefined;
  if (encoding && encoding !== 'identity' && !decoder) throw new CrawlError('UNSUPPORTED_CONTENT');

  const chunks: Buffer[] = [];
  let size = 0;
  const sink = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      size += chunk.length;
      if (size > maxDecodedBytes) return callback(new CrawlError('TOO_LARGE'));
      chunks.push(chunk);
      callback();
    },
  });
  const streams = decoder ? [response, decoder, sink] : [response, sink];
  return pipeline(streams, { signal }).then(() => {
    const body = Buffer.concat(chunks, size);
    const charset = /;\s*charset\s*=\s*"?([^;"\s]+)/i.exec(mime)?.[1] ?? 'utf-8';
    let text: string;
    try {
      text = new TextDecoder(charset).decode(body);
    } catch {
      throw new CrawlError('UNSUPPORTED_CONTENT');
    }
    if (Buffer.byteLength(text) > maxDecodedBytes) throw new CrawlError('TOO_LARGE');
    return { body, text };
  });
}

const redirects = new Set([301, 302, 303, 307, 308]);

async function fetchPage(
  requestedUrl: string,
  mode: FetchMode,
  signal: AbortSignal,
  robotsFor?: (url: URL) => Promise<RobotsDecision>,
  allowedOrigin?: string,
): Promise<FetchResult> {
  let current = requestedUrl;
  let finalUrl: string | undefined;
  let httpStatus: number | undefined;
  let robots: RobotsDecision | undefined;
  try {
    for (let hop = 0; ; hop++) {
      signal.throwIfAborted();
      const url = parseGeoUrl(current);
      if (allowedOrigin && url.origin !== allowedOrigin) throw new CrawlError('BLOCKED_SSRF');
      const address = await resolvePublicGeoAddress(url, signal);
      robots = await robotsFor?.(url);
      if (robots?.crawler === 'disallowed' || robots?.crawler === 'unknown') {
        throw new CrawlError('BLOCKED_ROBOTS');
      }

      finalUrl = url.href;
      httpStatus = undefined;
      const response = await requestPinned(url, address, mode, signal);
      try {
        httpStatus = response.statusCode;
        if (httpStatus && redirects.has(httpStatus) && response.headers.location) {
          if (hop === maxRedirects) throw new CrawlError('REDIRECT_LIMIT');
          try {
            current = new URL(response.headers.location, url).href;
          } catch {
            throw new CrawlError('BLOCKED_SSRF');
          }
          continue;
        }
        if (httpStatus === 404 || httpStatus === 410) throw new CrawlError('NOT_FOUND');
        if (!httpStatus || httpStatus < 200 || httpStatus >= 300) throw new CrawlError('HTTP_ERROR');

        const contentType = response.headers['content-type'] ?? '';
        const mime = contentType.split(';', 1)[0].trim().toLowerCase();
        if (mode === 'html' ? !['text/html', 'application/xhtml+xml'].includes(mime) :
          mime !== 'text/plain') throw new CrawlError('UNSUPPORTED_CONTENT');

        return { status: 'OK', finalUrl, httpStatus, robots, ...await decodeBody(response, contentType, signal) };
      } finally {
        response.destroy();
      }
    }
  } catch (error) {
    const status = signal.aborted ? 'TIMEOUT' : error instanceof CrawlError ? error.status : 'NETWORK_ERROR';
    return { status, finalUrl, httpStatus, robots };
  }
}

@Injectable()
export class GeoCrawlerService {
  async crawl(homeUrl: string): Promise<CrawlPage[]> {
    const signal = AbortSignal.timeout(crawlTimeMs);
    const policies = new Map<string, { status: GeoFetchStatus; evaluate?: RobotsEvaluator }>();
    const robotsFor = async (url: URL) => {
      let policy = policies.get(url.origin);
      if (!policy) {
        const result = await fetchPage(new URL('/robots.txt', url).href, 'robots', signal);
        policy = {
          status: result.status,
          evaluate: result.status === 'OK' || result.status === 'NOT_FOUND'
            ? parseGeoRobots(result.text ?? '') : undefined,
        };
        policies.set(url.origin, policy);
      }
      return decideRobots(url, policy.status, policy.evaluate);
    };

    const read = async (requestedUrl: string, origin?: string): Promise<CrawlPage> => {
      const result = await fetchPage(requestedUrl, 'html', signal, robotsFor, origin);
      const robotsDecision = result.robots ?? { fetchStatus: result.status, crawler: 'unknown', bots: {} };
      return {
        requestedUrl,
        finalUrl: result.finalUrl,
        httpStatus: result.httpStatus,
        fetchStatus: result.status,
        fetchedAt: new Date(),
        robotsDecision,
        snapshot: result.body && result.finalUrl && result.text !== undefined
          ? extractPageSnapshot(result.text, result.body, result.finalUrl, robotsDecision) : undefined,
      };
    };

    const home = await read(homeUrl);
    const pages = [home];
    if (!home.snapshot || !home.finalUrl || signal.aborted) return pages;

    const finalHome = new URL(home.finalUrl);
    const baseHref = home.snapshot.baseHref;
    const linkBase = baseHref && URL.canParse(baseHref, finalHome) ? new URL(baseHref, finalHome) : finalHome;
    const seen = new Set([home.requestedUrl, home.finalUrl]);
    for (const href of home.snapshot.links) {
      let url: URL;
      try {
        url = parseGeoUrl(new URL(href, linkBase).href);
      } catch {
        continue;
      }
      if (url.origin !== finalHome.origin || seen.has(url.href) || url.pathname === '/robots.txt') continue;
      seen.add(url.href);
      const page = await read(url.href, finalHome.origin);
      pages.push(page);
      if (page.finalUrl) seen.add(page.finalUrl);
      if (pages.length === 3 || signal.aborted) break;
    }
    return pages;
  }
}
