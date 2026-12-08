/** EXIF orientation of the stored JPEG, including mirrors. */
export function jpegOrientation(bytes: Uint8Array): number | null {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (data.byteLength < 4 || data.getUint16(0) !== 0xffd8) return null;
  for (let marker = 2; marker + 4 <= data.byteLength;) {
    const kind = data.getUint16(marker);
    if (kind === 0xffda || kind === 0xffd9 || (kind & 0xff00) !== 0xff00) break;
    if (kind === 0xffff) { marker++; continue; }
    const length = data.getUint16(marker + 2);
    const end = marker + 2 + length;
    if (length < 2 || end > data.byteLength) break;
    const start = marker + 4;
    if (kind === 0xffe1 && end - start >= 14
      && data.getUint32(start) === 0x45786966 && data.getUint16(start + 4) === 0) {
      return tiffOrientation(new DataView(data.buffer, data.byteOffset + start + 6, end - start - 6));
    }
    marker = end;
  }
  return null;
}

function tiffOrientation(data: DataView): number | null {
  const byteOrder = data.getUint16(0);
  if (byteOrder !== 0x4949 && byteOrder !== 0x4d4d) return null;
  const little = byteOrder === 0x4949;
  if (data.getUint16(2, little) !== 42) return null;
  const table = data.getUint32(4, little);
  if (table < 8 || table + 2 > data.byteLength) return null;
  const entries = data.getUint16(table, little);
  for (let index = 0; index < entries; index++) {
    const offset = table + 2 + 12 * index;
    if (offset + 12 > data.byteLength) return null;
    if (data.getUint16(offset, little) !== 0x0112) continue;
    if (data.getUint16(offset + 2, little) !== 3 || data.getUint32(offset + 4, little) !== 1) return null;
    const value = data.getUint16(offset + 8, little);
    return value >= 1 && value <= 8 ? value : null;
  }
  return null;
}
