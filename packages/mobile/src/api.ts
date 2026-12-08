import { fetch as expoFetch } from 'expo/fetch';
import { Platform } from 'react-native';

const configuredUrl = process.env.EXPO_PUBLIC_API_URL;
const apiOrigin = (configuredUrl ?? (Platform.OS === 'android' ? 'http://10.0.2.2:3001' : 'http://localhost:3001')).replace(/\/+$/, '');

export type Credentials = { workspaceId: string; token: string };
export type Session = Credentials & { userId: string; role: string };
export type Client = ReturnType<typeof createClient>;
export type Enqueued = { id: string; status: string };

export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export function messageFor(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 401) return 'Session expirée. Reconnectez-vous dans « Espace de travail ».';
    if (error.status === 403) return 'Votre rôle ne permet pas cette action dans cet espace.';
    if (error.status === 412) return 'La version a changé. Rechargez la fiche et vérifiez vos décisions.';
    return error.message;
  }
  if (error instanceof TypeError) return 'Connexion au service impossible. Réessayez une fois connecté.';
  return error instanceof Error ? error.message : 'Une erreur inattendue est survenue.';
}

export const pathId = encodeURIComponent;
export const recordKey = (product: string, session: Session, ...parts: string[]) =>
  JSON.stringify([product, session.workspaceId, session.userId, ...parts]);

export function newOperationKey() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

export function createClient({ workspaceId, token }: Credentials) {
  const root = `${apiOrigin}/v1/workspaces/${pathId(workspaceId)}`;

  async function response(path: string, options: RequestInit = {}) {
    const controller = new AbortController();
    const cancel = () => controller.abort();
    if (options.signal?.aborted) cancel();
    options.signal?.addEventListener('abort', cancel, { once: true });
    const timeout = setTimeout(cancel, 45_000);
    const headers = new Headers(options.headers);
    headers.set('Authorization', `Bearer ${token}`);
    try {
      const result = await (Platform.OS === 'web' ? fetch : expoFetch)(root + path, {
        ...options, headers, signal: controller.signal, credentials: 'omit', redirect: 'error',
      });
      if (!result.ok) {
        const body = await result.json().catch(() => null);
        const detail = body?.detail ?? body?.message;
        throw new ApiError(result.status, typeof detail === 'string' ? detail : `Erreur du service (${result.status}).`);
      }
      return result;
    } catch (error) {
      if (controller.signal.aborted && !options.signal?.aborted) throw new Error('Le service tarde à répondre.');
      throw error;
    } finally {
      clearTimeout(timeout);
      options.signal?.removeEventListener('abort', cancel);
    }
  }

  async function get<T>(path: string, signal?: AbortSignal) {
    const result = await response(path, { signal });
    return { data: await result.json() as T, etag: result.headers.get('ETag') };
  }

  async function send<T>(path: string, method: 'POST' | 'PATCH', body: object, headers?: HeadersInit, signal?: AbortSignal) {
    const outgoing = new Headers(headers);
    outgoing.set('Content-Type', 'application/json');
    const result = await response(path, { method, headers: outgoing, body: JSON.stringify(body), signal });
    return { data: await result.json() as T, etag: result.headers.get('ETag') };
  }

  return { get, send, response, assetSource: (id: string) => ({
    uri: `${root}/assets/${pathId(id)}/view`, headers: { Authorization: `Bearer ${token}` },
  }) };
}

const dateFormatters = new Map<string, Intl.DateTimeFormat>();

export function formatDate(value: string, timeZone = 'Europe/Paris') {
  let formatter = dateFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short', timeZone });
    dateFormatters.set(timeZone, formatter);
  }
  return formatter.format(new Date(value));
}
