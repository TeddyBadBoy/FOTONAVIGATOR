import { VisionVerificationResponse } from '../types';

/**
 * Extracts raw generated text from all known Gemini API response formats:
 * - Interactions API: payload.steps[].content[].text (type: 'model_output')
 * - Legacy Interactions: payload.output[].content[].text
 * - Simple payload strings: payload.output_text or payload.outputText or payload.text
 * - Standard Gemini SDK / REST: payload.candidates[].content.parts[].text
 * - Direct string input
 */
export function outputText(payload: any): string {
  if (!payload) return '';
  if (typeof payload === 'string') return payload;
  if (typeof payload?.output_text === 'string') return payload.output_text;
  if (typeof payload?.outputText === 'string') return payload.outputText;
  if (typeof payload?.text === 'string') return payload.text;

  // 1. Check Interactions API: steps -> content -> text
  if (Array.isArray(payload?.steps)) {
    const parts: string[] = [];
    for (const step of payload.steps) {
      // Model output step
      if (step?.type === 'model_output' || step?.type === 'model' || !step?.type) {
        if (typeof step?.text === 'string') {
          parts.push(step.text);
        }
        if (Array.isArray(step?.content)) {
          for (const item of step.content) {
            if (typeof item === 'string') parts.push(item);
            else if (typeof item?.text === 'string') parts.push(item.text);
          }
        }
      }
    }
    const combined = parts.join('');
    if (combined.trim().length > 0) {
      return combined;
    }
  }

  // 2. Check Legacy Interactions output: output -> content -> text
  if (Array.isArray(payload?.output)) {
    const fromOutput = payload.output
      .flatMap((x: any) => (Array.isArray(x?.content) ? x.content : [x]))
      .map((c: any) => (typeof c === 'string' ? c : c?.text || ''))
      .join('');

    if (fromOutput.trim().length > 0) {
      return fromOutput;
    }
  }

  // 3. Check Standard REST / SDK candidates: candidates[].content.parts[].text
  if (Array.isArray(payload?.candidates)) {
    const fromCandidates = payload.candidates
      .flatMap((cand: any) => cand?.content?.parts || [])
      .map((part: any) => (typeof part === 'string' ? part : part?.text || ''))
      .join('');

    if (fromCandidates.trim().length > 0) {
      return fromCandidates;
    }
  }

  // 4. Nested response / data wrapper
  if (payload?.response) {
    const fromNested = outputText(payload.response);
    if (fromNested.trim().length > 0) return fromNested;
  }

  return '';
}

/**
 * Extracts and parses JSON from raw text strings, stripping markdown code fences or conversational text.
 */
export function extractJsonFromText(rawText: string): any {
  if (!rawText || typeof rawText !== 'string') return null;

  const trimmed = rawText.trim();

  // Try direct parse first
  try {
    return JSON.parse(trimmed);
  } catch {
    // Continue to fallback extractors
  }

  // Check markdown code blocks: ```json ... ``` or ``` ... ```
  const codeBlockMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (codeBlockMatch && codeBlockMatch[1]) {
    try {
      return JSON.parse(codeBlockMatch[1].trim());
    } catch {
      // Continue to regex match
    }
  }

  // Regex greedy JSON object match { ... }
  const jsonObjectMatch = trimmed.match(/\{[\s\S]*\}/);
  if (jsonObjectMatch) {
    try {
      return JSON.parse(jsonObjectMatch[0]);
    } catch {
      // Failed to parse
    }
  }

  return null;
}

/**
 * Validates, normalizes and completes a VisionVerificationResponse structure.
 * Guarantees that all required fields exist and values are within valid operational bounds.
 */
export function parseVisionResponse(
  rawGeminiResponse: any,
  fallbackContext = 'Brak danych wizualnych'
): VisionVerificationResponse {
  // 1. Extract string representation if given an API response object
  const extractedText = typeof rawGeminiResponse === 'string'
    ? rawGeminiResponse
    : outputText(rawGeminiResponse);

  // If the input was already a pre-parsed JavaScript object that matches schema
  let parsed: any = null;
  if (
    rawGeminiResponse &&
    typeof rawGeminiResponse === 'object' &&
    !Array.isArray(rawGeminiResponse) &&
    ('confidence' in rawGeminiResponse || 'verdict' in rawGeminiResponse)
  ) {
    parsed = { ...rawGeminiResponse };
  } else if (extractedText) {
    parsed = extractJsonFromText(extractedText);
  }

  // 2. If parsing completely failed, construct safe fallback
  if (!parsed || typeof parsed !== 'object') {
    return {
      confidence: 0,
      samePlace: false,
      verdict: 'Otrzymano odpowiedź w formacie niestandardowym',
      hint: 'Spróbuj zrobić wyraźniejsze ujęcie obiektu z innej perspektywy',
      architecture: 'Brak jednoznacznych cech architektonicznych',
      entrancePath: 'Brak widocznych ścieżek/wejść',
      vegetation: 'Brak danych o roślinności',
      fixedObjects: 'Brak danych o obiektach stałych',
      viewpoint: 'Niezidentyfikowany kąt widzenia',
      stableLandmarks: 'Weryfikacja w toku',
      conflicts: extractedText ? extractedText.slice(0, 300) : fallbackContext,
      targetVisible: false,
      target: null,
      rawText: extractedText || undefined,
    };
  }

  // 3. Sanitize and bound confidence (0 - 100)
  let confidence = Number(parsed.confidence);
  if (isNaN(confidence)) {
    confidence = parsed.samePlace ? 85 : 0;
  }
  confidence = Math.max(0, Math.min(100, Math.round(confidence)));

  // 4. Sanitize target coordinates (x, y normalized 0.0 - 1.0)
  let targetObj: { x: number; y: number } | null = null;
  const isTargetVisible = Boolean(parsed.targetVisible);

  if (
    parsed.target &&
    typeof parsed.target.x === 'number' &&
    typeof parsed.target.y === 'number' &&
    !isNaN(parsed.target.x) &&
    !isNaN(parsed.target.y)
  ) {
    targetObj = {
      x: Math.max(0, Math.min(1, parsed.target.x)),
      y: Math.max(0, Math.min(1, parsed.target.y)),
    };
  } else if (isTargetVisible) {
    // Default center reticle if target is marked visible but coordinates omitted
    targetObj = { x: 0.5, y: 0.5 };
  }

  // 5. Sanitize Checkpoint Analysis
  const sanitizeList = (val: any): string[] => {
    if (Array.isArray(val)) {
      return val.map((x) => String(x).trim()).filter((x) => x.length > 0);
    }
    if (typeof val === 'string' && val.trim().length > 0) {
      return [val.trim()];
    }
    return [];
  };

  let checkpointAnalysis: any = undefined;
  if (parsed.analiza_checkpointow && typeof parsed.analiza_checkpointow === 'object') {
    checkpointAnalysis = {
      drzewa: sanitizeList(parsed.analiza_checkpointow.drzewa),
      korzenie: sanitizeList(parsed.analiza_checkpointow.korzenie),
      trawniki: sanitizeList(parsed.analiza_checkpointow.trawniki),
      chodniki: sanitizeList(parsed.analiza_checkpointow.chodniki),
      inne: sanitizeList(parsed.analiza_checkpointow.inne),
    };
  }

  // 6. Sanitize Validation Gate
  let validationGate: any = undefined;
  if (parsed.bramka_walidacyjna && typeof parsed.bramka_walidacyjna === 'object') {
    let rawDir = String(parsed.bramka_walidacyjna.wykryty_kierunek || 'N').toUpperCase().trim();
    if (!['N', 'S', 'E', 'W'].includes(rawDir)) {
      if (rawDir.includes('PÓŁNOC') || rawDir.includes('NORTH')) rawDir = 'N';
      else if (rawDir.includes('POŁUDNIE') || rawDir.includes('SOUTH')) rawDir = 'S';
      else if (rawDir.includes('WSCHÓD') || rawDir.includes('EAST')) rawDir = 'E';
      else if (rawDir.includes('ZACHÓD') || rawDir.includes('WEST')) rawDir = 'W';
      else rawDir = 'N';
    }

    let gateConfidence = Number(parsed.bramka_walidacyjna.pewnosc_dopasowania_procent);
    if (isNaN(gateConfidence)) {
      gateConfidence = confidence || 85;
    }
    gateConfidence = Math.max(0, Math.min(100, Math.round(gateConfidence)));

    const dirLabels: Record<string, { name: string; sector: string }> = {
      N: { name: 'PÓŁNOC [N]', sector: '315° – 045° (Sektor 90°)' },
      E: { name: 'WSCHÓD [E]', sector: '045° – 135° (Sektor 90°)' },
      S: { name: 'POŁUDNIE [S]', sector: '135° – 225° (Sektor 90°)' },
      W: { name: 'ZACHÓD [W]', sector: '225° – 315° (Sektor 90°)' },
    };

    validationGate = {
      wykryty_kierunek: rawDir,
      uzasadnienie: String(
        parsed.bramka_walidacyjna.uzasadnienie ||
          'Kierunek oszacowano na podstawie układu roślinności, nawierzchni i punktów stałych.'
      ),
      pewnosc_dopasowania_procent: gateConfidence,
      sektor_katowy: dirLabels[rawDir]?.sector || `${rawDir} (Sektor 90°)`,
      kierunek_pelna_nazwa: dirLabels[rawDir]?.name || `KIERUNEK ${rawDir}`,
      kierunek_zgodny_z_referencja:
        parsed.bramka_walidacyjna.kierunek_zgodny_z_referencja !== undefined
          ? Boolean(parsed.bramka_walidacyjna.kierunek_zgodny_z_referencja)
          : Boolean(parsed.samePlace),
    };
  }

  // 7. Sanitize Validation Status
  let statusWalidacji = parsed.status_walidacji
    ? String(parsed.status_walidacji).toUpperCase().trim()
    : undefined;
  if (!statusWalidacji) {
    if (confidence >= 80 && parsed.samePlace) {
      statusWalidacji = 'ZAAKCEPTOWANO';
    } else if (confidence < 50) {
      statusWalidacji = 'ODRZUCONO';
    } else {
      statusWalidacji = parsed.samePlace ? 'ZAAKCEPTOWANO' : 'ODRZUCONO';
    }
  }

  // 8. Sanitize or Synthesize Heatmap Points
  const rawHeatmapPoints = Array.isArray(parsed.punkty_heatmapy) ? parsed.punkty_heatmapy : [];
  const heatmapPoints: Array<{
    id: string;
    x: number;
    y: number;
    kategoria: string;
    opis: string;
    waga: number;
    promien?: number;
  }> = [];

  const validCategories = ['drzewa', 'korzenie', 'trawniki', 'chodniki', 'inne', 'cel'];

  rawHeatmapPoints.forEach((pt: any, index: number) => {
    if (!pt || typeof pt !== 'object') return;
    const x = Number(pt.x);
    const y = Number(pt.y);
    if (isNaN(x) || isNaN(y)) return;

    let cat = String(pt.kategoria || 'inne').toLowerCase().trim();
    if (!validCategories.includes(cat)) {
      if (cat.includes('drzew') || cat.includes('tree') || cat.includes('roślin')) cat = 'drzewa';
      else if (cat.includes('korze') || cat.includes('root')) cat = 'korzenie';
      else if (cat.includes('trawnik') || cat.includes('grass') || cat.includes('ziel')) cat = 'trawniki';
      else if (cat.includes('chodnik') || cat.includes('płyt') || cat.includes('kostk') || cat.includes('path')) cat = 'chodniki';
      else if (cat.includes('cel') || cat.includes('target')) cat = 'cel';
      else cat = 'inne';
    }

    const waga = typeof pt.waga === 'number' && !isNaN(pt.waga) ? Math.max(0.4, Math.min(1.0, pt.waga)) : 0.85;

    heatmapPoints.push({
      id: pt.id || `heat-pt-${index + 1}`,
      x: Math.max(0.05, Math.min(0.95, x)),
      y: Math.max(0.05, Math.min(0.95, y)),
      kategoria: cat,
      opis: String(pt.opis || `Punkt odniesienia ${index + 1}`).trim(),
      waga,
      promien: pt.promien || 32,
    });
  });

  // If the model didn't return visual coordinates but returned textual checkpoints, synthesize spatial anchors based on category layout
  if (heatmapPoints.length === 0 && checkpointAnalysis) {
    let idCounter = 1;

    // Drzewa: upper & mid sector
    checkpointAnalysis.drzewa?.slice(0, 2).forEach((desc: string, i: number) => {
      heatmapPoints.push({
        id: `synth-tree-${idCounter++}`,
        x: i === 0 ? 0.28 : 0.76,
        y: i === 0 ? 0.34 : 0.38,
        kategoria: 'drzewa',
        opis: desc || 'Drzewo / korona',
        waga: 0.9,
      });
    });

    // Korzenie: base of trees (lower mid)
    checkpointAnalysis.korzenie?.slice(0, 2).forEach((desc: string, i: number) => {
      heatmapPoints.push({
        id: `synth-root-${idCounter++}`,
        x: i === 0 ? 0.32 : 0.72,
        y: i === 0 ? 0.78 : 0.82,
        kategoria: 'korzenie',
        opis: desc || 'Strefa korzeniowa',
        waga: 0.85,
      });
    });

    // Trawniki: lower sides
    checkpointAnalysis.trawniki?.slice(0, 2).forEach((desc: string, i: number) => {
      heatmapPoints.push({
        id: `synth-lawn-${idCounter++}`,
        x: i === 0 ? 0.16 : 0.84,
        y: i === 0 ? 0.68 : 0.65,
        kategoria: 'trawniki',
        opis: desc || 'Pas zieleni / trawnik',
        waga: 0.8,
      });
    });

    // Chodniki: lower center
    checkpointAnalysis.chodniki?.slice(0, 2).forEach((desc: string, i: number) => {
      heatmapPoints.push({
        id: `synth-path-${idCounter++}`,
        x: i === 0 ? 0.52 : 0.62,
        y: i === 0 ? 0.85 : 0.55,
        kategoria: 'chodniki',
        opis: desc || 'Nawierzchnia / krawędź',
        waga: 0.92,
      });
    });

    // Inne
    checkpointAnalysis.inne?.slice(0, 2).forEach((desc: string, i: number) => {
      heatmapPoints.push({
        id: `synth-other-${idCounter++}`,
        x: i === 0 ? 0.45 : 0.82,
        y: i === 0 ? 0.48 : 0.42,
        kategoria: 'inne',
        opis: desc || 'Punkt orientacyjny',
        waga: 0.88,
      });
    });
  }

  // Include target point if visible
  if (targetObj && targetObj.x !== undefined && targetObj.y !== undefined) {
    const hasTargetHeat = heatmapPoints.some((p) => p.kategoria === 'cel');
    if (!hasTargetHeat) {
      heatmapPoints.push({
        id: 'target-heat-pt',
        x: targetObj.x,
        y: targetObj.y,
        kategoria: 'cel',
        opis: 'Cel nawigacyjny 5M',
        waga: 1.0,
      });
    }
  }

  // 9. Sanitize Triage Status (MATCH / MOŻLIWE / ODRZUT)
  let triageStatus: 'MATCH' | 'MOŻLIWE' | 'ODRZUT' = 'ODRZUT';
  const rawTriage = String(parsed.triageStatus || '').toUpperCase().trim();
  if (rawTriage === 'MATCH' || rawTriage === 'ZAAKCEPTOWANO') triageStatus = 'MATCH';
  else if (rawTriage === 'MOŻLIWE' || rawTriage === 'MOZLIWE' || rawTriage === 'POSSIBLE') triageStatus = 'MOŻLIWE';
  else if (rawTriage === 'ODRZUT' || rawTriage === 'DYSTRAKTOR' || rawTriage === 'REJECT') triageStatus = 'ODRZUT';
  else if (confidence >= 72 && parsed.samePlace) triageStatus = 'MATCH';
  else if (confidence >= 45) triageStatus = 'MOŻLIWE';
  else triageStatus = 'ODRZUT';

  // 10. Sanitize Structural Invariants & Ignored Distractors
  const structuralInvariants = sanitizeList(parsed.structuralInvariants);
  const ignoredDistractors = sanitizeList(parsed.ignoredDistractors);

  // 11. Sanitize Synchronized Anchor Pairs (ref -> curr)
  const rawAnchorPairs = Array.isArray(parsed.anchorPairs) ? parsed.anchorPairs : [];
  const anchorPairs = rawAnchorPairs
    .map((pair: any, idx: number) => {
      if (!pair || typeof pair !== 'object') return null;
      const refX = Number(pair.refX);
      const refY = Number(pair.refY);
      const currX = Number(pair.currX);
      const currY = Number(pair.currY);
      if ([refX, refY, currX, currY].some((v) => !Number.isFinite(v))) return null;
      return {
        id: String(pair.id || `anchor-${idx + 1}`),
        label: String(pair.label || `Cecha stała #${idx + 1}`).trim(),
        category: String(pair.category || 'other').trim(),
        refX: Math.max(0.02, Math.min(0.98, refX)),
        refY: Math.max(0.02, Math.min(0.98, refY)),
        currX: Math.max(0.02, Math.min(0.98, currX)),
        currY: Math.max(0.02, Math.min(0.98, currY)),
        confidence:
          typeof pair.confidence === 'number' && Number.isFinite(pair.confidence)
            ? Math.max(0, Math.min(100, Math.round(pair.confidence)))
            : confidence,
      };
    })
    .filter((p: any): p is NonNullable<typeof p> => Boolean(p));

  // 12. Sanitize Pinpoint Transfer
  let pinpointTransfer: VisionVerificationResponse['pinpointTransfer'] | undefined = undefined;
  if (parsed.pinpointTransfer && typeof parsed.pinpointTransfer === 'object') {
    const pt = parsed.pinpointTransfer;
    const normPoint = (p: any) =>
      p &&
      typeof p.x === 'number' &&
      typeof p.y === 'number' &&
      Number.isFinite(p.x) &&
      Number.isFinite(p.y)
        ? {
            x: Math.max(0, Math.min(1, p.x)),
            y: Math.max(0, Math.min(1, p.y)),
          }
        : null;

    pinpointTransfer = {
      refTarget: normPoint(pt.refTarget),
      currTarget: normPoint(pt.currTarget) || targetObj,
      relativeAnchor: String(pt.relativeAnchor || parsed.hint || 'Pozycja względem głównych niezmienników').trim(),
      estimatedPrecisionCm:
        typeof pt.estimatedPrecisionCm === 'number' && Number.isFinite(pt.estimatedPrecisionCm)
          ? Math.max(5, Math.round(pt.estimatedPrecisionCm))
          : undefined,
      transferRationale: String(
        pt.transferRationale || parsed.viewpoint || 'Przeniesienie punktu na podstawie trwałych krawędzi i pęknięć.'
      ).trim(),
    };

    if (!targetObj && pinpointTransfer.currTarget) {
      targetObj = pinpointTransfer.currTarget;
    }
  }

  return {
    confidence,
    samePlace: Boolean(parsed.samePlace),
    verdict: String(parsed.verdict || (parsed.samePlace ? 'Miejsce potwierdzone' : 'Brak zgodności terenu')),
    hint: String(parsed.hint || 'Sprawdź odległość i kąt patrzenia'),
    architecture: String(parsed.architecture || 'Brak danych'),
    entrancePath: String(parsed.entrancePath || 'Brak danych'),
    vegetation: String(parsed.vegetation || 'Brak danych'),
    fixedObjects: String(parsed.fixedObjects || 'Brak danych'),
    viewpoint: String(parsed.viewpoint || 'Brak danych'),
    stableLandmarks: String(parsed.stableLandmarks || 'Brak danych'),
    conflicts: String(parsed.conflicts || 'Brak wykrytych konfliktów'),
    targetVisible: isTargetVisible,
    target: targetObj,
    analiza_checkpointow: checkpointAnalysis,
    bramka_walidacyjna: validationGate,
    status_walidacji: statusWalidacji,
    punkty_heatmapy: heatmapPoints.length > 0 ? heatmapPoints : undefined,
    triageStatus,
    structuralInvariants: structuralInvariants.length > 0 ? structuralInvariants : undefined,
    ignoredDistractors: ignoredDistractors.length > 0 ? ignoredDistractors : undefined,
    anchorPairs: anchorPairs.length > 0 ? anchorPairs : undefined,
    pinpointTransfer,
    orientationNote: typeof parsed.orientationNote === 'string' ? parsed.orientationNote.trim() : undefined,
    rawText: extractedText || undefined,
  };
}
