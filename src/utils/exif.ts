/**
 * Enhanced client-side EXIF & XMP GPS metadata parser for JPEG, PNG, and WebP images.
 * Extracts latitude, longitude, and altitude from binary metadata headers without external libraries.
 */

export interface ExifGpsResult {
  lat: number;
  lng: number;
  altitude?: number;
  source?: 'exif_tiff' | 'xmp' | 'png_exif' | 'webp_exif';
}

/**
 * Extracts GPS coordinates from an image File or Blob if present.
 * Reads up to 2MB to support modern high-res photos where metadata can span past 128KB.
 */
export async function extractExifGps(fileOrBlob: File | Blob): Promise<ExifGpsResult | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onerror = () => resolve(null);
    reader.onload = (e) => {
      try {
        const buffer = e.target?.result as ArrayBuffer;
        if (!buffer || buffer.byteLength < 16) {
          return resolve(null);
        }
        const view = new DataView(buffer);
        const result = parseGpsFromBuffer(view);
        resolve(result);
      } catch (err) {
        console.warn('[exif] Error parsing metadata:', err);
        resolve(null);
      }
    };
    // Read up to 2MB of header metadata (sufficient for JPEG APP markers, XMP, and PNG chunks)
    const slice = fileOrBlob.slice(0, Math.min(fileOrBlob.size, 2097152));
    reader.readAsArrayBuffer(slice);
  });
}

/**
 * Dispatches buffer inspection based on file format (JPEG, PNG, WebP).
 */
export function parseGpsFromBuffer(view: DataView): ExifGpsResult | null {
  if (view.byteLength < 12) return null;

  // 1. Check JPEG (0xFFD8)
  if (view.getUint16(0, false) === 0xffd8) {
    return parseJpegGps(view);
  }

  // 2. Check PNG (0x89504E47)
  if (view.getUint32(0, false) === 0x89504e47) {
    return parsePngGps(view);
  }

  // 3. Check WebP (RIFF .... WEBP)
  if (
    view.getUint32(0, false) === 0x52494646 &&
    view.getUint32(8, false) === 0x57454250
  ) {
    return parseWebpGps(view);
  }

  return null;
}

// Backward compatibility alias
export const parseExifGpsFromDataView = parseGpsFromBuffer;

/**
 * Parses JPEG APP markers (APP1 EXIF and APP1 XMP).
 */
function parseJpegGps(view: DataView): ExifGpsResult | null {
  let offset = 2;
  const length = view.byteLength;
  let xmpResult: ExifGpsResult | null = null;

  while (offset < length - 4) {
    const marker = view.getUint16(offset, false);
    offset += 2;

    if (marker === 0xffe1) {
      // APP1 Marker
      const app1Length = view.getUint16(offset, false);
      offset += 2;

      // Check standard "Exif\0\0" (0x45786966 0x0000)
      if (
        offset + 6 <= length &&
        view.getUint32(offset, false) === 0x45786966 &&
        view.getUint16(offset + 4, false) === 0x0000
      ) {
        const tiffOffset = offset + 6;
        const res = parseTiffGps(view, tiffOffset);
        if (res) return { ...res, source: 'exif_tiff' };
      }

      // Check XMP "http://ns.adobe.com/xap/1.0/\0"
      if (offset + 29 <= length && checkAsciiMatch(view, offset, 'http://ns.adobe.com/xap/1.0/')) {
        const xmpString = readAsciiString(view, offset + 29, Math.min(app1Length - 31, length - offset - 29));
        const res = parseXmpGps(xmpString);
        if (res && !xmpResult) xmpResult = { ...res, source: 'xmp' };
      }

      offset += app1Length - 2;
    } else if ((marker & 0xff00) === 0xff00) {
      if (marker === 0xffda || marker === 0xffd9) {
        // Start of Scan or End of Image
        break;
      }
      if (offset + 2 > length) break;
      const markerLength = view.getUint16(offset, false);
      offset += markerLength;
    } else {
      break;
    }
  }

  return xmpResult;
}

/**
 * Parses PNG chunks looking for 'eXIf' or 'iTXt'/'tEXt' with XMP/GPS.
 */
function parsePngGps(view: DataView): ExifGpsResult | null {
  let offset = 8; // skip PNG signature
  const length = view.byteLength;

  while (offset < length - 8) {
    const chunkLength = view.getUint32(offset, false);
    const chunkType = readAsciiString(view, offset + 4, 4);
    const dataOffset = offset + 8;

    if (chunkType === 'eXIf') {
      // eXIf chunk contains raw TIFF header or Exif header
      if (dataOffset + 8 <= length) {
        // Check if starts with "Exif\0\0" or directly TIFF ("II" or "MM")
        if (view.getUint32(dataOffset, false) === 0x45786966) {
          const res = parseTiffGps(view, dataOffset + 6);
          if (res) return { ...res, source: 'png_exif' };
        } else {
          const res = parseTiffGps(view, dataOffset);
          if (res) return { ...res, source: 'png_exif' };
        }
      }
    } else if (chunkType === 'iTXt' || chunkType === 'tEXt') {
      const text = readAsciiString(view, dataOffset, Math.min(chunkLength, 65536));
      if (text.includes('GPS') || text.includes('Latitude')) {
        const res = parseXmpGps(text);
        if (res) return { ...res, source: 'xmp' };
      }
    } else if (chunkType === 'IEND') {
      break;
    }

    offset += 12 + chunkLength; // length (4) + type (4) + data + crc (4)
  }

  return null;
}

/**
 * Parses WebP chunks looking for 'EXIF' or 'XMP '.
 */
function parseWebpGps(view: DataView): ExifGpsResult | null {
  let offset = 12; // skip RIFF header
  const length = view.byteLength;

  while (offset < length - 8) {
    const chunkType = readAsciiString(view, offset, 4);
    const chunkLength = view.getUint32(offset + 4, true); // Little endian in WebP
    const dataOffset = offset + 8;

    if (chunkType === 'EXIF') {
      if (dataOffset + 8 <= length) {
        if (
          view.getUint32(dataOffset, false) === 0x45786966 &&
          view.getUint16(dataOffset + 4, false) === 0x0000
        ) {
          const res = parseTiffGps(view, dataOffset + 6);
          if (res) return { ...res, source: 'webp_exif' };
        } else {
          const res = parseTiffGps(view, dataOffset);
          if (res) return { ...res, source: 'webp_exif' };
        }
      }
    } else if (chunkType === 'XMP ') {
      const text = readAsciiString(view, dataOffset, Math.min(chunkLength, 65536));
      const res = parseXmpGps(text);
      if (res) return { ...res, source: 'xmp' };
    }

    offset += 8 + chunkLength + (chunkLength % 2); // padded to even
  }

  return null;
}

/**
 * Parses standard TIFF structure for GPS IFD tags.
 */
function parseTiffGps(view: DataView, tiffOffset: number): ExifGpsResult | null {
  if (tiffOffset + 8 > view.byteLength) return null;

  const byteOrder = view.getUint16(tiffOffset, false);
  const littleEndian = byteOrder === 0x4949; // 'II'
  if (byteOrder !== 0x4949 && byteOrder !== 0x4d4d) {
    return null;
  }

  const magic = view.getUint16(tiffOffset + 2, littleEndian);
  if (magic !== 0x002a) {
    return null;
  }

  const ifd0Offset = view.getUint32(tiffOffset + 4, littleEndian);
  let currentOffset = tiffOffset + ifd0Offset;

  if (currentOffset + 2 > view.byteLength) return null;
  const numEntries = view.getUint16(currentOffset, littleEndian);
  currentOffset += 2;

  let gpsIfdOffset = 0;

  for (let i = 0; i < numEntries; i++) {
    const entryOffset = currentOffset + i * 12;
    if (entryOffset + 12 > view.byteLength) break;

    const tag = view.getUint16(entryOffset, littleEndian);
    if (tag === 0x8825) {
      // GPS IFD Pointer
      gpsIfdOffset = view.getUint32(entryOffset + 8, littleEndian);
      break;
    }
  }

  if (!gpsIfdOffset) return null;

  const gpsOffset = tiffOffset + gpsIfdOffset;
  if (gpsOffset + 2 > view.byteLength) return null;

  const gpsNumEntries = view.getUint16(gpsOffset, littleEndian);
  let gpsLatRef: string | null = null;
  let gpsLat: number[] | null = null;
  let gpsLngRef: string | null = null;
  let gpsLng: number[] | null = null;
  let gpsAltitude: number | undefined = undefined;

  for (let i = 0; i < gpsNumEntries; i++) {
    const entryOffset = gpsOffset + 2 + i * 12;
    if (entryOffset + 12 > view.byteLength) break;

    const tag = view.getUint16(entryOffset, littleEndian);
    const count = view.getUint32(entryOffset + 4, littleEndian);
    const valOffset = view.getUint32(entryOffset + 8, littleEndian);

    if (tag === 0x0001) {
      // GPSLatitudeRef (ASCII)
      gpsLatRef = String.fromCharCode(view.getUint8(entryOffset + 8));
    } else if (tag === 0x0002) {
      // GPSLatitude
      if (count === 3) {
        gpsLat = readRationals(view, tiffOffset + valOffset, 3, littleEndian);
      } else if (count === 1) {
        const val = readRationals(view, tiffOffset + valOffset, 1, littleEndian);
        if (val.length === 1) gpsLat = [val[0], 0, 0];
      }
    } else if (tag === 0x0003) {
      // GPSLongitudeRef (ASCII)
      gpsLngRef = String.fromCharCode(view.getUint8(entryOffset + 8));
    } else if (tag === 0x0004) {
      // GPSLongitude
      if (count === 3) {
        gpsLng = readRationals(view, tiffOffset + valOffset, 3, littleEndian);
      } else if (count === 1) {
        const val = readRationals(view, tiffOffset + valOffset, 1, littleEndian);
        if (val.length === 1) gpsLng = [val[0], 0, 0];
      }
    } else if (tag === 0x0006) {
      // GPSAltitude (1 RATIONAL)
      const alt = readRationals(view, tiffOffset + valOffset, 1, littleEndian);
      if (alt.length > 0) gpsAltitude = alt[0];
    }
  }

  if (gpsLat && gpsLat.length === 3 && gpsLng && gpsLng.length === 3) {
    let lat = gpsLat[0] + (gpsLat[1] || 0) / 60 + (gpsLat[2] || 0) / 3600;
    if (gpsLatRef && gpsLatRef.toUpperCase() === 'S') lat = -lat;

    let lng = gpsLng[0] + (gpsLng[1] || 0) / 60 + (gpsLng[2] || 0) / 3600;
    if (gpsLngRef && gpsLngRef.toUpperCase() === 'W') lng = -lng;

    if (!isNaN(lat) && !isNaN(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      return { lat, lng, altitude: gpsAltitude };
    }
  }

  return null;
}

/**
 * Extracts GPS coordinates from XMP XML string.
 * Handles ISO 6709, decimal degree attributes, and DMS formats.
 */
export function parseXmpGps(xmp: string): ExifGpsResult | null {
  if (!xmp || typeof xmp !== 'string') return null;

  // 1. Check decimal degree tags: exif:GPSLatitude="52.187351" exif:GPSLongitude="21.022854"
  const decMatch = xmp.match(/GPSLatitude=["'>]([0-9.]+)["'<].*?GPSLongitude=["'>]([0-9.]+)["'<]/s);
  if (decMatch) {
    let lat = parseFloat(decMatch[1]);
    let lng = parseFloat(decMatch[2]);
    const latRefMatch = xmp.match(/GPSLatitudeRef=["'>]([NS])["'<]/i);
    const lngRefMatch = xmp.match(/GPSLongitudeRef=["'>]([EW])["'<]/i);
    if (latRefMatch && latRefMatch[1].toUpperCase() === 'S') lat = -lat;
    if (lngRefMatch && lngRefMatch[1].toUpperCase() === 'W') lng = -lng;

    if (!isNaN(lat) && !isNaN(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      return { lat, lng };
    }
  }

  // 2. Check DMS string: "52,11.2398N" or "52,11,14.39N"
  const dmsMatch = xmp.match(/<exif:GPSLatitude>([0-9.,]+)([NS])?<\/exif:GPSLatitude>[\s\S]*?<exif:GPSLongitude>([0-9.,]+)([EW])?<\/exif:GPSLongitude>/i);
  if (dmsMatch) {
    const lat = parseDmsString(dmsMatch[1], dmsMatch[2]);
    const lng = parseDmsString(dmsMatch[3], dmsMatch[4]);
    if (lat !== null && lng !== null) {
      return { lat, lng };
    }
  }

  return null;
}

function parseDmsString(coords: string, ref?: string): number | null {
  const parts = coords.split(/[, ]+/).map((p) => parseFloat(p.trim())).filter((n) => !isNaN(n));
  if (parts.length === 0) return null;

  let val = parts[0];
  if (parts.length >= 2) val += parts[1] / 60;
  if (parts.length >= 3) val += parts[2] / 3600;

  if (ref && (ref.toUpperCase() === 'S' || ref.toUpperCase() === 'W')) {
    val = -val;
  }
  return val;
}

function readRationals(
  view: DataView,
  offset: number,
  count: number,
  littleEndian: boolean
): number[] {
  const result: number[] = [];
  for (let i = 0; i < count; i++) {
    const pos = offset + i * 8;
    if (pos + 8 > view.byteLength) break;
    const numerator = view.getUint32(pos, littleEndian);
    const denominator = view.getUint32(pos + 4, littleEndian);
    result.push(denominator === 0 ? 0 : numerator / denominator);
  }
  return result;
}

function checkAsciiMatch(view: DataView, offset: number, matchStr: string): boolean {
  if (offset + matchStr.length > view.byteLength) return false;
  for (let i = 0; i < matchStr.length; i++) {
    if (view.getUint8(offset + i) !== matchStr.charCodeAt(i)) {
      return false;
    }
  }
  return true;
}

function readAsciiString(view: DataView, offset: number, maxLen: number): string {
  let str = '';
  const len = Math.min(maxLen, view.byteLength - offset);
  for (let i = 0; i < len; i++) {
    str += String.fromCharCode(view.getUint8(offset + i));
  }
  return str;
}
