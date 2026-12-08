import { File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

export async function readSession(key: string) {
  return Platform.OS === 'web' ? window.sessionStorage.getItem(key) : SecureStore.getItemAsync(key);
}

export async function writeSession(key: string, value: string | null) {
  if (Platform.OS === 'web') {
    if (value === null) window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, value);
  } else if (value === null) await SecureStore.deleteItemAsync(key);
  else await SecureStore.setItemAsync(key, value);
}

async function browserStorage<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('portfolio-mobile-drafts', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('drafts');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction('drafts', mode);
      const request = action(transaction.objectStore('drafts'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

const prefix = (key: string) => encodeURIComponent(key);
const metadataFile = (key: string, slot: number) => new File(Paths.document, `${prefix(key)}.${slot}.json`);
const photoFile = (id: string, extension: string) => new File(Paths.document, `photo-${prefix(id)}.${extension}`);

type RecordSlot<T> = { sequence: number; value: T };

async function readSlots<T>(key: string) {
  const files = [metadataFile(key, 0), metadataFile(key, 1)];
  const slots = await Promise.all(files.map(async (file): Promise<RecordSlot<T> | null> => {
    if (!file.exists) return null;
    const content = await file.text();
    try {
      const parsed: RecordSlot<T> = JSON.parse(content);
      return Number.isSafeInteger(parsed?.sequence) && 'value' in parsed ? parsed : null;
    } catch {
      return null;
    }
  }));
  return slots.reduce<RecordSlot<T> | null>((latest, slot) =>
    slot && (!latest || slot.sequence > latest.sequence) ? slot : latest, null);
}

export async function readDraft<T>(key: string): Promise<T | undefined> {
  if (Platform.OS === 'web') return browserStorage('readonly', (store) => store.get(key));
  return (await readSlots<T>(key))?.value;
}

const writes = new Map<string, Promise<void>>();

export function writeDraft<T>(key: string, value: T): Promise<void> {
  const previous = writes.get(key) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(async () => {
    if (Platform.OS === 'web') {
      await browserStorage('readwrite', (store) => store.put(value, key));
      return;
    }
    // A partial write affects the inactive slot. The last complete snapshot still loads.
    const sequence = ((await readSlots(key))?.sequence ?? 0) + 1;
    await metadataFile(key, sequence % 2).write(JSON.stringify({ sequence, value }));
  });
  writes.set(key, next);
  const release = () => { if (writes.get(key) === next) writes.delete(key); };
  void next.then(release, release);
  return next;
}

export const photoMimes = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as const;
export type PhotoMime = keyof typeof photoMimes;

export type Photo = {
  id: string;
  mime: PhotoMime;
  byteLength: number;
  width: number;
  height: number;
  orientation: number | null;
};

export async function storePhoto(photo: Photo, uri: string, blob?: Blob) {
  const file = photoFile(photo.id, photoMimes[photo.mime]);
  if (Platform.OS === 'web') {
    await browserStorage('readwrite', (store) => store.put(blob, `photo-${photo.id}`));
  } else await new File(uri).copy(file);
}

export async function openPhoto(photo: Photo): Promise<Blob> {
  const contents = Platform.OS === 'web'
    ? await browserStorage<Blob | undefined>('readonly', (store) => store.get(`photo-${photo.id}`))
    : photoFile(photo.id, photoMimes[photo.mime]);
  if (!contents || contents.size !== photo.byteLength) throw new Error('La photo du brouillon est indisponible.');
  return contents;
}

export async function previewPhoto(photo: Photo) {
  const file = await openPhoto(photo);
  if (Platform.OS === 'web') return URL.createObjectURL(file);
  return (file as File).uri;
}

export async function removePhoto(photo: Photo) {
  if (Platform.OS === 'web') await browserStorage('readwrite', (store) => store.delete(`photo-${photo.id}`));
  else {
    const file = photoFile(photo.id, photoMimes[photo.mime]);
    if (file.exists) file.delete();
  }
}

export async function storedPhotoSize(uri: string, blob?: Blob) {
  return Platform.OS === 'web' ? blob?.size ?? 0 : new File(uri).size;
}
