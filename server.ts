import express from 'express';
import path from 'path';
import dotenv from 'dotenv';
import net from 'net';
import dns from 'dns';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { parseVisionResponse, extractJsonFromText } from './src/utils/visionParser';
import {
  decodeFullPlusCode,
  decodePlusCodeWithHint,
  extractPlusCodeFromText,
  recoverNearestPlusCode,
} from './src/utils/plusCode';

dotenv.config();

const app = express();
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

// Security headers (iframe-compatible: intentionally omits X-Frame-Options)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

// Body parsers with generous limits for camera photos / base64 payloads
app.use(express.json({ limit: '35mb' }));
app.use(express.urlencoded({ extended: true, limit: '35mb' }));

// Graceful JSON body parser error handler
app.use((err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err instanceof SyntaxError && 'body' in err) {
    return res.status(400).json({ error: 'Niepoprawny format danych JSON w zapytaniu' });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Rozmiar zapytania przekracza dozwolony limit' });
  }
  next(err);
});

const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB limit
const ACTIVE_MODELS = ['gemini-3.1-flash-lite', 'gemini-4-hydrogen'] as const;

function sanitizeText(input: unknown, maxLength = 1000): string {
  if (typeof input !== 'string') return '';
  return input.trim().slice(0, maxLength);
}

function isValidCoordinates(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

/**
 * Checks if an IPv4 or IPv6 address belongs to private/link-local/loopback ranges.
 * Blocks: 0/8, 10/8, 100.64/10, 127/8, 169.254/16, 172.16/12, 192.168/16,
 * and IPv6 loopback (::1), unspecified (::), link-local (fe80::/10), unique-local (fc00::/7).
 */
function isBlockedIp(ip: string): boolean {
  let cleanIp = ip.toLowerCase().trim();
  if (cleanIp.startsWith('::ffff:')) {
    cleanIp = cleanIp.substring(7);
  }

  if (net.isIPv4(cleanIp)) {
    const parts = cleanIp.split('.').map((p) => parseInt(p, 10));
    if (parts.length !== 4 || parts.some((p) => isNaN(p) || p < 0 || p > 255)) {
      return true;
    }
    if (parts[0] === 0) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 10) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    return false;
  }

  if (net.isIPv6(cleanIp)) {
    if (cleanIp === '::1' || cleanIp === '0:0:0:0:0:0:0:1' || cleanIp === '::') return true;
    if (/^fe[89ab]/i.test(cleanIp)) return true;
    if (/^f[cd]/i.test(cleanIp)) return true;
    return false;
  }

  return true;
}

/**
 * Validates an outbound URL against private/loopback/link-local addresses.
 */
async function validateUrlForSsrf(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Niepoprawny format adresu URL');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Niedozwolony protokół URL: wymagany http lub https');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');

  if (hostname === 'localhost' || hostname.endsWith('.localhost')) {
    throw new Error('Zablokowany adres URL (localhost)');
  }

  if (net.isIP(hostname)) {
    if (isBlockedIp(hostname)) {
      throw new Error(`Zablokowany adres URL (niedozwolony adres prywatny/link-local: ${hostname})`);
    }
  } else {
    try {
      const records = await dns.promises.lookup(hostname, { all: true });
      if (!records || records.length === 0) {
        throw new Error(`Nie udało się rozwiązać nazwy hosta: ${hostname}`);
      }
      for (const rec of records) {
        if (isBlockedIp(rec.address)) {
          throw new Error(`Zablokowany adres URL (domena wskazuje na zablokowany adres IP: ${rec.address})`);
        }
      }
    } catch (err: any) {
      if (err.message?.includes('Zablokowany')) throw err;
      throw new Error(`Błąd rozwiązywania DNS dla: ${hostname} (${err?.message || 'nierozpoznana domena'})`);
    }
  }

  return parsed;
}

/**
 * Prepares and strictly validates image parts for GoogleGenAI.
 * Supports image/* data URIs, pure base64 image strings, and safe public HTTP(S) image URLs.
 */
async function resolveImagePart(input: string): Promise<{ mimeType: string; data: string } | null> {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  // 1. Data URI: strictly require valid image/* base64 format (never fall through on malformed data:)
  if (trimmed.startsWith('data:')) {
    const matches = trimmed.match(/^data:([^;,]+)(?:;[^,]*)*;base64,(.+)$/s);
    if (!matches || matches.length !== 3) {
      throw new Error('Niepoprawny format Data URI obrazu');
    }
    const mimeType = matches[1].toLowerCase().trim();
    if (!mimeType.startsWith('image/')) {
      throw new Error(`Niedozwolony typ zawartości: ${mimeType}. Wymagany format image/*`);
    }
    const rawBase64 = matches[2].replace(/\s+/g, '');
    if (!rawBase64 || !/^[A-Za-z0-9+/=]+$/.test(rawBase64)) {
      throw new Error('Uszkodzone kodowanie base64 w obrazie');
    }
    const approxBytes = Math.ceil((rawBase64.length * 3) / 4);
    if (approxBytes > MAX_IMAGE_BYTES) {
      throw new Error('Rozmiar obrazu przekracza limit 10 MB');
    }
    return { mimeType, data: rawBase64 };
  }

  // 2. Remote HTTP / HTTPS URL with SSRF & redirect validation
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    let currentUrl = trimmed;
    let redirectsCount = 0;
    const maxRedirects = 4;

    while (redirectsCount <= maxRedirects) {
      const validatedUrl = await validateUrlForSsrf(currentUrl);

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 8000);

      let res: Response;
      try {
        res = await fetch(validatedUrl.toString(), {
          signal: controller.signal,
          redirect: 'manual',
          headers: {
            'User-Agent': 'OSINT-Navigator-Bot/2.0',
            Accept: 'image/*',
          },
        });
      } finally {
        clearTimeout(timeoutId);
      }

      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const location = res.headers.get('location');
        if (!location) {
          throw new Error('Brak nagłówka Location w odpowiedzi przekierowania');
        }
        currentUrl = new URL(location, currentUrl).toString();
        redirectsCount++;
        continue;
      }

      if (!res.ok) {
        throw new Error(`Błąd pobierania obrazu (HTTP ${res.status})`);
      }

      const contentTypeHeader = (res.headers.get('content-type') || '')
        .toLowerCase()
        .split(';')[0]
        .trim();
      if (!contentTypeHeader.startsWith('image/')) {
        throw new Error(`Niedozwolony typ zawartości: ${contentTypeHeader || 'brak'}. Wymagany format image/*`);
      }

      const contentLengthHeader = res.headers.get('content-length');
      if (contentLengthHeader) {
        const len = parseInt(contentLengthHeader, 10);
        if (len > MAX_IMAGE_BYTES) {
          throw new Error('Rozmiar obrazu przekracza limit 10 MB');
        }
      }

      const reader = res.body?.getReader();
      if (!reader) {
        const arrayBuf = await res.arrayBuffer();
        if (arrayBuf.byteLength > MAX_IMAGE_BYTES) {
          throw new Error('Rozmiar obrazu przekracza limit 10 MB');
        }
        return {
          mimeType: contentTypeHeader,
          data: Buffer.from(arrayBuf).toString('base64'),
        };
      }

      const chunks: Uint8Array[] = [];
      let totalBytes = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.length;
          if (totalBytes > MAX_IMAGE_BYTES) {
            reader.cancel();
            throw new Error('Rozmiar obrazu przekracza limit 10 MB');
          }
          chunks.push(value);
        }
      }

      const combinedBuffer = Buffer.concat(chunks);
      return {
        mimeType: contentTypeHeader,
        data: combinedBuffer.toString('base64'),
      };
    }

    throw new Error('Przekroczono limit przekierowań');
  }

  // 3. Pure base64 image string
  const rawBase64 = trimmed.replace(/\s+/g, '');
  if (rawBase64.length > 50 && /^[A-Za-z0-9+/=]+$/.test(rawBase64)) {
    const approxBytes = Math.ceil((rawBase64.length * 3) / 4);
    if (approxBytes > MAX_IMAGE_BYTES) {
      throw new Error('Rozmiar obrazu przekracza limit 10 MB');
    }
    return {
      mimeType: 'image/jpeg',
      data: rawBase64,
    };
  }

  throw new Error('Nieobsługiwany format obrazu (wymagany Data URI, base64 lub publiczny adres HTTP/HTTPS)');
}

// Lazy Gemini Client Initialization
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const OCR_MODELS = ['gemini-3.1-flash-lite', 'gemini-4-hydrogen'] as const;

function resolveModelOrder(
  preferredModel: unknown,
  defaultOrder: readonly string[] = ACTIVE_MODELS
): string[] {
  if (
    typeof preferredModel === 'string' &&
    (ACTIVE_MODELS as readonly string[]).includes(preferredModel)
  ) {
    return [preferredModel, ...defaultOrder.filter((m) => m !== preferredModel)];
  }
  return [...defaultOrder];
}

interface FallbackResult {
  response: any | null;
  modelUsed?: string;
  lastErrorStatus?: number;
  lastErrorMessage?: string;
}

interface FallbackOptions {
  models?: readonly string[];
  timeoutMs?: number;
  maxRounds?: number;
  totalBudgetMs?: number;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const err: any = new Error(`TIMEOUT: ${label} exceeded ${timeoutMs}ms`);
      err.status = 504;
      err.isTimeout = true;
      reject(err);
    }, timeoutMs);

    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

/**
 * Executes a Gemini generateContent call across active models with per-attempt timeout,
 * round-robin exponential backoff on transient 503/502/500 spikes, and instant failover on quota exhaustion.
 */
async function generateWithFallback(
  ai: GoogleGenAI,
  tag: string,
  buildParams: (modelName: string) => any,
  options?: FallbackOptions
): Promise<FallbackResult> {
  const initialModels = [...(options?.models || ACTIVE_MODELS)];
  const perAttemptTimeoutMs = options?.timeoutMs ?? 18000;
  const maxRounds = options?.maxRounds ?? 3;
  const totalBudgetMs = options?.totalBudgetMs ?? 40000;
  const deadline = Date.now() + totalBudgetMs;

  let eligibleModels = [...initialModels];
  let lastErrorStatus: number | undefined;
  let lastErrorMessage: string | undefined;

  for (let round = 1; round <= maxRounds; round++) {
    if (eligibleModels.length === 0) break;

    const nextRoundModels: string[] = [];

    for (const modelName of eligibleModels) {
      const remainingMs = deadline - Date.now();
      if (remainingMs < 1500) {
        return {
          response: null,
          lastErrorStatus: lastErrorStatus || 504,
          lastErrorMessage: lastErrorMessage || 'Request time budget exceeded',
        };
      }

      const attemptTimeout = Math.min(perAttemptTimeoutMs, remainingMs);

      try {
        const response = await withTimeout(
          ai.models.generateContent(buildParams(modelName)),
          attemptTimeout,
          `${tag}:${modelName}`
        );
        if (response && response.text) {
          console.log(`[${tag}] Generated response with ${modelName} (round ${round})`);
          return { response, modelUsed: modelName };
        }
        lastErrorStatus = 502;
        lastErrorMessage = 'Empty model response';
        nextRoundModels.push(modelName);
      } catch (err: any) {
        const status = Number(err?.status || err?.code || 0) || undefined;
        const msg = String(err?.message || 'UNAVAILABLE');
        const isTimeout = Boolean(err?.isTimeout) || status === 504;
        lastErrorStatus = status;
        lastErrorMessage = msg;

        const isAuthError =
          status === 403 || msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED');
        const isQuotaOrMissing =
          status === 429 ||
          status === 404 ||
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('Quota exceeded') ||
          msg.includes('NOT_FOUND');
        const isTransient =
          isTimeout ||
          status === 503 ||
          status === 502 ||
          status === 500 ||
          msg.includes('UNAVAILABLE') ||
          msg.includes('high demand');

        if (isAuthError) {
          console.error(`[${tag}] Auth failure on ${modelName} (status 403)`);
          return { response: null, lastErrorStatus: 403, lastErrorMessage: msg };
        }

        console.log(
          `[${tag}] Model ${modelName} (round ${round}/${maxRounds}) unavailable (${status || 'ERR'}${
            isTimeout ? ' timeout' : ''
          })`
        );

        // Keep transient-error models for subsequent backoff rounds; drop 429/404 models
        if (isTransient && !isQuotaOrMissing) {
          nextRoundModels.push(modelName);
        }
      }
    }

    eligibleModels = nextRoundModels;

    if (eligibleModels.length > 0 && round < maxRounds) {
      const remainingAfterRound = deadline - Date.now();
      const backoffMs = Math.min(3500, 900 * Math.pow(2, round - 1) + Math.floor(Math.random() * 400));
      if (remainingAfterRound <= backoffMs + 2500) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, backoffMs));
    }
  }

  return { response: null, lastErrorStatus, lastErrorMessage };
}

function sendUpstreamError(res: express.Response, result: FallbackResult, defaultMessage: string) {
  if (result.lastErrorStatus === 403) {
    return res.status(403).json({
      error: 'Klucz API Gemini został odrzucony. Sprawdź konfigurację w Settings > Secrets.',
    });
  }
  if (result.lastErrorStatus === 429) {
    res.setHeader('Retry-After', '10');
    return res.status(429).json({
      error: 'Przekroczono chwilowy limit zapytań Gemini API. Odczekaj chwilę lub podłącz klucz z wyższym limitem w Settings > Secrets.',
    });
  }
  if (result.lastErrorStatus === 504) {
    return res.status(504).json({
      error: 'Model AI odpowiadał zbyt długo. Spróbuj ponownie za chwilę.',
    });
  }
  if (result.lastErrorStatus === 503) {
    res.setHeader('Retry-After', '5');
    return res.status(503).json({
      error: 'Serwery Gemini są chwilowo przeciążone (503). Odczekaj kilka sekund i spróbuj ponownie.',
    });
  }
  return res.status(503).json({ error: defaultMessage });
}

// Health check endpoint
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'OSINT Navigator API',
    hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
    models: ACTIVE_MODELS,
    timestamp: new Date().toISOString(),
  });
});

/**
 * POST /api/vision
 * Last 5 Meters Visual Verification & 360° Directional Gate
 */
app.post('/api/vision', async (req, res) => {
  console.log('[vision] request received');
  const { reference_image, current_image, target, last_position, preferred_model } = req.body || {};

  if (!reference_image && !current_image) {
    return res.status(400).json({
      error: 'reference_image and current_image are required',
    });
  }

  let refPart: { mimeType: string; data: string } | null = null;
  try {
    if (reference_image) {
      refPart = await resolveImagePart(reference_image);
    }
  } catch (err: any) {
    return res.status(400).json({
      error: err?.message || 'Niepoprawne lub zablokowane reference_image',
    });
  }

  let currPart: { mimeType: string; data: string } | null = null;
  try {
    if (current_image) {
      currPart = await resolveImagePart(current_image);
    }
  } catch (err: any) {
    return res.status(400).json({
      error: err?.message || 'Niepoprawne lub zablokowane current_image',
    });
  }

  if (!reference_image || !current_image || !refPart || !currPart) {
    return res.status(400).json({
      error: 'reference_image and current_image are required',
    });
  }

  const ai = getGeminiClient();
  if (!ai) {
    console.error('[vision] GEMINI_API_KEY missing on server');
    return res.status(500).json({ error: 'Brak klucza Gemini po stronie serwera' });
  }

  try {
    const safeTargetName = sanitizeText(target?.name, 200) || 'Punkt terenowy';
    const targetLat = isValidCoordinates(target?.lat, target?.lng) ? target.lat : 'brak';
    const targetLng = isValidCoordinates(target?.lat, target?.lng) ? target.lng : 'brak';
    const posLat = isValidCoordinates(last_position?.lat, last_position?.lng) ? last_position.lat : 'brak';
    const posLng = isValidCoordinates(last_position?.lat, last_position?.lng) ? last_position.lng : 'brak';
    const posAcc = typeof last_position?.accuracy === 'number' && Number.isFinite(last_position.accuracy)
      ? Math.round(last_position.accuracy)
      : '?';

    const systemPrompt = `Jesteś zaawansowanym systemem analizy wizyjnej, dopasowania dzień-vs-noc oraz precyzyjnego przenoszenia punktów ("OSTATNIE 5 METRÓW" - Cross-View Day-to-Night Matching & Pinpoint Transfer).

Otrzymujesz dwa zdjęcia:
1. [ZDJĘCIE REFERENCYJNE] (wzorzec celu — może być wykonane w nocy przy sztucznym świetle z ostrymi cieniami gałęzi, z ostrej perspektywy od dołu, z czerwoną kropką / znacznikiem celu).
2. [AKTUALNE ZDJĘCIE Z TERENU] (zdjęcie dzienne z auta/z ręki lub potencjalny dystraktor z tej samej okolicy; uwaga — kadr może być obrócony o 90° względem poziomu!).

Cel taktyczny: ${safeTargetName} (koordynaty: ${targetLat}, ${targetLng}).
Ostatnia pozycja GPS użytkownika: ${posLat}, ${posLng}, dokładność: ±${posAcc}m.

ZASADA KRYTYCZNA — KROK 0 ("STRUCTURAL INVARIANTS FIRST"):
1. CELOWO IGNORUJ zmienne oświetleniowe i sezonowe (ostre cienie gałęzi na tynku, barwę sztucznego światła vs światło dzienne, wilgoć, liście, zachmurzenie, porę dnia, a także ewentualny obrót zdjęcia o 90°).
2. NAJPIERW zmapuj wyłącznie NIEZMIENNIKI STRUKTURALNE (Structural Invariants):
   - Geometria i rozwidlenia pęknięć tynku/muru (np. ukośne pęknięcie schodkowe, pionowa rysa/dylatacja).
   - Kształt i lokalizacja ubytków/łuszczenia tynku przy krawędziach oraz dolnej strefie muru.
   - Profil dachu/okapu (np. falisty dach eternitowy/blaszany), wystający szczyt dachu w tle ponad murem.
   - Układ pni drzew bezpośrednio przy krawędzi obiektu, słupy, ogrodzenia, stałe elementy małej architektury.
3. JEŚLI geometria niezmienników NIE pasuje (np. inny obiekt w okolicy: stacja trafo, inny płot, siatka, inny budynek) -> ustaw samePlace: false, triageStatus: "ODRZUT", confidence < 35 i wyjaśnij sprzeczności.

KROK 1: IDENTYFIKACJA CHECKPOINTÓW I PARY KOTWIC (Anchor Pairs):
- Wylistuj niezmienniki w kategoriach: drzewa, korzenie, trawniki, chodniki, inne oraz w "structuralInvariants".
- Wypisz w "ignoredDistractors" elementy zakłócające, które zignorowano (np. cienie gałęzi w nocy, przesunięcie barw tynku, obrót kadru o 90°).
- Dla najważniejszych niezmienników podaj "anchorPairs": dokładne znormalizowane współrzędne (0.0-1.0) TEJ SAMEJ mikro-cechy na zdjęciu referencyjnym (refX, refY) i na aktualnym zdjęciu terenowym (currX, currY).

KROK 2: PRZENOSZENIE PUNKTU (Pinpoint Transfer & Relative Anchor Mapping):
- Odszukaj punkt docelowy (np. czerwoną kropkę / znacznik) na [ZDJĘCIE REFERENCYJNE] -> zapisz jako pinpointTransfer.refTarget {x, y}.
- Przenieś TEN SAM punkt fizyczny w przestrzeni 3D na [AKTUALNE ZDJĘCIE Z TERENU] (uwzględniając zmianę kąta widzenia i ewentualny obrót zdjęcia!) -> zapisz jako target {x, y} oraz pinpointTransfer.currTarget {x, y}.
- Opisz precyzyjnie "relativeAnchor" względem najbliższych niezmienników (np. "bezpośrednio pod krawędzią falistego okapu, w osi pionowej rysy / nad szczytem dachu w tle, X cm w lewo od głównego skośnego pęknięcia").

KROK 3: BRAMKA KIERUNKOWA 360° (N/E/S/W) I STATUS TRIAGE:
- Określ triageStatus: "MATCH" (pewność >= 72% i zgodne niezmienniki), "MOŻLIWE" (45-71%) lub "ODRZUT" (< 45% lub brak zgodności — dystraktor).
- Podaj punkty heatmapy (0.0-1.0) na aktualnym zdjęciu terenowym.

Zwróć wynik wyłącznie jako precyzyjny JSON zgodny ze schematem.`;

    const contents: any[] = [
      { text: systemPrompt },
      { text: '[ZDJĘCIE REFERENCYJNE]:' },
      { inlineData: { mimeType: refPart.mimeType, data: refPart.data } },
      { text: '[AKTUALNE ZDJĘCIE Z TERENU]:' },
      { inlineData: { mimeType: currPart.mimeType, data: currPart.data } },
    ];

    const visionSchema = {
      type: Type.OBJECT,
      properties: {
        triageStatus: { type: Type.STRING, description: 'MATCH, MOŻLIWE lub ODRZUT' },
        structuralInvariants: { type: Type.ARRAY, items: { type: Type.STRING } },
        ignoredDistractors: { type: Type.ARRAY, items: { type: Type.STRING } },
        orientationNote: { type: Type.STRING },
        anchorPairs: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              label: { type: Type.STRING },
              category: { type: Type.STRING },
              refX: { type: Type.NUMBER },
              refY: { type: Type.NUMBER },
              currX: { type: Type.NUMBER },
              currY: { type: Type.NUMBER },
              confidence: { type: Type.INTEGER },
            },
            required: ['label', 'refX', 'refY', 'currX', 'currY'],
          },
        },
        pinpointTransfer: {
          type: Type.OBJECT,
          properties: {
            refTarget: {
              type: Type.OBJECT,
              properties: { x: { type: Type.NUMBER }, y: { type: Type.NUMBER } },
            },
            currTarget: {
              type: Type.OBJECT,
              properties: { x: { type: Type.NUMBER }, y: { type: Type.NUMBER } },
            },
            relativeAnchor: { type: Type.STRING },
            estimatedPrecisionCm: { type: Type.INTEGER },
            transferRationale: { type: Type.STRING },
          },
          required: ['relativeAnchor', 'transferRationale'],
        },
        analiza_checkpointow: {
          type: Type.OBJECT,
          description: 'Ekstrakcja cech checkpointów terenowych',
          properties: {
            drzewa: { type: Type.ARRAY, items: { type: Type.STRING } },
            korzenie: { type: Type.ARRAY, items: { type: Type.STRING } },
            trawniki: { type: Type.ARRAY, items: { type: Type.STRING } },
            chodniki: { type: Type.ARRAY, items: { type: Type.STRING } },
            inne: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ['drzewa', 'korzenie', 'trawniki', 'chodniki', 'inne'],
        },
        bramka_walidacyjna: {
          type: Type.OBJECT,
          properties: {
            wykryty_kierunek: { type: Type.STRING },
            uzasadnienie: { type: Type.STRING },
            pewnosc_dopasowania_procent: { type: Type.INTEGER },
          },
          required: ['wykryty_kierunek', 'uzasadnienie', 'pewnosc_dopasowania_procent'],
        },
        status_walidacji: { type: Type.STRING },
        confidence: { type: Type.INTEGER },
        samePlace: { type: Type.BOOLEAN },
        verdict: { type: Type.STRING },
        hint: { type: Type.STRING },
        architecture: { type: Type.STRING },
        entrancePath: { type: Type.STRING },
        vegetation: { type: Type.STRING },
        fixedObjects: { type: Type.STRING },
        viewpoint: { type: Type.STRING },
        stableLandmarks: { type: Type.STRING },
        conflicts: { type: Type.STRING },
        targetVisible: { type: Type.BOOLEAN },
        target: {
          type: Type.OBJECT,
          properties: {
            x: { type: Type.NUMBER },
            y: { type: Type.NUMBER },
          },
        },
        punkty_heatmapy: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              x: { type: Type.NUMBER },
              y: { type: Type.NUMBER },
              kategoria: { type: Type.STRING },
              opis: { type: Type.STRING },
              waga: { type: Type.NUMBER },
            },
            required: ['x', 'y', 'kategoria', 'opis'],
          },
        },
      },
      required: [
        'triageStatus',
        'structuralInvariants',
        'pinpointTransfer',
        'analiza_checkpointow',
        'bramka_walidacyjna',
        'status_walidacji',
        'confidence',
        'samePlace',
        'verdict',
        'hint',
        'architecture',
        'entrancePath',
        'vegetation',
        'fixedObjects',
        'viewpoint',
        'stableLandmarks',
        'conflicts',
        'targetVisible',
      ],
    };

    const result = await generateWithFallback(
      ai,
      'vision',
      (modelName) => ({
        model: modelName,
        contents,
        config: {
          responseMimeType: 'application/json',
          responseSchema: visionSchema,
          ...(modelName === 'gemini-4-hydrogen'
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
        },
      }),
      {
        models: resolveModelOrder(preferred_model, ACTIVE_MODELS),
        timeoutMs: 22000,
        maxRounds: 3,
        totalBudgetMs: 45000,
      }
    );

    if (!result.response || !result.response.text) {
      return sendUpstreamError(
        res,
        result,
        'Wszystkie modele analizy wizyjnej są obecnie niedostępne. Spróbuj ponownie później.'
      );
    }

    const parsedResult = parseVisionResponse(result.response);
    return res.status(200).json({ ...parsedResult, modelUsed: result.modelUsed });
  } catch (error: any) {
    console.error('[vision] Error during vision execution:', error?.message || error);
    return res.status(500).json({
      error: error?.message || 'Błąd analizy obrazu przez serwer Gemini',
    });
  }
});

/**
 * Resolves a Plus Code (full or short + locality) into exact WGS84 coordinates.
 * Uses built-in multilingual city/prefix table first, then safely falls back to OpenStreetMap Nominatim for global cities.
 */
async function resolvePlusCodeOnServer(
  rawTextOrCode: string,
  localityHint?: string
): Promise<{
  lat: number;
  lng: number;
  fullPlusCode: string;
  shortCode: string;
  resolvedCity?: string;
} | null> {
  // 1. Instant local deterministic decode (full code or built-in Polish/European/Cyrillic city & prefix match)
  const localMatch = decodePlusCodeWithHint(rawTextOrCode, localityHint);
  if (localMatch) {
    return localMatch;
  }

  // 2. If it's a short Plus Code with an unfamiliar city name, query Nominatim for reference center
  const extracted = extractPlusCodeFromText(rawTextOrCode);
  if (!extracted || extracted.isFull) return null;

  const query = sanitizeText(localityHint || extracted.localityHint, 120);
  if (!query || query.length < 3) return null;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&limit=1`,
      {
        signal: controller.signal,
        headers: {
          'User-Agent': 'OSINT-Navigator-Geocoder/2.0',
          'Accept-Language': 'pl,en',
        },
      }
    );
    if (!res.ok) return null;
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0) return null;
    const refLat = parseFloat(rows[0].lat);
    const refLng = parseFloat(rows[0].lon);
    if (!isValidCoordinates(refLat, refLng)) return null;

    const fullCode = recoverNearestPlusCode(extracted.rawCode, refLat, refLng);
    const area = decodeFullPlusCode(fullCode);
    return {
      lat: area.latitudeCenter,
      lng: area.longitudeCenter,
      fullPlusCode: area.fullCode,
      shortCode: extracted.rawCode,
      resolvedCity: String(rows[0].display_name || query).split(',')[0].trim(),
    };
  } catch (err: any) {
    console.warn('[plus-code] Nominatim locality fallback failed:', err?.message);
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Deterministic multilingual NoteCam / Timestamp Camera metadata regex parser (PL/EN/UA/RU).
 */
function parseMultilingualStampDetails(rawText: string): {
  lat?: number;
  lng?: number;
  accuracyMeters?: number;
  altitudeMeters?: number;
  altitudeUncertaintyMeters?: number;
  stampLanguage?: string;
} {
  if (!rawText || typeof rawText !== 'string') return {};
  const text = rawText.replace(/,/g, '.');
  const out: {
    lat?: number;
    lng?: number;
    accuracyMeters?: number;
    altitudeMeters?: number;
    altitudeUncertaintyMeters?: number;
    stampLanguage?: string;
  } = {};

  if (/[іїєґ]/i.test(text) || /піднесення|точність|довгота|час/i.test(text)) {
    out.stampLanguage = 'UA (cyrylica)';
  } else if (/[ыэъё]/i.test(text) || /высота|точность|долгота|время/i.test(text)) {
    out.stampLanguage = 'RU (cyrylica)';
  } else if (/szerokość|długość|dokładność|wysokość/i.test(text)) {
    out.stampLanguage = 'PL';
  } else if (/latitude|longitude|accuracy|altitude/i.test(text)) {
    out.stampLanguage = 'EN';
  }

  const latMatch = text.match(/(?:широта|szerokość|szerokosc|latitude|lat)\s*[:=]?\s*(-?\d{1,2}\.\d{3,})/i);
  const lngMatch = text.match(/(?:довгота|долгота|długość|dlugosc|longitude|lng|lon)\s*[:=]?\s*(-?\d{1,3}\.\d{3,})/i);
  if (latMatch && lngMatch) {
    const lat = parseFloat(latMatch[1]);
    const lng = parseFloat(lngMatch[1]);
    if (isValidCoordinates(lat, lng)) {
      out.lat = lat;
      out.lng = lng;
    }
  }

  const accMatch = text.match(
    /(?:точність|точность|dokładność|dokladnosc|accuracy|acc)\s*[:=]?\s*[±~]?\s*(\d+(?:\.\d+)?)\s*(?:m|м)?/i
  );
  if (accMatch) {
    const acc = parseFloat(accMatch[1]);
    if (Number.isFinite(acc) && acc >= 0 && acc < 10000) {
      out.accuracyMeters = acc;
    }
  }

  const altMatch = text.match(
    /(?:піднесення|высота|wysokość|wysokosc|altitude|alt|ele)\s*[:=]?\s*(-?\d+(?:\.\d+)?)\s*(?:[±+-]\s*(\d+(?:\.\d+)?))?\s*(?:m|м)?/i
  );
  if (altMatch) {
    const alt = parseFloat(altMatch[1]);
    if (Number.isFinite(alt)) {
      out.altitudeMeters = alt;
    }
    if (altMatch[2]) {
      const altUnc = parseFloat(altMatch[2]);
      if (Number.isFinite(altUnc)) {
        out.altitudeUncertaintyMeters = altUnc;
      }
    }
  }

  return out;
}

/**
 * POST /api/extract-coordinates
 * Dedicated Multilingual Visual, Watermark GPS (NoteCam/Timestamp PL/EN/UA/RU) & Plus Code OCR Engine
 */
app.post('/api/extract-coordinates', async (req, res) => {
  console.log('[extract-coordinates] request received');
  const { image, top_crop, bottom_crop, preferred_model } = req.body || {};

  if (!image && !top_crop && !bottom_crop) {
    return res.status(400).json({ error: 'Brak obrazu lub wycinków pasów do analizy' });
  }

  const ai = getGeminiClient();
  if (!ai) {
    return res.status(500).json({ error: 'Brak klucza Gemini po stronie serwera' });
  }

  try {
    let topPart: { mimeType: string; data: string } | null = null;
    let bottomPart: { mimeType: string; data: string } | null = null;
    let mainPart: { mimeType: string; data: string } | null = null;

    if (top_crop) {
      try {
        topPart = await resolveImagePart(top_crop);
      } catch (err: any) {
        console.warn('[extract-coordinates] top_crop resolve notice:', err?.message);
      }
    }

    if (bottom_crop) {
      try {
        bottomPart = await resolveImagePart(bottom_crop);
      } catch (err: any) {
        console.warn('[extract-coordinates] bottom_crop resolve notice:', err?.message);
      }
    }

    if (image) {
      try {
        mainPart = await resolveImagePart(image);
      } catch (err: any) {
        console.warn('[extract-coordinates] image resolve notice:', err?.message);
      }
    }

    if (!topPart && !bottomPart && !mainPart) {
      return res.status(400).json({ error: 'Nie udało się zdekodować żadnego z wycinków obrazu' });
    }

    const prompt = `Jesteś wyspecjalizowanym wielojęzycznym systemem precyzyjnego odczytu metadanych GPS, nakładek aparatów oraz kodów Google Plus Code (Visual Multilingual GPS & Plus Code OCR Specialist).

OBSŁUGIWANE JĘZYKI I APLIKACJE NAKŁADEK (PL / EN / UA / RU):
- NoteCam / NoteCam @ iOS, Timestamp Camera, Solocator, GPS Map Camera.
- Etykiety w cyrylicy i łacińskie:
  * Szerokość: Широта / Szerokość / Latitude / Lat
  * Długość: Довгота / Долгота / Długość / Longitude / Lng / Lon
  * Wysokość: Піднесення / Высота / Wysokość / Altitude / Alt (np. 114.37±6.00 м)
  * Dokładność (promień błędu GPS): Точність / Точность / Dokładność / Accuracy / Acc (np. 3.54 м -> accuracyMeters: 3.54)
- Kody Google Plus Code: np. "636H+99W Warszawa", "636H+99W Варш...", "9G43636H+99W".

INSTRUKCJA ANALIZY:
1. ZBADUJ CAŁY KADR I PASKI BRZEGOWE:
   - Na zrzutach ekranu z telefonu stemple NoteCam lub paski Plus Code często leżą nad dolnym paskiem nawigacji lub czarnym marginesem.
   - Odczytaj każdą cyfrę bez zgadywania! Przepisz pełny tekst ramki stempla do "rawWatermarkText".
2. JEŚLI WYKRYJESZ STEMPEL GPS (PL/EN/UA/RU — np. Широта: 52.063294, Довгота: 21.008037, Точність: 3.54 м):
   - Ustaw hasVisualCoordinates: true, source: "watermark_ocr".
   - Wpisz dokładne coordinates { lat, lng, confidence }, accuracyMeters (np. 3.54), altitudeMeters (np. 114.37), altitudeUncertaintyMeters (np. 6.0), stampLanguage (np. "UA"), stampApp (np. "NoteCam @ iOS").
3. JEŚLI WYKRYJESZ PLUS CODE:
   - Wpisz sam kod w "plusCode" (wyłącznie znaki 23456789CFGHJMPQRVWX i "+"), miejscowość w "plusCodeLocality", hasVisualCoordinates: true, source: "plus_code_ocr".
4. ZAKAZ HALUCYNOWANIA INSTYTUCJI:
   - Nazwij punkt opisowo według rzeczywistego kadru (np. "Beżowy mur pod falistym dachem").
5. JEŚLI BRAK WSPÓŁRZĘDNYCH I PLUS CODE:
   - hasVisualCoordinates: false, source: "none", coordinates: null, plusCode: "", rawWatermarkText: "".`;

    const contents: any[] = [{ text: prompt }];

    if (bottomPart) {
      contents.push({ text: '[DOLNY PAS KADRU - PEŁNA ROZDZIELCZOŚĆ WYCINKA]:' });
      contents.push({ inlineData: { mimeType: bottomPart.mimeType, data: bottomPart.data } });
    }
    if (topPart) {
      contents.push({ text: '[GÓRNY PAS KADRU - PEŁNA ROZDZIELCZOŚĆ WYCINKA]:' });
      contents.push({ inlineData: { mimeType: topPart.mimeType, data: topPart.data } });
    }
    if (mainPart) {
      contents.push({ text: '[PEŁNY KADR ZDJĘCIA]:' });
      contents.push({ inlineData: { mimeType: mainPart.mimeType, data: mainPart.data } });
    }

    const ocrSchema = {
      type: Type.OBJECT,
      properties: {
        hasVisualCoordinates: { type: Type.BOOLEAN },
        source: { type: Type.STRING },
        plusCode: { type: Type.STRING },
        plusCodeLocality: { type: Type.STRING },
        accuracyMeters: { type: Type.NUMBER },
        altitudeMeters: { type: Type.NUMBER },
        altitudeUncertaintyMeters: { type: Type.NUMBER },
        stampLanguage: { type: Type.STRING },
        stampApp: { type: Type.STRING },
        coordinates: {
          type: Type.OBJECT,
          properties: {
            lat: { type: Type.NUMBER },
            lng: { type: Type.NUMBER },
            confidence: { type: Type.INTEGER },
          },
          required: ['lat', 'lng', 'confidence'],
        },
        rawWatermarkText: { type: Type.STRING },
        targetName: { type: Type.STRING },
        formattedAddress: { type: Type.STRING },
        tacticalDescription: { type: Type.STRING },
      },
      required: ['hasVisualCoordinates', 'source', 'targetName'],
    };

    const result = await generateWithFallback(
      ai,
      'extract-coordinates',
      (modelName) => ({
        model: modelName,
        contents,
        config: {
          responseMimeType: 'application/json',
          responseSchema: ocrSchema,
          ...(modelName === 'gemini-4-hydrogen'
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
        },
      }),
      {
        models: resolveModelOrder(preferred_model, OCR_MODELS),
        timeoutMs: 16000,
        maxRounds: 3,
        totalBudgetMs: 40000,
      }
    );

    if (!result.response || !result.response.text) {
      return sendUpstreamError(
        res,
        result,
        'Wszystkie modele OCR są obecnie niedostępne. Spróbuj ponownie później.'
      );
    }

    const raw = result.response.text || '';
    const parsed = extractJsonFromText(raw) || JSON.parse(raw);

    // Deterministic server-side enrichment for multilingual NoteCam/Timestamp stamps
    const stampParsed = parseMultilingualStampDetails(parsed?.rawWatermarkText || '');
    if (stampParsed.lat !== undefined && stampParsed.lng !== undefined && (!parsed?.coordinates || !isValidCoordinates(parsed.coordinates.lat, parsed.coordinates.lng))) {
      parsed.hasVisualCoordinates = true;
      parsed.source = parsed.source || 'watermark_ocr';
      parsed.coordinates = { lat: stampParsed.lat, lng: stampParsed.lng, confidence: 98 };
    }
    if (parsed.accuracyMeters === undefined && stampParsed.accuracyMeters !== undefined) {
      parsed.accuracyMeters = stampParsed.accuracyMeters;
    }
    if (parsed.altitudeMeters === undefined && stampParsed.altitudeMeters !== undefined) {
      parsed.altitudeMeters = stampParsed.altitudeMeters;
    }
    if (parsed.altitudeUncertaintyMeters === undefined && stampParsed.altitudeUncertaintyMeters !== undefined) {
      parsed.altitudeUncertaintyMeters = stampParsed.altitudeUncertaintyMeters;
    }
    if (!parsed.stampLanguage && stampParsed.stampLanguage) {
      parsed.stampLanguage = stampParsed.stampLanguage;
    }

    // Deterministic server-side Plus Code decoding whenever a Plus Code is detected in plusCode or rawWatermarkText
    const plusCodeCandidate = [parsed?.plusCode, parsed?.rawWatermarkText].filter(Boolean).join(' ');
    const plusCodeLocality = [parsed?.plusCodeLocality, parsed?.formattedAddress, parsed?.rawWatermarkText]
      .filter(Boolean)
      .join(' ');

    const decodedPlus = plusCodeCandidate
      ? await resolvePlusCodeOnServer(plusCodeCandidate, plusCodeLocality)
      : null;

    if (decodedPlus) {
      parsed.hasVisualCoordinates = true;
      parsed.source = 'plus_code_ocr';
      parsed.plusCode = decodedPlus.shortCode;
      parsed.fullPlusCode = decodedPlus.fullPlusCode;
      parsed.coordinates = {
        lat: decodedPlus.lat,
        lng: decodedPlus.lng,
        confidence: 99,
      };
      if (!parsed.formattedAddress && decodedPlus.resolvedCity) {
        parsed.formattedAddress = `${decodedPlus.shortCode} ${decodedPlus.resolvedCity} (${decodedPlus.fullPlusCode})`;
      }
      if (!parsed.rawWatermarkText) {
        parsed.rawWatermarkText = `${decodedPlus.shortCode}${decodedPlus.resolvedCity ? ` ${decodedPlus.resolvedCity}` : ''}`;
      }
    } else if (
      parsed?.coordinates &&
      (!isValidCoordinates(parsed.coordinates.lat, parsed.coordinates.lng) ||
        (parsed.coordinates.lat === 0 && parsed.coordinates.lng === 0))
    ) {
      parsed.hasVisualCoordinates = false;
      parsed.coordinates = null;
    }

    return res.status(200).json({ ...parsed, modelUsed: result.modelUsed });
  } catch (err: any) {
    console.error('[extract-coordinates] Error:', err?.message || err);
    return res.status(500).json({
      error: err?.message || 'Błąd odczytu współrzędnych ze zdjęcia',
    });
  }
});

/**
 * POST /api/run
 * OSINT Landmark Discovery & Geo-Location Analysis
 */
app.post('/api/run', async (req, res) => {
  console.log('[run] request received');
  const { image, clues, estimatedArea, preferred_model } = req.body || {};

  const safeClues = sanitizeText(clues, 1500);
  const safeArea = sanitizeText(estimatedArea, 200) || 'Nieokreślony';

  if (!image && !safeClues) {
    return res.status(400).json({
      error: 'Wymagane jest zdjęcie lub wskazówki tekstowe do analizy OSINT',
    });
  }

  const ai = getGeminiClient();
  if (!ai) {
    return res.status(500).json({ error: 'Brak klucza Gemini po stronie serwera' });
  }

  try {
    const contents: any[] = [];
    const prompt = `Jesteś ekspertem wywiadu geolokalizacyjnego (OSINT Geolocation Specialist).
Dokonaj analizy zdjęcia lub wskazówek tekstowych i zidentyfikuj dokładne współrzędne geograficzne miejsca (szerokość i długość geograficzna w stopniach dziesiętnych WGS84).

Wskazówki tekstowe / opis: ${safeClues || 'Brak'}
Szacowany obszar / miasto: ${safeArea}

KRYTYCZNE ZASADY ANALIZY:
1. SPRAWDŹ W PIERWSZEJ KOLEJNOŚCI CZY ZDJĘCIE ZAWIERA STEMPEL GPS LUB KOD GOOGLE PLUS CODE:
   - Zbadaj dolną i górną krawędź (również nad czarnym marginesem na zrzutach ekranu z telefonu) oraz wszystkie rogi.
   - Jeśli widać Google Plus Code (np. "636H+99W Warszawa", "636H+99W Варш...", "9G43636H+99W"), ODCZYTAJ GO BEZBŁĘDNIE (wyłącznie znaki 23456789CFGHJMPQRVWX i "+"), wpisz sam kod w polu "plusCode", a nazwę miejscowości w polu "plusCodeLocality" (nawet jeśli końcówka miasta jest zasłonięta ikoną). Serwer przeliczy Plus Code na dokładne współrzędne matematyczne!
   - Jeśli widać stempel LAT/LNG lub DMS (NoteCam, Solocator, GPS Map Camera), ODCZYTAJ DOKŁADNIE KAŻDĄ CYFRĘ i traktuj te współrzędne jako źródło prawdy.
2. ZAKAZ ZGADYWANIA INSTYTUCJI:
   - Nie nadawaj obiektowi nazwy instytucji (np. Komenda Policji), jeśli na zdjęciu nie widać jej fizycznego szyldu.
   - Nazwij punkt opisowo według rzeczywistego kadru lub ulicy.

Podaj:
- targetName: Nazwa obiektu / punktu
- plusCode: Wykryty kod Plus Code (jeśli widoczny, w przeciwnym razie pusty ciąg "")
- plusCodeLocality: Miasto/miejscowość obok Plus Code (np. "Warszawa", w przeciwnym razie "")
- coordinates: { lat: number, lng: number, confidence: number (0-100) }
- formattedAddress: pełny adres lub opis lokalizacji
- tacticalDescription: opis taktyczny i cechy szczególne
- landmarksIdentified: lista elementów rozpoznanych na zdjęciu/wskazówkach
- suggestedApproachAzimuth: zalecany azymut podejścia w stopniach (0-360)`;

    contents.push({ text: prompt });

    if (image) {
      try {
        const imgPart = await resolveImagePart(image);
        if (imgPart) {
          contents.push({ inlineData: { mimeType: imgPart.mimeType, data: imgPart.data } });
        }
      } catch (err: any) {
        return res.status(400).json({
          error: err?.message || 'Niepoprawny lub zablokowany obraz w zapytaniu OSINT',
        });
      }
    }

    const osintSchema = {
      type: Type.OBJECT,
      properties: {
        targetName: { type: Type.STRING },
        plusCode: { type: Type.STRING },
        plusCodeLocality: { type: Type.STRING },
        coordinates: {
          type: Type.OBJECT,
          properties: {
            lat: { type: Type.NUMBER },
            lng: { type: Type.NUMBER },
            confidence: { type: Type.INTEGER },
          },
          required: ['lat', 'lng', 'confidence'],
        },
        formattedAddress: { type: Type.STRING },
        tacticalDescription: { type: Type.STRING },
        landmarksIdentified: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        suggestedApproachAzimuth: { type: Type.NUMBER },
      },
      required: [
        'targetName',
        'coordinates',
        'formattedAddress',
        'tacticalDescription',
        'landmarksIdentified',
        'suggestedApproachAzimuth',
      ],
    };

    const result = await generateWithFallback(
      ai,
      'run',
      (modelName) => ({
        model: modelName,
        contents,
        config: {
          responseMimeType: 'application/json',
          responseSchema: osintSchema,
          ...(modelName === 'gemini-4-hydrogen'
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
        },
      }),
      {
        models: resolveModelOrder(preferred_model, OCR_MODELS),
        timeoutMs: 16000,
        maxRounds: 3,
        totalBudgetMs: 40000,
      }
    );

    if (!result.response || !result.response.text) {
      return sendUpstreamError(
        res,
        result,
        'Wszystkie modele geolokalizacji OSINT są obecnie niedostępne. Spróbuj ponownie później.'
      );
    }

    const raw = result.response.text || '';
    const parsed = extractJsonFromText(raw) || JSON.parse(raw);

    // If a Plus Code was found in response or clues, override with exact mathematical decoding
    const plusSource = [parsed?.plusCode, parsed?.formattedAddress, safeClues].filter(Boolean).join(' ');
    const decodedPlus = await resolvePlusCodeOnServer(
      plusSource,
      [parsed?.plusCodeLocality, parsed?.formattedAddress, safeArea].filter(Boolean).join(' ')
    );
    if (decodedPlus) {
      parsed.coordinates = {
        lat: decodedPlus.lat,
        lng: decodedPlus.lng,
        confidence: 99,
      };
      parsed.fullPlusCode = decodedPlus.fullPlusCode;
    }

    if (!parsed?.coordinates || !isValidCoordinates(parsed.coordinates.lat, parsed.coordinates.lng)) {
      return res.status(422).json({
        error: 'Model nie zwrócił poprawnych współrzędnych geograficznych. Dodaj więcej wskazówek tekstowych.',
      });
    }

    return res.status(200).json({ ...parsed, modelUsed: result.modelUsed });
  } catch (err: any) {
    console.error('[run] Error:', err?.message || err);
    return res.status(500).json({
      error: err?.message || 'Błąd geolokalizacji OSINT',
    });
  }
});

/**
 * POST /api/evaluate-ground-truth
 * Training Mode: Evaluates predicted pinpoint accuracy against a Ground Truth annotated image or manual GT coordinates.
 */
app.post('/api/evaluate-ground-truth', async (req, res) => {
  console.log('[evaluate-ground-truth] request received');
  const {
    candidate_image,
    ground_truth_image,
    predicted_point,
    predicted_match,
    manual_gt_point,
    relative_anchor,
    structural_invariants,
    preferred_model,
  } = req.body || {};

  if (!candidate_image || (!ground_truth_image && !manual_gt_point)) {
    return res.status(400).json({
      error: 'Wymagane jest zdjęcie kandydata oraz wzorzec Ground Truth (obraz lub ręczny punkt GT).',
    });
  }

  let candPart: { mimeType: string; data: string } | null = null;
  let gtPart: { mimeType: string; data: string } | null = null;
  try {
    candPart = await resolveImagePart(candidate_image);
    if (ground_truth_image) {
      gtPart = await resolveImagePart(ground_truth_image);
    }
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Niepoprawny format obrazu w trybie ćwiczeniowym' });
  }

  if (!candPart) {
    return res.status(400).json({ error: 'Nie udało się zdekodować zdjęcia kandydata' });
  }

  const predPt =
    predicted_point &&
    typeof predicted_point.x === 'number' &&
    typeof predicted_point.y === 'number' &&
    Number.isFinite(predicted_point.x) &&
    Number.isFinite(predicted_point.y)
      ? {
          x: Math.max(0, Math.min(1, predicted_point.x)),
          y: Math.max(0, Math.min(1, predicted_point.y)),
        }
      : null;

  // Fast deterministic path if operator set manual GT pin on candidate image directly without needing image-to-image alignment
  if (manual_gt_point && !gtPart && predPt) {
    const gtX = Math.max(0, Math.min(1, Number(manual_gt_point.x)));
    const gtY = Math.max(0, Math.min(1, Number(manual_gt_point.y)));
    const distNorm = Math.hypot(predPt.x - gtX, predPt.y - gtY);
    const deviationPercent = Math.round(distNorm * 1000) / 10;
    const estimatedDeviationCm = Math.round(distNorm * 450); // ~4.5m wall frame width heuristic
    const isPass = Boolean(predicted_match) && distNorm <= 0.14;

    return res.status(200).json({
      verdict: isPass ? 'PASS' : 'FAIL',
      groundTruthPoint: { x: gtX, y: gtY },
      predictedPoint: predPt,
      deviationPercent,
      estimatedDeviationCm,
      summary: isPass
        ? `Przeniesienie punktu mieści się w progu zaliczenia (odchylenie ${deviationPercent}% kadru, ok. ${estimatedDeviationCm} cm).`
        : `Odchylenie przekracza próg zaliczenia (${deviationPercent}% kadru, ok. ${estimatedDeviationCm} cm) lub status dopasowania jest błędny.`,
      decisiveFeatures: Array.isArray(structural_invariants) ? structural_invariants.slice(0, 4) : [],
      failureReasons: isPass
        ? []
        : [
            !predicted_match
              ? 'Kandydat nie został zakwalifikowany jako MATCH mimo obecności Ground Truth.'
              : `Przewidywany celownik odbiega o ${deviationPercent}% szerokości kadru od punktu Ground Truth.`,
          ],
    });
  }

  const ai = getGeminiClient();
  if (!ai) {
    return res.status(500).json({ error: 'Brak klucza Gemini po stronie serwera' });
  }

  try {
    const prompt = `Jesteś niezależnym sędzią ćwiczenia OSINT (Ground Truth Evaluator).

Otrzymujesz dwa obrazy:
1. [ZDJĘCIE KANDYDATA] — surowe zdjęcie terenowe, na którym aplikacja wyznaczyła punkt celu: ${
      predPt ? `x=${predPt.x.toFixed(3)}, y=${predPt.y.toFixed(3)}` : 'BRAK'
    }, status dopasowania: ${predicted_match ? 'MATCH' : 'BRAK MATCH'}. Opis kotwicy: "${sanitizeText(
      relative_anchor,
      300
    )}".
2. [WZORZEC GROUND TRUTH] — zdjęcie tej samej sceny (uwaga: może być obrócone względem kandydata!) z naniesioną adnotacją (np. żółta etykieta/strzałka/kropka wskazująca prawdziwą pozycję celu).

ZADANIE:
1. Zlokalizuj na [WZORZEC GROUND TRUTH] dokładne położenie znacznika odpowiedzi (grot strzałki / kropka celu) i przemapuj TEN SAM punkt fizyczny w układzie współrzędnych [ZDJĘCIE KANDYDATA] (znormalizowane 0.0-1.0, z poszanowaniem ewentualnego obrotu o 90°). Zapisz jako groundTruthPoint { x, y }.
2. Wypisz w "decisiveFeatures" 3-5 cech niezmienniczych, które przesądziły o identyfikacji miejsca (np. pęknięcie, dylatacja, falisty okap, pień drzewa, szczyt dachu w tle).
3. Pole "failureReasons": jeśli przewidywany punkt jest zgodny z Ground Truth (odchylenie małe, status MATCH poprawny), zwróć PUSTĄ tablicę []. Wypisz powody błędów WYŁĄCZNIE wtedy, gdy punkt jest wyraźnie przesunięty (>14% kadru) lub status dopasowania jest błędny.`;

    const contents: any[] = [
      { text: prompt },
      { text: '[ZDJĘCIE KANDYDATA]:' },
      { inlineData: { mimeType: candPart.mimeType, data: candPart.data } },
    ];
    if (gtPart) {
      contents.push({ text: '[WZORZEC GROUND TRUTH]:' });
      contents.push({ inlineData: { mimeType: gtPart.mimeType, data: gtPart.data } });
    }

    const gtSchema = {
      type: Type.OBJECT,
      properties: {
        groundTruthPoint: {
          type: Type.OBJECT,
          properties: { x: { type: Type.NUMBER }, y: { type: Type.NUMBER } },
          required: ['x', 'y'],
        },
        summary: { type: Type.STRING },
        decisiveFeatures: { type: Type.ARRAY, items: { type: Type.STRING } },
        failureReasons: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: ['groundTruthPoint', 'summary', 'decisiveFeatures', 'failureReasons'],
    };

    const result = await generateWithFallback(
      ai,
      'evaluate-ground-truth',
      (modelName) => ({
        model: modelName,
        contents,
        config: {
          responseMimeType: 'application/json',
          responseSchema: gtSchema,
          ...(modelName === 'gemini-4-hydrogen'
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
        },
      }),
      {
        models: resolveModelOrder(preferred_model, OCR_MODELS),
        timeoutMs: 16000,
        maxRounds: 3,
        totalBudgetMs: 40000,
      }
    );

    if (!result.response || !result.response.text) {
      return sendUpstreamError(res, result, 'Nie udało się ocenić wzorca Ground Truth.');
    }

    const parsed = extractJsonFromText(result.response.text) || JSON.parse(result.response.text);
    const gtPoint =
      parsed?.groundTruthPoint &&
      Number.isFinite(Number(parsed.groundTruthPoint.x)) &&
      Number.isFinite(Number(parsed.groundTruthPoint.y))
        ? {
            x: Math.max(0, Math.min(1, Number(parsed.groundTruthPoint.x))),
            y: Math.max(0, Math.min(1, Number(parsed.groundTruthPoint.y))),
          }
        : null;

    const distNorm = gtPoint && predPt ? Math.hypot(predPt.x - gtPoint.x, predPt.y - gtPoint.y) : 1;
    const deviationPercent = Math.round(distNorm * 1000) / 10;
    const estimatedDeviationCm = Math.round(distNorm * 450);
    const isPass = Boolean(predicted_match) && Boolean(gtPoint) && Boolean(predPt) && distNorm <= 0.14;

    const failureReasons: string[] = Array.isArray(parsed?.failureReasons)
      ? parsed.failureReasons.map((x: any) => String(x)).filter(Boolean)
      : [];
    if (!isPass && distNorm > 0.14 && gtPoint && predPt) {
      failureReasons.unshift(`Odchylenie geometryczne celownika: ${deviationPercent}% kadru (~${estimatedDeviationCm} cm > próg 14%).`);
    }
    if (!predicted_match) {
      failureReasons.unshift('Model nie oznaczył właściwego kandydata jako MATCH.');
    }

    return res.status(200).json({
      verdict: isPass ? 'PASS' : 'FAIL',
      groundTruthPoint: gtPoint,
      predictedPoint: predPt,
      deviationPercent,
      estimatedDeviationCm,
      summary:
        parsed?.summary ||
        (isPass
          ? `Zaliczono: odchylenie ${deviationPercent}% kadru (~${estimatedDeviationCm} cm).`
          : `Niezaliczono: odchylenie ${deviationPercent}% kadru (~${estimatedDeviationCm} cm).`),
      decisiveFeatures: Array.isArray(parsed?.decisiveFeatures)
        ? parsed.decisiveFeatures.map((x: any) => String(x)).filter(Boolean)
        : [],
      failureReasons,
      modelUsed: result.modelUsed,
    });
  } catch (err: any) {
    console.error('[evaluate-ground-truth] Error:', err?.message || err);
    return res.status(500).json({ error: err?.message || 'Błąd oceny Ground Truth' });
  }
});

/**
 * POST /api/area-intel
 * Grounded Tactical Area Reconnaissance using Google Search Grounding
 */
app.post('/api/area-intel', async (req, res) => {
  console.log('[area-intel] request received');
  const { lat, lng, targetName, preferred_model } = req.body || {};

  const numLat = Number(lat);
  const numLng = Number(lng);
  if (!isValidCoordinates(numLat, numLng)) {
    return res.status(400).json({ error: 'Wymagane poprawne współrzędne geograficzne (lat, lng)' });
  }

  const ai = getGeminiClient();
  if (!ai) {
    return res.status(500).json({ error: 'Brak klucza Gemini po stronie serwera' });
  }

  const safeName = sanitizeText(targetName, 200) || 'Punkt terenowy';

  try {
    const prompt = `Przygotuj zwięzły, konkretny raport rekonesansu terenowego (OSINT Area Brief) w języku polskim dla punktu:
Nazwa: ${safeName}
Współrzędne WGS84: ${numLat.toFixed(6)}, ${numLng.toFixed(6)}

Uwzględnij w krótkich punktach:
1. Najbliższe ulice, skrzyżowania i charakterystyka zabudowy/terenu.
2. Kluczowe stałe punkty orientacyjne (landmarks) w promieniu ~150 metrów ułatwiające weryfikację wizualną.
3. Dostępność piesza / komunikacyjna i potencjalne przeszkody terenowe (ogrodzenia, schody, zieleń, nabrzeże).
4. Wskazówki dla operatora na ostatnie 20 metrów podejścia.

Bądź precyzyjny i opieraj się wyłącznie na zweryfikowanych danych geograficznych. Nie wymyślaj nieistniejących obiektów.`;

    const result = await generateWithFallback(
      ai,
      'area-intel',
      (modelName) => ({
        model: modelName,
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }],
        },
      }),
      {
        models: resolveModelOrder(preferred_model, ACTIVE_MODELS),
        timeoutMs: 12000,
        maxRounds: 2,
        totalBudgetMs: 25000,
      }
    );

    if (!result.response || !result.response.text) {
      return sendUpstreamError(
        res,
        result,
        'Nie udało się pobrać raportu rozpoznania obszaru. Spróbuj ponownie później.'
      );
    }

    const chunks = result.response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const sources: Array<{ title: string; uri: string }> = [];
    const seen = new Set<string>();

    for (const chunk of chunks) {
      const uri = chunk?.web?.uri;
      const title = chunk?.web?.title;
      if (typeof uri === 'string' && (uri.startsWith('https://') || uri.startsWith('http://')) && !seen.has(uri)) {
        seen.add(uri);
        sources.push({
          title: typeof title === 'string' && title.trim() ? title.trim() : uri,
          uri,
        });
      }
    }

    return res.status(200).json({
      brief: result.response.text.trim(),
      sources,
      modelUsed: result.modelUsed,
      generatedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('[area-intel] Error:', err?.message || err);
    return res.status(500).json({
      error: err?.message || 'Błąd pobierania raportu rozpoznania obszaru',
    });
  }
});

// JSON 404 for unknown API routes
app.all('/api/*', (_req, res) => {
  res.status(404).json({ error: 'Nie znaleziono zasobu API' });
});

// Setup Vite middleware in dev or serve dist in production
async function startServer() {
  const isProduction = process.env.NODE_ENV === 'production';

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[OSINT Navigator] Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
