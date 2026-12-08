/**
 * Utility module for preparing captured and reference images for Google Lens integration.
 * Supports:
 * - Direct Google Lens reverse search query preparation
 * - SerpApi Google Lens engine payload generation (exact_matches, visual_matches)
 * - Base64 / Data URL to Blob / FormData conversions for multipart file upload
 * - Parsing and normalizing Lens match responses
 */

export interface LensQueryParams {
  image: string; // URL, Base64 data URL, or binary representation
  hl?: string;   // Language (e.g. 'pl', 'en')
  country?: string; // Country code (e.g. 'pl', 'us')
  targetCoordinates?: {
    lat: number;
    lng: number;
  };
}

export interface PreparedLensPayload {
  mode: 'url' | 'base64_upload' | 'direct_link';
  lensUrl: string;
  serpApiParams: {
    engine: 'google_lens';
    url?: string;
    hl: string;
    country: string;
  };
  headers: Record<string, string>;
  isDataUrl: boolean;
  byteSizeEstimate: number;
}

export interface LensVisualMatch {
  title: string;
  link: string;
  source?: string;
  thumbnail?: string;
  isExact: boolean;
}

export interface LensParsedResult {
  exactMatches: LensVisualMatch[];
  visualMatches: LensVisualMatch[];
  knowledgeGraph?: {
    title?: string;
    subtitle?: string;
    description?: string;
  };
  searchUrl?: string;
}

/**
 * Converts a base64 Data URL to a native Blob for file uploads (Lens / SerpApi upload).
 */
export function dataUrlToBlob(dataUrl: string): Blob {
  const arr = dataUrl.split(',');
  const mimeMatch = arr[0].match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const bstr = atob(arr[1] || '');
  let n = bstr.length;
  const u8arr = new Uint8Array(n);
  while (n--) {
    u8arr[n] = bstr.charCodeAt(n);
  }
  return new Blob([u8arr], { type: mime });
}

/**
 * Generates direct Google Lens search URL based on the image format.
 */
export function generateLensSearchUrl(imageUrlOrData: string): string {
  if (!imageUrlOrData) return 'https://lens.google.com/';

  const trimmed = imageUrlOrData.trim();
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return `https://lens.google.com/uploadbyurl?url=${encodeURIComponent(trimmed)}`;
  }

  // For data URLs or raw base64, direct entry point is Google Lens home / upload
  return 'https://lens.google.com/';
}

/**
 * Prepares image for Google Lens / SerpApi integration.
 * Calculates metadata, byte sizes and exact/visual matching payload schemas.
 */
export function prepareImageForLens(params: LensQueryParams): PreparedLensPayload {
  const { image, hl = 'pl', country = 'pl' } = params;
  const isDataUrl = typeof image === 'string' && image.startsWith('data:');
  const isHttpUrl = typeof image === 'string' && (image.startsWith('http://') || image.startsWith('https://'));

  let byteSizeEstimate = 0;
  if (isDataUrl) {
    // base64 size calculation
    const base64Length = image.split(',')[1]?.length || 0;
    byteSizeEstimate = Math.round((base64Length * 3) / 4);
  } else if (typeof image === 'string') {
    byteSizeEstimate = image.length;
  }

  const lensUrl = generateLensSearchUrl(image);

  return {
    mode: isHttpUrl ? 'url' : isDataUrl ? 'base64_upload' : 'direct_link',
    lensUrl,
    serpApiParams: {
      engine: 'google_lens',
      url: isHttpUrl ? image : undefined,
      hl,
      country,
    },
    headers: {
      'Accept': 'application/json',
      'Content-Type': 'application/json',
    },
    isDataUrl,
    byteSizeEstimate,
  };
}

/**
 * Parses response from Google Lens API / SerpApi Lens engine into normalized matches.
 */
export function parseLensApiResponse(rawResponse: any): LensParsedResult {
  if (!rawResponse || typeof rawResponse !== 'object') {
    return {
      exactMatches: [],
      visualMatches: [],
    };
  }

  const exactMatches: LensVisualMatch[] = [];
  const visualMatches: LensVisualMatch[] = [];

  // Parse exact_matches if present
  if (Array.isArray(rawResponse.exact_matches)) {
    for (const item of rawResponse.exact_matches) {
      if (item && (item.title || item.link)) {
        exactMatches.push({
          title: item.title || 'Dopasowanie dokładne',
          link: item.link || '',
          source: item.source || item.displayed_link || '',
          thumbnail: item.thumbnail || '',
          isExact: true,
        });
      }
    }
  }

  // Parse visual_matches if present
  if (Array.isArray(rawResponse.visual_matches)) {
    for (const item of rawResponse.visual_matches) {
      if (item && (item.title || item.link)) {
        visualMatches.push({
          title: item.title || 'Dopasowanie wizualne',
          link: item.link || '',
          source: item.source || item.displayed_link || '',
          thumbnail: item.thumbnail || '',
          isExact: false,
        });
      }
    }
  }

  // Parse knowledge_graph if available
  let knowledgeGraph: LensParsedResult['knowledgeGraph'] = undefined;
  if (rawResponse.knowledge_graph) {
    knowledgeGraph = {
      title: rawResponse.knowledge_graph.title,
      subtitle: rawResponse.knowledge_graph.subtitle,
      description: rawResponse.knowledge_graph.description,
    };
  }

  return {
    exactMatches,
    visualMatches,
    knowledgeGraph,
    searchUrl: rawResponse.search_metadata?.google_lens_url || undefined,
  };
}
