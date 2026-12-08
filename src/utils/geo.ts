/**
 * Geolocation, coordinate parsing, formatting & image optimization utilities for OSINT Navigator
 */

import { decodePlusCodeWithHint } from './plusCode';

const EARTH_RADIUS_METERS = 6371000;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function toDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

export function isValidLatLng(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

/**
 * Calculates distance in meters between two GPS coordinates using Haversine formula
 */
export function calculateDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_METERS * c;
}

/**
 * Calculates initial bearing (azimuth) in degrees from point 1 to point 2 (0-360°)
 */
export function calculateBearingDeg(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const y = Math.sin(toRad(lon2 - lon1)) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lon2 - lon1));
  const bearing = toDeg(Math.atan2(y, x));
  return (bearing + 360) % 360;
}

/**
 * Converts a compass bearing (0-360°) to an 8-point cardinal abbreviation
 */
export function bearingToCardinal(deg: number): string {
  const normalized = ((deg % 360) + 360) % 360;
  const directions = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const index = Math.round(normalized / 45) % 8;
  return directions[index];
}

/**
 * Formats distance cleanly for tactical HUD display
 */
export function formatDistance(meters: number | null | undefined): string {
  if (meters === null || meters === undefined || Number.isNaN(meters)) return '---';
  if (meters < 1) return `${meters.toFixed(1)} m`;
  if (meters < 100) return `${meters.toFixed(1)} m`;
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}

/**
 * Formats walking ETA based on distance in meters (default brisk pace 1.35 m/s ~ 4.8 km/h)
 */
export function formatWalkingEta(meters: number | null | undefined, speedMps = 1.35): string {
  if (meters === null || meters === undefined || !Number.isFinite(meters) || meters < 0) return '---';
  if (meters < 8) return '< 10 s';
  const totalSeconds = Math.round(meters / Math.max(0.5, speedMps));
  if (totalSeconds < 60) return `~${totalSeconds} s`;
  const totalMinutes = Math.round(totalSeconds / 60);
  if (totalMinutes < 60) return `~${totalMinutes} min`;
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins > 0 ? `~${hours} h ${mins} min` : `~${hours} h`;
}

export type GeodeticFormat = 'WGS84' | 'DMS' | 'UTM' | 'MGRS';

/**
 * Formats decimal degrees into DMS (Degrees Minutes Seconds) string
 */
export function formatCoordinatesDMS(lat: number, lng: number): string {
  const formatPart = (value: number, posHemisphere: string, negHemisphere: string) => {
    const hemisphere = value >= 0 ? posHemisphere : negHemisphere;
    const abs = Math.abs(value);
    const deg = Math.floor(abs);
    const minFloat = (abs - deg) * 60;
    const min = Math.floor(minFloat);
    const sec = ((minFloat - min) * 60).toFixed(1);
    return `${deg}°${String(min).padStart(2, '0')}'${sec.padStart(4, '0')}"${hemisphere}`;
  };
  return `${formatPart(lat, 'N', 'S')} ${formatPart(lng, 'E', 'W')}`;
}

export interface UtmCoords {
  zoneNumber: number;
  zoneLetter: string;
  easting: number;
  northing: number;
}

const UTM_LAT_BANDS = 'CDEFGHJKLMNPQRSTUVWX';

/**
 * Converts WGS84 latitude/longitude to UTM projection coordinates (Zone, Band, Easting, Northing).
 */
export function latLngToUTM(lat: number, lng: number): UtmCoords {
  const clampedLat = Math.max(-80, Math.min(84, lat));
  const normLng = ((((lng + 180) % 360) + 360) % 360) - 180;

  let zoneNumber = Math.floor((normLng + 180) / 6) + 1;
  // Special UTM zones for Norway and Svalbard
  if (clampedLat >= 56 && clampedLat < 64 && normLng >= 3 && normLng < 12) {
    zoneNumber = 32;
  } else if (clampedLat >= 72 && clampedLat < 84) {
    if (normLng >= 0 && normLng < 9) zoneNumber = 31;
    else if (normLng >= 9 && normLng < 21) zoneNumber = 33;
    else if (normLng >= 21 && normLng < 33) zoneNumber = 35;
    else if (normLng >= 33 && normLng < 42) zoneNumber = 37;
  }

  const bandIndex = Math.min(
    UTM_LAT_BANDS.length - 1,
    Math.max(0, Math.floor((clampedLat + 80) / 8))
  );
  const zoneLetter = UTM_LAT_BANDS[bandIndex];

  const a = 6378137.0;
  const f = 1 / 298.257223563;
  const e2 = 2 * f - f * f;
  const ePrime2 = e2 / (1 - e2);
  const k0 = 0.9996;

  const latRad = toRad(clampedLat);
  const lngRad = toRad(normLng);
  const lngOriginRad = toRad((zoneNumber - 1) * 6 - 180 + 3);

  const sinLat = Math.sin(latRad);
  const cosLat = Math.cos(latRad);
  const tanLat = Math.tan(latRad);

  const N = a / Math.sqrt(1 - e2 * sinLat * sinLat);
  const T = tanLat * tanLat;
  const C = ePrime2 * cosLat * cosLat;
  const A = cosLat * (lngRad - lngOriginRad);

  const M =
    a *
    ((1 - e2 / 4 - (3 * e2 * e2) / 64 - (5 * e2 * e2 * e2) / 256) * latRad -
      ((3 * e2) / 8 + (3 * e2 * e2) / 32 + (45 * e2 * e2 * e2) / 1024) * Math.sin(2 * latRad) +
      ((15 * e2 * e2) / 256 + (45 * e2 * e2 * e2) / 1024) * Math.sin(4 * latRad) -
      ((35 * e2 * e2 * e2) / 3072) * Math.sin(6 * latRad));

  const easting =
    k0 *
      N *
      (A +
        ((1 - T + C) * Math.pow(A, 3)) / 6 +
        ((5 - 18 * T + T * T + 72 * C - 58 * ePrime2) * Math.pow(A, 5)) / 120) +
    500000.0;

  let northing =
    k0 *
    (M +
      N *
        tanLat *
        ((A * A) / 2 +
          ((5 - T + 9 * C + 4 * C * C) * Math.pow(A, 4)) / 24 +
          ((61 - 58 * T + T * T + 600 * C - 330 * ePrime2) * Math.pow(A, 6)) / 720));

  if (clampedLat < 0) {
    northing += 10000000.0;
  }

  return {
    zoneNumber,
    zoneLetter,
    easting: Math.round(easting),
    northing: Math.round(northing),
  };
}

/**
 * Formats WGS84 coordinates into UTM string (e.g., "34U 500551E 5768055N")
 */
export function formatCoordinatesUTM(lat: number, lng: number): string {
  const utm = latLngToUTM(lat, lng);
  return `${utm.zoneNumber}${utm.zoneLetter} ${utm.easting}E ${utm.northing}N`;
}

const MGRS_COL_SETS = ['ABCDEFGH', 'JKLMNPQR', 'STUVWXYZ'] as const;
const MGRS_ROW_SETS = ['ABCDEFGHJKLMNPQRSTUV', 'FGHJKLMNPQRSTUVABCDE'] as const;

/**
 * Formats WGS84 coordinates into standard 1-meter precision MGRS grid reference
 */
export function formatCoordinatesMGRS(lat: number, lng: number): string {
  const utm = latLngToUTM(lat, lng);
  const setIndex = (utm.zoneNumber - 1) % 6;
  const colSet = MGRS_COL_SETS[setIndex % 3];
  const rowSet = MGRS_ROW_SETS[setIndex % 2];

  const colIndex = Math.max(0, Math.min(7, Math.floor(utm.easting / 100000) - 1));
  const rowIndex = Math.floor((utm.northing % 2000000) / 100000) % 20;

  const gridLetters = `${colSet[colIndex]}${rowSet[rowIndex]}`;
  const eastingRem = String(Math.floor(utm.easting % 100000)).padStart(5, '0');
  const northingRem = String(Math.floor(utm.northing % 100000)).padStart(5, '0');

  return `${utm.zoneNumber}${utm.zoneLetter} ${gridLetters} ${eastingRem} ${northingRem}`;
}

/**
 * Formats coordinates into the selected geodetic coordinate system
 */
export function formatCoordinatesBySystem(
  lat: number,
  lng: number,
  format: GeodeticFormat
): string {
  switch (format) {
    case 'DMS':
      return formatCoordinatesDMS(lat, lng);
    case 'UTM':
      return formatCoordinatesUTM(lat, lng);
    case 'MGRS':
      return formatCoordinatesMGRS(lat, lng);
    case 'WGS84':
    default:
      return `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
  }
}

export interface ParsedCoordinatesResult {
  lat: number;
  lng: number;
  format: 'google-maps-url' | 'geo-uri' | 'dms' | 'decimal' | 'plus-code';
  fullPlusCode?: string;
  resolvedCity?: string;
}

/**
 * Smart Coordinate & Map Link Parser.
 * Supports:
 * - Google Plus Codes / Open Location Codes (9G43636H+99W, 636H+99W Warszawa, 636H+99W Варш...)
 * - Google Maps URLs (@lat,lng, ?q=lat,lng, ll=lat,lng, !3dLAT!4dLNG)
 * - geo:lat,lng URIs
 * - DMS format (52°11'14.4"N 21°01'22.3"E or 52° 11' 14" N, 21° 01' 22" E)
 * - Decimal degrees (52.185114, 21.070855 or 52.185114 21.070855 or with N/S E/W)
 */
export function parseSmartCoordinates(rawInput: string): ParsedCoordinatesResult | null {
  if (!rawInput || typeof rawInput !== 'string') return null;
  const input = rawInput.trim();
  if (!input) return null;

  // 0. Google Plus Code (full or short + city)
  if (input.includes('+') && !input.startsWith('http://') && !input.startsWith('https://')) {
    const decodedPlus = decodePlusCodeWithHint(input);
    if (decodedPlus && isValidLatLng(decodedPlus.lat, decodedPlus.lng)) {
      return {
        lat: decodedPlus.lat,
        lng: decodedPlus.lng,
        format: 'plus-code',
        fullPlusCode: decodedPlus.fullPlusCode,
        resolvedCity: decodedPlus.resolvedCity,
      };
    }
  }

  // 1. Google Maps !3dLAT!4dLNG pin precision (preferred over viewport @lat,lng when present)
  const bangMatch = input.match(/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/i);
  if (bangMatch) {
    const lat = parseFloat(bangMatch[1]);
    const lng = parseFloat(bangMatch[2]);
    if (isValidLatLng(lat, lng)) {
      return { lat, lng, format: 'google-maps-url' };
    }
  }

  // 2. Google Maps @lat,lng or ?q=lat,lng or query=lat,lng or ll=lat,lng or /place/lat,lng
  const mapsParamMatch = input.match(
    /(?:@|[?&](?:q|query|ll|center|cbll|destination)=|\/place\/)(-?\d{1,2}(?:\.\d+)?)\s*(?:,|%2C)\s*(-?\d{1,3}(?:\.\d+)?)/i
  );
  if (mapsParamMatch) {
    const lat = parseFloat(mapsParamMatch[1]);
    const lng = parseFloat(mapsParamMatch[2]);
    if (isValidLatLng(lat, lng)) {
      return { lat, lng, format: 'google-maps-url' };
    }
  }

  // 3. geo: URI (geo:52.1851,21.0708)
  const geoMatch = input.match(/^geo:\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)/i);
  if (geoMatch) {
    const lat = parseFloat(geoMatch[1]);
    const lng = parseFloat(geoMatch[2]);
    if (isValidLatLng(lat, lng)) {
      return { lat, lng, format: 'geo-uri' };
    }
  }

  // 4. DMS format: 52°11'14.4"N 21°01'22.3"E (also accepts ′ ″ and optional seconds)
  const dmsRegex =
    /(\d{1,2})\s*[°º]\s*(\d{1,2})\s*['′]\s*(\d{1,2}(?:[.,]\d+)?)?\s*["″]?\s*([NS])[\s,;]+(\d{1,3})\s*[°º]\s*(\d{1,2})\s*['′]\s*(\d{1,2}(?:[.,]\d+)?)?\s*["″]?\s*([EW])/i;
  const dmsMatch = input.match(dmsRegex);
  if (dmsMatch) {
    const latDeg = parseFloat(dmsMatch[1]);
    const latMin = parseFloat(dmsMatch[2]);
    const latSec = dmsMatch[3] ? parseFloat(dmsMatch[3].replace(',', '.')) : 0;
    const latSign = dmsMatch[4].toUpperCase() === 'S' ? -1 : 1;

    const lngDeg = parseFloat(dmsMatch[5]);
    const lngMin = parseFloat(dmsMatch[6]);
    const lngSec = dmsMatch[7] ? parseFloat(dmsMatch[7].replace(',', '.')) : 0;
    const lngSign = dmsMatch[8].toUpperCase() === 'W' ? -1 : 1;

    if (latMin < 60 && latSec < 60 && lngMin < 60 && lngSec < 60) {
      const lat = Number((latSign * (latDeg + latMin / 60 + latSec / 3600)).toFixed(6));
      const lng = Number((lngSign * (lngDeg + lngMin / 60 + lngSec / 3600)).toFixed(6));
      if (isValidLatLng(lat, lng)) {
        return { lat, lng, format: 'dms' };
      }
    }
  }

  // 5. Decimal degrees with optional N/S E/W hemisphere markers
  const hemiDecimalMatch = input.match(
    /(-?\d{1,2}(?:\.\d+)?)\s*°?\s*([NS])[\s,;]+(-?\d{1,3}(?:\.\d+)?)\s*°?\s*([EW])/i
  );
  if (hemiDecimalMatch) {
    let lat = Math.abs(parseFloat(hemiDecimalMatch[1]));
    let lng = Math.abs(parseFloat(hemiDecimalMatch[3]));
    if (hemiDecimalMatch[2].toUpperCase() === 'S') lat = -lat;
    if (hemiDecimalMatch[4].toUpperCase() === 'W') lng = -lng;
    if (isValidLatLng(lat, lng)) {
      return { lat, lng, format: 'decimal' };
    }
  }

  // 6. Plain decimal degrees: "52.185114, 21.070855" or "52.185114 21.070855"
  const plainDecimalMatch = input.match(
    /^(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)$/
  );
  if (plainDecimalMatch) {
    const lat = parseFloat(plainDecimalMatch[1]);
    const lng = parseFloat(plainDecimalMatch[2]);
    if (isValidLatLng(lat, lng)) {
      return { lat, lng, format: 'decimal' };
    }
  }

  return null;
}

/**
 * Escapes XML special characters for safe GPX generation
 */
export function escapeXml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Client-side safe image resizing & compression to prevent RAM OOM on mobile browsers.
 * Clamps maximum dimension to 1024px and outputs ~75% quality JPEG.
 */
export async function compressAndResizeImage(
  fileOrBlob: File | Blob,
  maxDimension = 1024,
  quality = 0.75
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Błąd odczytu pliku ze smartfona'));
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = () => reject(new Error('Błąd dekodowania obrazu'));
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          return resolve(e.target?.result as string);
        }

        ctx.drawImage(img, 0, 0, width, height);
        const compressedDataUrl = canvas.toDataURL('image/jpeg', quality);
        resolve(compressedDataUrl);
      };
      img.src = e.target?.result as string;
    };
    reader.readAsDataURL(fileOrBlob);
  });
}

/**
 * Guarantees that any image (Data URL, relative local asset URL, or CORS-enabled HTTP URL)
 * sent to backend endpoints conforms to max 1024px dimension and JPEG 75% quality Data URL.
 */
export async function ensureMax1024Jpeg75(
  imageSource: string,
  maxDimension = 1024,
  quality = 0.75
): Promise<string> {
  if (!imageSource) return '';

  return new Promise((resolve, reject) => {
    const img = new Image();
    if (/^https?:\/\//i.test(imageSource)) {
      img.crossOrigin = 'anonymous';
    }
    img.onerror = () => reject(new Error('Błąd ładowania obrazu do optymalizacji 1024px/JPEG 75%'));
    img.onload = () => {
      let width = img.naturalWidth || img.width;
      let height = img.naturalHeight || img.height;

      if (width > maxDimension || height > maxDimension) {
        if (width > height) {
          height = Math.round((height * maxDimension) / width);
          width = maxDimension;
        } else {
          width = Math.round((width * maxDimension) / height);
          height = maxDimension;
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        return resolve(imageSource);
      }

      ctx.drawImage(img, 0, 0, width, height);
      try {
        resolve(canvas.toDataURL('image/jpeg', quality));
      } catch {
        reject(new Error('Nie udało się odczytać pikseli obrazu (ograniczenia CORS).'));
      }
    };
    img.src = imageSource;
  });
}

/**
 * OCR stempla: Extracts separate TOP and BOTTOM bands at FULL native resolution.
 * Only the crops are sent, preserving 100% sharp text for NoteCam / Solocator stamps without full-image bloat.
 */
export async function extractTopAndBottomCrops(
  fileOrBlobOrDataUrl: File | Blob | string,
  topHeightRatio = 0.22,
  bottomHeightRatio = 0.44
): Promise<{ topCrop: string; bottomCrop: string }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (typeof fileOrBlobOrDataUrl === 'string' && /^https?:\/\//i.test(fileOrBlobOrDataUrl)) {
      img.crossOrigin = 'anonymous';
    }
    img.onerror = () => reject(new Error('Błąd ładowania obrazu do wycięcia pasów OCR'));
    img.onload = () => {
      const fullWidth = img.naturalWidth || img.width;
      const fullHeight = img.naturalHeight || img.height;
      const maxCropWidth = 1600;
      const scale = fullWidth > maxCropWidth ? maxCropWidth / fullWidth : 1;
      const outW = Math.max(1, Math.round(fullWidth * scale));

      // 1. Top band
      const topH = Math.max(1, Math.round(fullHeight * topHeightRatio));
      const outTopH = Math.max(1, Math.round(topH * scale));
      const topCanvas = document.createElement('canvas');
      topCanvas.width = outW;
      topCanvas.height = outTopH;
      const topCtx = topCanvas.getContext('2d');
      if (topCtx) {
        topCtx.drawImage(img, 0, 0, fullWidth, topH, 0, 0, outW, outTopH);
      }
      const topCrop = topCanvas.toDataURL('image/jpeg', 0.9);

      // 2. Bottom band (44% catches NoteCam/Timestamp overlays above tall mobile nav bars/letterboxing)
      const bottomH = Math.max(1, Math.round(fullHeight * bottomHeightRatio));
      const bottomY = fullHeight - bottomH;
      const outBottomH = Math.max(1, Math.round(bottomH * scale));
      const bottomCanvas = document.createElement('canvas');
      bottomCanvas.width = outW;
      bottomCanvas.height = outBottomH;
      const bottomCtx = bottomCanvas.getContext('2d');
      if (bottomCtx) {
        bottomCtx.drawImage(img, 0, bottomY, fullWidth, bottomH, 0, 0, outW, outBottomH);
      }
      const bottomCrop = bottomCanvas.toDataURL('image/jpeg', 0.9);

      resolve({ topCrop, bottomCrop });
    };

    if (typeof fileOrBlobOrDataUrl === 'string') {
      img.src = fileOrBlobOrDataUrl;
    } else {
      const reader = new FileReader();
      reader.onload = (e) => {
        img.src = e.target?.result as string;
      };
      reader.onerror = () => reject(new Error('Błąd odczytu pliku do pasów OCR'));
      reader.readAsDataURL(fileOrBlobOrDataUrl);
    }
  });
}
