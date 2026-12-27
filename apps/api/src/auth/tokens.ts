import { createHmac, timingSafeEqual } from 'node:crypto';

export const DEMO_ISSUER = 'urn:portfolio:demo-session';
export const DEMO_SUBJECT = 'legacy-demo-operator';
export const DEMO_MANAGER_SUBJECT = 'legacy-demo-manager';
export const SESSION_COOKIE = 'portfolio_dev_session';
export const SESSION_SECONDS = 60 * 60;

interface Claims {
  iss: string;
  sub: string;
  name?: string;
  exp: number;
}

interface TokenOptions {
  secret: string | Buffer;
  issuer: string;
  audience?: string;
}

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const mac = (value: string, secret: TokenOptions['secret']) =>
  createHmac('sha256', secret).update(value).digest();

export function signSession(claims: Claims, secret: TokenOptions['secret']) {
  const data = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(claims)}`;
  return `${data}.${mac(data, secret).toString('base64url')}`;
}

export function verifyToken(token: string, { secret, issuer, audience }: TokenOptions): Claims | null {
  const parts = token.split('.');
  if (token.length > 8192 || parts.length !== 3 || parts.some((part) => !/^[\w-]+$/.test(part))) {
    return null;
  }
  const [header, payload, signature] = parts;
  const actual = Buffer.from(signature, 'base64url');
  const expected = mac(`${header}.${payload}`, secret);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;

  try {
    const metadata = JSON.parse(Buffer.from(header, 'base64url').toString('utf8'));
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    const now = Math.floor(Date.now() / 1000);
    if (metadata.alg !== 'HS256' || metadata.crit !== undefined
      || claims.iss !== issuer || typeof claims.sub !== 'string' || !claims.sub.trim()
      || claims.sub.length > 255 || !Number.isSafeInteger(claims.exp) || claims.exp <= now
      || (claims.nbf !== undefined && (!Number.isSafeInteger(claims.nbf) || claims.nbf > now))
      || (audience && claims.aud !== audience
        && !(Array.isArray(claims.aud) && claims.aud.includes(audience)))) {
      return null;
    }

    return {
      iss: issuer,
      sub: claims.sub,
      name: typeof claims.name === 'string' ? claims.name.slice(0, 255) : undefined,
      exp: claims.exp,
    };
  } catch {
    return null;
  }
}
