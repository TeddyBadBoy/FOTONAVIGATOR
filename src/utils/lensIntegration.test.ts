/**
 * Unit tests for Google Lens Integration utility module
 */

import {
  generateLensSearchUrl,
  prepareImageForLens,
  parseLensApiResponse,
  dataUrlToBlob,
} from './lensIntegration';

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

console.log('========================================');
console.log('URUCHAMIANIE TESTÓW: Google Lens Integration');
console.log('========================================');

// Test 1: Generate Lens search URL for HTTP url
try {
  const httpUrl = 'https://images.unsplash.com/photo-1448375240586-882707db888b';
  const lensUrl = generateLensSearchUrl(httpUrl);
  assert(lensUrl.startsWith('https://lens.google.com/uploadbyurl?url='), 'Błędny format URL dla zewnętrznego zdjęcia');
  assert(lensUrl.includes(encodeURIComponent(httpUrl)), 'URL nie zawiera zakodowanego adresu obrazka');
  console.log('  ✓ PASS: 1. Generowanie URL Google Lens dla HTTP URL');
} catch (e: any) {
  console.error('  ✗ FAIL: 1. Generowanie URL Google Lens dla HTTP URL', e.message);
  process.exit(1);
}

// Test 2: Prepare image payload for HTTP URL
try {
  const payload = prepareImageForLens({
    image: 'https://example.com/p1_target.jpg',
    hl: 'pl',
    country: 'pl',
    targetCoordinates: { lat: 52.185114, lng: 21.070855 },
  });
  assert(payload.mode === 'url', 'Błędny tryb payloadu');
  assert(payload.serpApiParams.engine === 'google_lens', 'Błędna nazwa silnika SerpApi');
  assert(payload.serpApiParams.url === 'https://example.com/p1_target.jpg', 'Brak URL w parametrach');
  assert(payload.serpApiParams.hl === 'pl', 'Błędny język hl');
  console.log('  ✓ PASS: 2. Przygotowanie payloadu Lens dla URL');
} catch (e: any) {
  console.error('  ✗ FAIL: 2. Przygotowanie payloadu Lens dla URL', e.message);
  process.exit(1);
}

// Test 3: Prepare image payload for Data URL (captured photo)
try {
  const sampleDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const payload = prepareImageForLens({
    image: sampleDataUrl,
    hl: 'pl',
  });
  assert(payload.mode === 'base64_upload', 'Błędny tryb payloadu dla dataUrl');
  assert(payload.isDataUrl === true, 'Flaga isDataUrl powinna być true');
  assert(payload.byteSizeEstimate > 0, 'Estymacja rozmiaru bajtów powinna być > 0');
  console.log('  ✓ PASS: 3. Przygotowanie payloadu Lens dla captured Data URL');
} catch (e: any) {
  console.error('  ✗ FAIL: 3. Przygotowanie payloadu Lens dla captured Data URL', e.message);
  process.exit(1);
}

// Test 4: Parse Lens API response (exact & visual matches)
try {
  const rawApiResponse = {
    exact_matches: [
      {
        title: 'Plac Rembowskiego 6 - Widok na Skwer',
        link: 'https://fotopolska.eu/warszawa/plac_rembowskiego',
        source: 'fotopolska.eu',
        thumbnail: 'https://example.com/thumb1.jpg',
      },
    ],
    visual_matches: [
      {
        title: 'Słup oświetleniowy parkowy Warszawa Sadyba',
        link: 'https://warszawa.wikia.org/wiki/Sadyba',
        source: 'wikia.org',
        thumbnail: 'https://example.com/thumb2.jpg',
      },
      {
        title: 'Chodnik i krawężnik w parku',
        link: 'https://example.com/photo3',
      },
    ],
    knowledge_graph: {
      title: 'Plac Rembowskiego',
      subtitle: 'Plac w Warszawie na Sadybie',
      description: 'Zabytkowy układ urbanistyczny osiedla Sadyba.',
    },
    search_metadata: {
      google_lens_url: 'https://lens.google.com/search?p=sample',
    },
  };

  const parsed = parseLensApiResponse(rawApiResponse);
  assert(parsed.exactMatches.length === 1, 'Powinno być 1 dopasowanie dokładne');
  assert(parsed.exactMatches[0].isExact === true, 'Flaga isExact powinna być true');
  assert(parsed.exactMatches[0].source === 'fotopolska.eu', 'Błędne źródło dopasowania');
  assert(parsed.visualMatches.length === 2, 'Powinny być 2 dopasowania wizualne');
  assert(parsed.visualMatches[0].isExact === false, 'Flaga isExact powinna być false');
  assert(parsed.knowledgeGraph?.title === 'Plac Rembowskiego', 'Błędny tytuł Knowledge Graph');
  console.log('  ✓ PASS: 4. Parsowanie exact_matches i visual_matches z odpowiedzi Lens');
} catch (e: any) {
  console.error('  ✗ FAIL: 4. Parsowanie odpowiedzi Lens', e.message);
  process.exit(1);
}

// Test 5: Convert Data URL to native Blob
try {
  const sampleDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const blob = dataUrlToBlob(sampleDataUrl);
  assert(blob.size > 0, 'Rozmiar Bloba powinien być > 0');
  assert(blob.type === 'image/png', 'Mime type powinien być image/png');
  console.log('  ✓ PASS: 5. Konwersja Data URL do Bloba');
} catch (e: any) {
  console.error('  ✗ FAIL: 5. Konwersja Data URL do Bloba', e.message);
  process.exit(1);
}

console.log('\nWSZYSTKIE TESTY GOOGLE LENS INTEGRATION PRZESZŁY POMYŚLNIE!\n');
