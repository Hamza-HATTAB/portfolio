import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';
import { ApiError, newOperationKey, pathId, type Client } from './api';
import { jpegOrientation } from './orientation';
import { openPhoto, photoMimes, storedPhotoSize, storePhoto, type Photo, type PhotoMime } from './storage';

const maxImageSize = 10 * 1024 * 1024;

export async function pickPhoto(source: 'camera' | 'gallery'): Promise<Photo | undefined> {
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'], quality: 0.85, exif: true,
    cameraType: ImagePicker.CameraType.back,
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
  };
  if (source === 'camera' && Platform.OS !== 'web') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) throw new Error('Accès à l’appareil photo refusé. Activez-le dans les réglages ou ouvrez la galerie.');
  }
  const selected = source === 'camera'
    ? await ImagePicker.launchCameraAsync(options)
    : await ImagePicker.launchImageLibraryAsync(options);
  const asset = selected.canceled ? undefined : selected.assets[0];
  if (!asset) return;
  const mime = (asset.file?.type || asset.mimeType || '') as PhotoMime;
  const byteLength = await storedPhotoSize(asset.uri, asset.file);
  if (!Object.hasOwn(photoMimes, mime) || byteLength < 1 || byteLength > maxImageSize) {
    throw new Error('Choisissez une photo JPEG, PNG ou WebP de 10 Mo au maximum.');
  }

  const orientation = Number(asset.exif?.Orientation);
  const photo = {
    id: newOperationKey(), mime, byteLength, width: asset.width, height: asset.height,
    orientation: Number.isInteger(orientation) && orientation >= 1 && orientation <= 8 ? orientation : null,
  };
  if (photo.width <= 0 || photo.height <= 0) throw new Error('Les dimensions de cette photo sont indisponibles.');
  if (asset.file && mime === 'image/jpeg') {
    const header = await asset.file.slice(0, 512 * 1024).arrayBuffer();
    photo.orientation = jpegOrientation(new Uint8Array(header)) ?? 1;
  }
  await storePhoto(photo, asset.uri, asset.file);
  return photo;
}

export type UploadState = {
  reservation?: { id: string };
  verified?: { id: string; sha256: string };
};

export async function uploadPhoto(
  client: Client, product: 'rayon' | 'allergen', photo: Photo, state: UploadState,
  checkpoint: (state: UploadState) => Promise<void>, signal: AbortSignal,
) {
  if (state.verified) return state.verified;
  const file = await openPhoto(photo);
  signal.throwIfAborted();

  let reservation = state.reservation;
  if (!reservation) {
    ({ data: reservation } = await client.send<{ id: string }>('/assets', 'POST', {
      product, mime: photo.mime, byteLength: photo.byteLength,
    }, undefined, signal));
    await checkpoint({ reservation });
  }

  const id = pathId(reservation.id);
  let verified: NonNullable<UploadState['verified']>;
  try {
    const response = await client.response(`/assets/${id}/content`, {
      method: 'PUT', headers: { 'Content-Type': photo.mime }, body: new Uint8Array(await file.arrayBuffer()), signal,
    });
    verified = await response.json();
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 412 || error.status === 404) {
      await checkpoint({});
      throw new Error('La réservation d’envoi a expiré. Réessayez pour reprendre le brouillon.');
    }
    if (error.status !== 409) throw error;
    // The PUT may have committed before the app received its response.
    const saved = await client.response(`/assets/${id}/view`, { signal });
    const bytes = new Uint8Array(await saved.arrayBuffer());
    const local = new Uint8Array(await file.arrayBuffer());
    if (bytes.length !== local.length || bytes.some((byte, index) => byte !== local[index])) throw error;
    const sha256 = saved.headers.get('X-Evidence-Sha256');
    if (!sha256) throw new Error('L’empreinte de cette photo est indisponible.');
    verified = { id: reservation.id, sha256 };
  }

  if (verified.id !== reservation.id || !/^[0-9a-f]{64}$/.test(verified.sha256)) {
    throw new Error('Le serveur n’a pas confirmé l’empreinte de la photo.');
  }
  await checkpoint({ reservation, verified });
  return verified;
}
