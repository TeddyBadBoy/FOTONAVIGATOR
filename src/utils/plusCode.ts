/**
 * Deterministic Google Plus Code (Open Location Code / OLC) decoder & short-code recovery.
 * Implements the official Open Location Code specification (Apache 2.0 algorithm)
 * with zero external dependencies, plus multilingual (PL / EN / RU / UK) city reference matching
 * including truncated prefixes (e.g. "Варш..." obscured by stickers on screenshots).
 */

const CODE_ALPHABET = '23456789CFGHJMPQRVWX';
const SEPARATOR = '+';
const SEPARATOR_POSITION = 8;
const PADDING_CHARACTER = '0';
const ENCODING_BASE = CODE_ALPHABET.length; // 20
const LATITUDE_MAX = 90;
const LONGITUDE_MAX = 180;
const PAIR_CODE_LENGTH = 10;
const PAIR_RESOLUTIONS = [20.0, 1.0, 0.05, 0.0025, 0.000125];
const GRID_COLUMNS = 4;
const GRID_ROWS = 5;
const GRID_LAT_FIRST_PLACE_VALUE = 0.000125 / GRID_ROWS; // 0.000025
const GRID_LNG_FIRST_PLACE_VALUE = 0.000125 / GRID_COLUMNS; // 0.00003125

export interface PlusCodeArea {
  fullCode: string;
  latitudeLo: number;
  longitudeLo: number;
  latitudeHi: number;
  longitudeHi: number;
  latitudeCenter: number;
  longitudeCenter: number;
  codeLength: number;
}

export interface CityReference {
  canonicalName: string;
  lat: number;
  lng: number;
  /** Lowercased aliases and minimum unique prefixes (Polish, English, Russian, Ukrainian) */
  aliases: string[];
}

const CITY_REFERENCES: CityReference[] = [
  {
    canonicalName: 'Warszawa',
    lat: 52.2297,
    lng: 21.0122,
    aliases: ['warszawa', 'warsaw', 'warsz', 'варшава', 'варшав', 'варш'],
  },
  {
    canonicalName: 'Kraków',
    lat: 50.0647,
    lng: 19.945,
    aliases: ['kraków', 'krakow', 'cracow', 'krak', 'краков', 'краків', 'крак'],
  },
  {
    canonicalName: 'Gdańsk',
    lat: 54.352,
    lng: 18.6466,
    aliases: ['gdańsk', 'gdansk', 'gdan', 'гданьск', 'гданськ', 'гдан'],
  },
  {
    canonicalName: 'Gdynia',
    lat: 54.5189,
    lng: 18.5305,
    aliases: ['gdynia', 'gdyn', 'гдыня', 'гдиня', 'гдын'],
  },
  {
    canonicalName: 'Sopot',
    lat: 54.4416,
    lng: 18.5601,
    aliases: ['sopot', 'сопот'],
  },
  {
    canonicalName: 'Wrocław',
    lat: 51.1079,
    lng: 17.0385,
    aliases: ['wrocław', 'wroclaw', 'wroc', 'вроцлав', 'вроц'],
  },
  {
    canonicalName: 'Poznań',
    lat: 52.4064,
    lng: 16.9252,
    aliases: ['poznań', 'poznan', 'pozn', 'познань', 'позн'],
  },
  {
    canonicalName: 'Łódź',
    lat: 51.7592,
    lng: 19.456,
    aliases: ['łódź', 'lodz', 'лодзь', 'лодз'],
  },
  {
    canonicalName: 'Katowice',
    lat: 50.2649,
    lng: 19.0238,
    aliases: ['katowice', 'katow', 'катовице', 'катовіце', 'катов'],
  },
  {
    canonicalName: 'Szczecin',
    lat: 53.4285,
    lng: 14.5528,
    aliases: ['szczecin', 'szczec', 'щецин', 'щец'],
  },
  {
    canonicalName: 'Lublin',
    lat: 51.2465,
    lng: 22.5684,
    aliases: ['lublin', 'lubl', 'люблин', 'люблін', 'любл'],
  },
  {
    canonicalName: 'Bydgoszcz',
    lat: 53.1235,
    lng: 18.0084,
    aliases: ['bydgoszcz', 'bydg', 'быдгощ', 'бидгощ', 'быдг'],
  },
  {
    canonicalName: 'Białystok',
    lat: 53.1325,
    lng: 23.1688,
    aliases: ['białystok', 'bialystok', 'bialy', 'белосток', 'білосток', 'белост'],
  },
  {
    canonicalName: 'Rzeszów',
    lat: 50.0412,
    lng: 21.9991,
    aliases: ['rzeszów', 'rzeszow', 'rzesz', 'жешув', 'ряшів', 'жеш'],
  },
  {
    canonicalName: 'Toruń',
    lat: 53.0138,
    lng: 18.5984,
    aliases: ['toruń', 'torun', 'торунь', 'торун'],
  },
  {
    canonicalName: 'Olsztyn',
    lat: 53.7784,
    lng: 20.4801,
    aliases: ['olsztyn', 'olsz', 'ольштын', 'ольштин', 'ольшт'],
  },
  {
    canonicalName: 'Kielce',
    lat: 50.8661,
    lng: 20.6286,
    aliases: ['kielce', 'kielc', 'кельце', 'кельц'],
  },
  {
    canonicalName: 'Radom',
    lat: 51.4027,
    lng: 21.1471,
    aliases: ['radom', 'радом'],
  },
  {
    canonicalName: 'Częstochowa',
    lat: 50.8118,
    lng: 19.1203,
    aliases: ['częstochowa', 'czestochowa', 'czesto', 'ченстохова', 'ченст'],
  },
  {
    canonicalName: 'Opole',
    lat: 50.6751,
    lng: 17.9213,
    aliases: ['opole', 'ополе'],
  },
  {
    canonicalName: 'Zielona Góra',
    lat: 51.9356,
    lng: 15.5062,
    aliases: ['zielona góra', 'zielona gora', 'зелена-гура', 'зелёна-гура'],
  },
  {
    canonicalName: 'Pruszków',
    lat: 52.1706,
    lng: 20.8119,
    aliases: ['pruszków', 'pruszkow', 'прушкув'],
  },
  {
    canonicalName: 'Piaseczno',
    lat: 52.0733,
    lng: 21.0269,
    aliases: ['piaseczno', 'пясечно'],
  },
  {
    canonicalName: 'Berlin',
    lat: 52.52,
    lng: 13.405,
    aliases: ['berlin', 'берлин', 'берлін', 'берл'],
  },
  {
    canonicalName: 'Praga',
    lat: 50.0755,
    lng: 14.4378,
    aliases: ['praga', 'prague', 'praha', 'прага', 'праг'],
  },
  {
    canonicalName: 'Wiedeń',
    lat: 48.2082,
    lng: 16.3738,
    aliases: ['wiedeń', 'wieden', 'vienna', 'wien', 'вена', 'відень'],
  },
  {
    canonicalName: 'Kijów',
    lat: 50.4501,
    lng: 30.5234,
    aliases: ['kijów', 'kijow', 'kyiv', 'kiev', 'киев', 'київ'],
  },
  {
    canonicalName: 'Lwów',
    lat: 49.8397,
    lng: 24.0297,
    aliases: ['lwów', 'lwow', 'lviv', 'львов', 'львів'],
  },
];

function clipLatitude(lat: number): number {
  return Math.min(LATITUDE_MAX, Math.max(-LATITUDE_MAX, lat));
}

function normalizeLongitude(lng: number): number {
  let out = lng;
  while (out < -LONGITUDE_MAX) out += 360;
  while (out >= LONGITUDE_MAX) out -= 360;
  return out;
}

/**
 * Validates whether a string is a syntactically valid Full or Short Plus Code.
 */
export function isValidPlusCode(rawCode: string): boolean {
  if (!rawCode || typeof rawCode !== 'string') return false;
  const code = rawCode.trim().toUpperCase();
  const sepIdx = code.indexOf(SEPARATOR);
  if (sepIdx === -1 || sepIdx !== code.lastIndexOf(SEPARATOR)) return false;
  if (sepIdx > SEPARATOR_POSITION || sepIdx % 2 === 1) return false;
  if (code.length === 1) return false;

  // After '+' must have either 0 chars (padded) or >= 2 valid chars
  const afterSep = code.slice(sepIdx + 1);
  if (afterSep.length === 1) return false;

  // Validate characters
  const withoutSep = code.replace(SEPARATOR, '');
  if (withoutSep.length < 4) return false;

  let seenPadding = false;
  for (let i = 0; i < withoutSep.length; i++) {
    const ch = withoutSep[i];
    if (ch === PADDING_CHARACTER) {
      if (i >= SEPARATOR_POSITION) return false;
      seenPadding = true;
    } else if (CODE_ALPHABET.includes(ch)) {
      if (seenPadding) return false;
    } else {
      return false;
    }
  }

  // Full code latitude/longitude first-pair bounds check
  if (sepIdx === SEPARATOR_POSITION) {
    const firstLatVal = CODE_ALPHABET.indexOf(code[0]) * ENCODING_BASE;
    const firstLngVal = CODE_ALPHABET.indexOf(code[1]) * ENCODING_BASE;
    if (firstLatVal >= LATITUDE_MAX * 2) return false;
    if (firstLngVal >= LONGITUDE_MAX * 2) return false;
  }

  return true;
}

export function isFullPlusCode(code: string): boolean {
  return isValidPlusCode(code) && code.trim().indexOf(SEPARATOR) === SEPARATOR_POSITION;
}

export function isShortPlusCode(code: string): boolean {
  if (!isValidPlusCode(code)) return false;
  const sepIdx = code.trim().indexOf(SEPARATOR);
  return sepIdx >= 0 && sepIdx < SEPARATOR_POSITION;
}

/**
 * Encodes a latitude/longitude into a full Plus Code of specified length (default 10).
 */
export function encodePlusCode(latitude: number, longitude: number, codeLength = 10): string {
  let lat = clipLatitude(latitude);
  let lng = normalizeLongitude(longitude);
  if (lat === LATITUDE_MAX) {
    lat -= 0.000125;
  }

  lat += LATITUDE_MAX;
  lng += LONGITUDE_MAX;

  let code = '';
  const pairLen = Math.min(codeLength, PAIR_CODE_LENGTH);

  for (let i = 0; i < pairLen / 2; i++) {
    const res = PAIR_RESOLUTIONS[i];
    const latDigit = Math.floor(lat / res);
    const lngDigit = Math.floor(lng / res);
    lat -= latDigit * res;
    lng -= lngDigit * res;
    code += CODE_ALPHABET[latDigit] + CODE_ALPHABET[lngDigit];
    if (code.length === SEPARATOR_POSITION) {
      code += SEPARATOR;
    }
  }

  if (code.length < SEPARATOR_POSITION) {
    code = code.padEnd(SEPARATOR_POSITION, PADDING_CHARACTER) + SEPARATOR;
  }

  return code;
}

/**
 * Recovers a full Plus Code from a short Plus Code using a nearby reference coordinate.
 */
export function recoverNearestPlusCode(
  shortCode: string,
  referenceLatitude: number,
  referenceLongitude: number
): string {
  const cleanShort = shortCode.trim().toUpperCase();
  if (isFullPlusCode(cleanShort)) return cleanShort;
  if (!isShortPlusCode(cleanShort)) {
    throw new Error(`Niepoprawny krótki kod Plus Code: ${shortCode}`);
  }

  const refLat = clipLatitude(referenceLatitude);
  const refLng = normalizeLongitude(referenceLongitude);

  const paddingLength = SEPARATOR_POSITION - cleanShort.indexOf(SEPARATOR);
  const resolution = Math.pow(ENCODING_BASE, 2 - paddingLength / 2);
  const halfResolution = resolution / 2.0;

  const refPrefix = encodePlusCode(refLat, refLng, SEPARATOR_POSITION).slice(0, paddingLength);
  const candidate = refPrefix + cleanShort;
  const area = decodeFullPlusCode(candidate);

  let latCenter = area.latitudeCenter;
  let lngCenter = area.longitudeCenter;

  if (refLat + halfResolution < latCenter && latCenter - resolution >= -LATITUDE_MAX) {
    latCenter -= resolution;
  } else if (refLat - halfResolution > latCenter && latCenter + resolution <= LATITUDE_MAX) {
    latCenter += resolution;
  }

  if (refLng + halfResolution < lngCenter) {
    lngCenter -= resolution;
  } else if (refLng - halfResolution > lngCenter) {
    lngCenter += resolution;
  }

  const adjustedPrefix = encodePlusCode(latCenter, lngCenter, SEPARATOR_POSITION).slice(
    0,
    paddingLength
  );
  return adjustedPrefix + cleanShort;
}

/**
 * Decodes a Full Plus Code (e.g. "9G43636H+99W") into exact WGS84 bounding box & center coordinates.
 */
export function decodeFullPlusCode(rawFullCode: string): PlusCodeArea {
  const code = rawFullCode.trim().toUpperCase();
  if (!isFullPlusCode(code)) {
    throw new Error(`Niepoprawny pełny kod Plus Code: ${rawFullCode}`);
  }

  const clean = code.replace(SEPARATOR, '').replace(/0+$/, '');
  let latLo = -LATITUDE_MAX;
  let lngLo = -LONGITUDE_MAX;
  let latPrecision = 20.0;
  let lngPrecision = 20.0;

  const pairCount = Math.min(clean.length, PAIR_CODE_LENGTH);
  for (let i = 0; i < pairCount; i += 2) {
    const res = PAIR_RESOLUTIONS[i / 2];
    latLo += CODE_ALPHABET.indexOf(clean[i]) * res;
    lngLo += CODE_ALPHABET.indexOf(clean[i + 1]) * res;
    latPrecision = res;
    lngPrecision = res;
  }

  // Extra grid refinement digits beyond 10 characters (e.g. the 'W' in 9G43636H+99W)
  if (clean.length > PAIR_CODE_LENGTH) {
    let gridLatRes = GRID_LAT_FIRST_PLACE_VALUE;
    let gridLngRes = GRID_LNG_FIRST_PLACE_VALUE;
    for (let i = PAIR_CODE_LENGTH; i < clean.length; i++) {
      const val = CODE_ALPHABET.indexOf(clean[i]);
      const row = Math.floor(val / GRID_COLUMNS);
      const col = val % GRID_COLUMNS;
      latLo += row * gridLatRes;
      lngLo += col * gridLngRes;
      latPrecision = gridLatRes;
      lngPrecision = gridLngRes;
      gridLatRes /= GRID_ROWS;
      gridLngRes /= GRID_COLUMNS;
    }
  }

  const latHi = latLo + latPrecision;
  const lngHi = lngLo + lngPrecision;

  return {
    fullCode: code,
    latitudeLo: Number(latLo.toFixed(7)),
    longitudeLo: Number(lngLo.toFixed(7)),
    latitudeHi: Number(latHi.toFixed(7)),
    longitudeHi: Number(lngHi.toFixed(7)),
    latitudeCenter: Number(((latLo + latHi) / 2).toFixed(6)),
    longitudeCenter: Number(((lngLo + lngHi) / 2).toFixed(6)),
    codeLength: clean.length,
  };
}

/**
 * Resolves a city / locality string (even truncated, e.g. "Варш...", "Warsz") against built-in reference table.
 */
export function matchKnownCityReference(localityText: string): CityReference | null {
  if (!localityText || typeof localityText !== 'string') return null;
  const normalized = localityText
    .toLowerCase()
    .replace(/[.,…:;!?()[\]{}"']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return null;

  const tokens = normalized.split(' ').filter((t) => t.length >= 3);

  for (const city of CITY_REFERENCES) {
    for (const alias of city.aliases) {
      if (normalized.includes(alias)) {
        return city;
      }
      // Prefix check for truncated city words (e.g. "варш" matching "варшава")
      for (const token of tokens) {
        if (token.length >= 4 && alias.startsWith(token)) {
          return city;
        }
      }
    }
  }

  return null;
}

export interface ExtractedPlusCodeMatch {
  rawCode: string;
  localityHint: string;
  isFull: boolean;
}

/**
 * Extracts a Plus Code and optional trailing/leading locality hint from arbitrary text.
 * Examples:
 *  - "636H+99W Варш..." -> { rawCode: "636H+99W", localityHint: "Варш", isFull: false }
 *  - "9G43636H+99W" -> { rawCode: "9G43636H+99W", localityHint: "", isFull: true }
 */
export function extractPlusCodeFromText(text: string): ExtractedPlusCodeMatch | null {
  if (!text || typeof text !== 'string') return null;

  // OLC characters: 23456789CFGHJMPQRVWX (strictly excludes 0,1,A,B,D,E,I,K,L,N,O,S,T,U,Y,Z)
  const regex = /\b([23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]{2,3})\b/i;
  const match = text.match(regex);
  if (!match) return null;

  const rawCode = match[1].toUpperCase();
  if (!isValidPlusCode(rawCode)) return null;

  const withoutCode = text
    .replace(match[0], ' ')
    .replace(/[.,…:;!?|()[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    rawCode,
    localityHint: withoutCode,
    isFull: isFullPlusCode(rawCode),
  };
}

export interface DecodedPlusCodeResult {
  lat: number;
  lng: number;
  fullPlusCode: string;
  shortCode: string;
  resolvedCity?: string;
}

/**
 * Synchronously decodes a Full Plus Code or a Short Plus Code with either an explicit reference coordinate
 * or a known Polish/European city locality hint (including Cyrillic/truncated prefixes like "636H+99W Варш...").
 */
export function decodePlusCodeWithHint(
  textOrCode: string,
  explicitLocality?: string,
  fallbackRef?: { lat: number; lng: number }
): DecodedPlusCodeResult | null {
  const extracted = extractPlusCodeFromText(textOrCode);
  if (!extracted) return null;

  if (extracted.isFull) {
    const area = decodeFullPlusCode(extracted.rawCode);
    return {
      lat: area.latitudeCenter,
      lng: area.longitudeCenter,
      fullPlusCode: area.fullCode,
      shortCode: extracted.rawCode,
    };
  }

  const localityCandidate = [explicitLocality, extracted.localityHint].filter(Boolean).join(' ').trim();
  const matchedCity = matchKnownCityReference(localityCandidate);

  const ref = matchedCity
    ? { lat: matchedCity.lat, lng: matchedCity.lng }
    : fallbackRef || null;

  if (!ref) return null;

  const fullCode = recoverNearestPlusCode(extracted.rawCode, ref.lat, ref.lng);
  const area = decodeFullPlusCode(fullCode);

  return {
    lat: area.latitudeCenter,
    lng: area.longitudeCenter,
    fullPlusCode: area.fullCode,
    shortCode: extracted.rawCode,
    resolvedCity: matchedCity?.canonicalName,
  };
}
