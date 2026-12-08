import React, { useState, useRef, useEffect } from 'react';
import {
  Camera,
  Image as ImageIcon,
  Crosshair,
  AlertTriangle,
  Scan,
  Sparkles,
  RefreshCw,
  Layers,
  ExternalLink,
  Search,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Compass,
  Trees,
  Footprints,
  Copy,
  Check,
  Code2,
  ShieldCheck,
  ShieldAlert,
  Flame,
  GraduationCap,
  CheckCircle2,
  XCircle,
  ListChecks,
  Trash2,
  MapPin,
} from 'lucide-react';
import {
  AiModelPreference,
  Coordinates,
  GroundTruthEvaluationResponse,
  TargetLocation,
  TriageStatus,
  VisionVerificationResponse,
} from '../types';
import {
  compressAndResizeImage,
  ensureMax1024Jpeg75,
  calculateDistanceMeters,
} from '../utils/geo';
import { prepareImageForLens, generateLensSearchUrl } from '../utils/lensIntegration';
import { appendMissionLog } from '../utils/missionLog';
import { VisionHeatmapOverlay } from './VisionHeatmapOverlay';
import { DualVectorOverlay } from './DualVectorOverlay';

interface LastFiveMetersVisionProps {
  referenceImage: string;
  target: TargetLocation;
  userPosition: Coordinates | null;
  aiModelPreference?: AiModelPreference;
}

interface BatchCandidate {
  id: string;
  name: string;
  image: string;
  status: 'pending' | 'analyzing' | 'done' | 'error';
  result?: VisionVerificationResponse;
  error?: string;
}

const SECTOR_CONFIGS: Record<string, { label: string; name: string; range: string }> = {
  N: { label: 'N', name: 'Północ', range: '315° – 045°' },
  E: { label: 'E', name: 'Wschód', range: '045° – 135°' },
  S: { label: 'S', name: 'Południe', range: '135° – 225°' },
  W: { label: 'W', name: 'Zachód', range: '225° – 315°' },
};

function getTriageBadgeConfig(status: TriageStatus | undefined, confidence: number) {
  const effective: TriageStatus =
    status || (confidence >= 72 ? 'MATCH' : confidence >= 45 ? 'MOŻLIWE' : 'ODRZUT');

  if (effective === 'MATCH') {
    return {
      label: 'MATCH',
      sublabel: 'Zgodny obiekt',
      className: 'bg-emerald-950/70 border-emerald-500 text-emerald-300',
      barClass: 'bg-emerald-500',
    };
  }
  if (effective === 'MOŻLIWE') {
    return {
      label: 'MOŻLIWE',
      sublabel: 'Wymaga weryfikacji',
      className: 'bg-amber-950/60 border-amber-500 text-amber-200',
      barClass: 'bg-amber-400',
    };
  }
  return {
    label: 'DYSTRAKTOR · ODRZUT',
    sublabel: 'Inna geometria',
    className: 'bg-red-950/70 border-red-500 text-red-200',
    barClass: 'bg-red-500',
  };
}

export const LastFiveMetersVision: React.FC<LastFiveMetersVisionProps> = ({
  referenceImage,
  target,
  userPosition,
  aiModelPreference = 'auto',
}) => {
  const [candidates, setCandidates] = useState<BatchCandidate[]>([]);
  const [activeCandidateId, setActiveCandidateId] = useState<string | null>(null);
  const [isCompressing, setIsCompressing] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showLensDetails, setShowLensDetails] = useState(false);
  const [viewMode, setViewMode] = useState<'tactical' | 'json'>('tactical');
  const [visualStageMode, setVisualStageMode] = useState<'dual' | 'heatmap'>('dual');
  const [copiedJson, setCopiedJson] = useState(false);
  const [selectedHeatmapPointId, setSelectedHeatmapPointId] = useState<string | null>(null);
  const [selectedAnchorId, setSelectedAnchorId] = useState<string | null>(null);

  // Training / Ground Truth state
  const [trainingMode, setTrainingMode] = useState(false);
  const [gtImage, setGtImage] = useState<string | null>(null);
  const [gtImageName, setGtImageName] = useState<string>('');
  const [manualGtPoint, setManualGtPoint] = useState<{ x: number; y: number } | null>(null);
  const [gtEvaluation, setGtEvaluation] = useState<GroundTruthEvaluationResponse | null>(null);
  const [isEvaluatingGt, setIsEvaluatingGt] = useState(false);

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const gtInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const activeCandidate =
    candidates.find((c) => c.id === activeCandidateId) || candidates[0] || null;
  const currentImage = activeCandidate?.image || null;
  const result = activeCandidate?.result || null;

  useEffect(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setCandidates([]);
    setActiveCandidateId(null);
    setErrorMessage(null);
    setSelectedHeatmapPointId(null);
    setSelectedAnchorId(null);
    setGtEvaluation(null);
    setManualGtPoint(null);

    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
    };
  }, [referenceImage, target.id, target.lat, target.lng]);

  const handleResetVerification = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setCandidates([]);
    setActiveCandidateId(null);
    setErrorMessage(null);
    setSelectedHeatmapPointId(null);
    setSelectedAnchorId(null);
    setGtEvaluation(null);
    setManualGtPoint(null);
  };

  const refLensPayload = referenceImage
    ? prepareImageForLens({
        image: referenceImage,
        hl: 'pl',
        country: 'pl',
        targetCoordinates: { lat: target.lat, lng: target.lng },
      })
    : null;

  const capturedLensPayload = currentImage
    ? prepareImageForLens({
        image: currentImage,
        hl: 'pl',
        country: 'pl',
        targetCoordinates: { lat: target.lat, lng: target.lng },
      })
    : null;

  const processFieldFiles = async (fileList: FileList | File[]) => {
    const imageFiles = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (imageFiles.length === 0) return;

    try {
      setIsCompressing(true);
      setErrorMessage(null);

      const added: BatchCandidate[] = [];
      for (let i = 0; i < imageFiles.length; i++) {
        const file = imageFiles[i];
        const compressedDataUrl = await compressAndResizeImage(file, 1024, 0.78);
        const cleanName = file.name.replace(/\.[^/.]+$/, '') || `Kandydat ${candidates.length + i + 1}`;
        added.push({
          id: `cand_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
          name: cleanName,
          image: compressedDataUrl,
          status: 'pending',
        });
      }

      setCandidates((prev) => [...added, ...prev].slice(0, 12));
      setActiveCandidateId(added[0].id);
      setGtEvaluation(null);
      setManualGtPoint(null);
    } catch (err: any) {
      console.error('File compression error:', err);
      setErrorMessage(`Błąd wczytywania zdjęć: ${err.message || 'Niepoprawny format'}`);
    } finally {
      setIsCompressing(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      await processFieldFiles(e.target.files);
      e.target.value = '';
    }
  };

  const handleDropFieldPhoto = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await processFieldFiles(e.dataTransfer.files);
    }
  };

  const handlePasteFieldPhoto = async (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith('image/')) {
        const file = items[i].getAsFile();
        if (file) files.push(file);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      await processFieldFiles(files);
    }
  };

  const runVisionForCandidate = async (
    candidate: BatchCandidate,
    optRefImage: string,
    signal: AbortSignal
  ): Promise<VisionVerificationResponse> => {
    if (aiModelPreference === 'offline') {
      throw new Error(
        'Tryb lokalny / Offline aktywny. Przełącz silnik AI w Module 3, aby uruchomić analizę wizyjną w chmurze.'
      );
    }

    const optCurrImage = await ensureMax1024Jpeg75(candidate.image, 1024, 0.78);
    const payload = {
      reference_image: optRefImage,
      current_image: optCurrImage,
      target: {
        name: target.name,
        lat: target.lat,
        lng: target.lng,
      },
      last_position: userPosition
        ? {
            lat: userPosition.lat,
            lng: userPosition.lng,
            accuracy: userPosition.accuracy,
          }
        : undefined,
      preferred_model: aiModelPreference !== 'auto' ? aiModelPreference : undefined,
    };

    const response = await fetch('/api/vision', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify(payload),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.error || `Błąd serwera (${response.status})`);
    }
    if (data.error || data.confidence === undefined) {
      throw new Error(data.error || 'Nie udało się uzyskać werdyktu analizy');
    }
    return data as VisionVerificationResponse;
  };

  const handleAnalyzeActive = async () => {
    if (!referenceImage) {
      setErrorMessage('Brak zdjęcia referencyjnego w Sekcji 1.');
      return;
    }
    if (!activeCandidate) {
      setErrorMessage('Wgraj przynajmniej jedno zdjęcie kandydata z terenu.');
      return;
    }

    try {
      setIsAnalyzing(true);
      setErrorMessage(null);
      setGtEvaluation(null);

      setCandidates((prev) =>
        prev.map((c) => (c.id === activeCandidate.id ? { ...c, status: 'analyzing', error: undefined } : c))
      );

      if (abortControllerRef.current) abortControllerRef.current.abort();
      abortControllerRef.current = new AbortController();

      const optRefImage = await ensureMax1024Jpeg75(referenceImage, 1024, 0.78);
      const data = await runVisionForCandidate(
        activeCandidate,
        optRefImage,
        abortControllerRef.current.signal
      );

      setCandidates((prev) =>
        prev.map((c) => (c.id === activeCandidate.id ? { ...c, status: 'done', result: data } : c))
      );

      logVisionOutcome(activeCandidate.name, data);
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      const msg = err?.message || 'Błąd połączenia z serwerem analizy wizyjnej';
      setCandidates((prev) =>
        prev.map((c) => (c.id === activeCandidate.id ? { ...c, status: 'error', error: msg } : c))
      );
      setErrorMessage(msg);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleAnalyzeBatchTriage = async () => {
    if (!referenceImage) {
      setErrorMessage('Brak zdjęcia referencyjnego w Sekcji 1.');
      return;
    }
    if (candidates.length === 0) {
      setErrorMessage('Wgraj paczkę zdjęć terenowych do triage.');
      return;
    }

    try {
      setIsBatchRunning(true);
      setErrorMessage(null);
      setGtEvaluation(null);

      if (abortControllerRef.current) abortControllerRef.current.abort();
      abortControllerRef.current = new AbortController();

      const optRefImage = await ensureMax1024Jpeg75(referenceImage, 1024, 0.78);
      let bestMatchId: string | null = null;
      let bestConfidence = -1;

      for (const cand of candidates) {
        if (abortControllerRef.current.signal.aborted) break;

        setCandidates((prev) =>
          prev.map((c) => (c.id === cand.id ? { ...c, status: 'analyzing', error: undefined } : c))
        );

        try {
          const data = await runVisionForCandidate(
            cand,
            optRefImage,
            abortControllerRef.current.signal
          );
          setCandidates((prev) =>
            prev.map((c) => (c.id === cand.id ? { ...c, status: 'done', result: data } : c))
          );

          if (data.confidence > bestConfidence) {
            bestConfidence = data.confidence;
            bestMatchId = cand.id;
          }
          logVisionOutcome(cand.name, data);
        } catch (err: any) {
          if (err?.name === 'AbortError') break;
          setCandidates((prev) =>
            prev.map((c) =>
              c.id === cand.id
                ? { ...c, status: 'error', error: err?.message || 'Błąd analizy' }
                : c
            )
          );
        }
      }

      if (bestMatchId) {
        setActiveCandidateId(bestMatchId);
      }
    } finally {
      setIsBatchRunning(false);
    }
  };

  const logVisionOutcome = (candidateName: string, data: VisionVerificationResponse) => {
    const dist = userPosition
      ? calculateDistanceMeters(userPosition.lat, userPosition.lng, target.lat, target.lng)
      : null;

    const detectedDir = data.bramka_walidacyjna?.wykryty_kierunek || 'N/D';
    const triage = data.triageStatus || (data.samePlace ? 'MATCH' : 'ODRZUT');

    appendMissionLog({
      type: 'landmark_match',
      title: `Triage 5M [${triage}]: ${candidateName} (${data.confidence}%)`,
      details: `${data.verdict || ''} ${
        data.pinpointTransfer?.relativeAnchor ? `Kotwica: ${data.pinpointTransfer.relativeAnchor}` : ''
      }`.trim(),
      confidence: data.confidence,
      samePlace: data.samePlace,
      targetName: target.name,
      targetDistanceMeters: dist,
      coordinates: userPosition
        ? {
            lat: userPosition.lat,
            lng: userPosition.lng,
            accuracy: userPosition.accuracy || undefined,
          }
        : undefined,
      metadata: {
        direction: detectedDir,
        triageStatus: triage,
        invariants: data.structuralInvariants?.length || 0,
      },
    });
  };

  const handleGroundTruthFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressAndResizeImage(file, 1024, 0.8);
      setGtImage(compressed);
      setGtImageName(file.name);
      setGtEvaluation(null);
    } catch (err: any) {
      setErrorMessage(`Nie udało się wczytać wzorca Ground Truth: ${err?.message}`);
    } finally {
      e.target.value = '';
    }
  };

  const handleEvaluateGroundTruth = async () => {
    if (!activeCandidate || !result) {
      setErrorMessage('Najpierw przeanalizuj zdjęcie kandydata, aby ocenić trafność Ground Truth.');
      return;
    }
    if (!gtImage && !manualGtPoint) {
      setErrorMessage('Wgraj zdjęcie Ground Truth (z adnotacją celu) lub kliknij na kadrze kandydata, aby wskazać punkt GT.');
      return;
    }

    try {
      setIsEvaluatingGt(true);
      setErrorMessage(null);

      const optCand = await ensureMax1024Jpeg75(activeCandidate.image, 1024, 0.78);
      const optGt = gtImage ? await ensureMax1024Jpeg75(gtImage, 1024, 0.78) : undefined;
      const predPt = result.pinpointTransfer?.currTarget || result.target || null;

      const res = await fetch('/api/evaluate-ground-truth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          candidate_image: optCand,
          ground_truth_image: optGt,
          manual_gt_point: manualGtPoint,
          predicted_point: predPt,
          predicted_match: result.triageStatus === 'MATCH' || result.samePlace,
          relative_anchor: result.pinpointTransfer?.relativeAnchor,
          structural_invariants: result.structuralInvariants,
          preferred_model:
            aiModelPreference !== 'auto' && aiModelPreference !== 'offline'
              ? aiModelPreference
              : undefined,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Błąd oceny Ground Truth (${res.status})`);
      }

      setGtEvaluation(data);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Nie udało się wykonać oceny Ground Truth');
    } finally {
      setIsEvaluatingGt(false);
    }
  };

  const getCleanJsonPayload = () => {
    if (!result) return null;
    return {
      triageStatus: result.triageStatus,
      confidence: result.confidence,
      samePlace: result.samePlace,
      structuralInvariants: result.structuralInvariants || [],
      ignoredDistractors: result.ignoredDistractors || [],
      pinpointTransfer: result.pinpointTransfer || null,
      anchorPairs: result.anchorPairs || [],
      analiza_checkpointow: result.analiza_checkpointow,
      bramka_walidacyjna: result.bramka_walidacyjna,
      status_walidacji: result.status_walidacji,
      punkty_heatmapy: result.punkty_heatmapy || [],
    };
  };

  const handleCopyJson = async () => {
    const jsonPayload = getCleanJsonPayload();
    if (!jsonPayload) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(jsonPayload, null, 2));
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 2500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const triageBadge = result ? getTriageBadgeConfig(result.triageStatus, result.confidence) : null;
  const detectedDir = (result?.bramka_walidacyjna?.wykryty_kierunek || 'N').toUpperCase();
  const effectivePredictedPoint = result?.pinpointTransfer?.currTarget || result?.target || null;
  const effectiveGtPoint = gtEvaluation?.groundTruthPoint || manualGtPoint || null;

  const checkpointCategories: Array<{
    key: 'drzewa' | 'korzenie' | 'trawniki' | 'chodniki' | 'inne';
    title: string;
    colorClass: string;
    borderActive: string;
    icon: React.ReactNode;
  }> = [
    {
      key: 'drzewa',
      title: '1. Drzewa i pnie',
      colorClass: 'text-emerald-400',
      borderActive: 'bg-emerald-950/60 border-emerald-500',
      icon: <Trees className="w-3.5 h-3.5" />,
    },
    {
      key: 'korzenie',
      title: '2. Podłoże i detale',
      colorClass: 'text-amber-400',
      borderActive: 'bg-amber-950/60 border-amber-500',
      icon: <Footprints className="w-3.5 h-3.5" />,
    },
    {
      key: 'trawniki',
      title: '3. Skarpy i zieleń',
      colorClass: 'text-lime-400',
      borderActive: 'bg-lime-950/60 border-lime-500',
      icon: <Sparkles className="w-3.5 h-3.5" />,
    },
    {
      key: 'chodniki',
      title: '4. Mur, tynk i dachy',
      colorClass: 'text-cyan-400',
      borderActive: 'bg-cyan-950/60 border-cyan-500',
      icon: <Layers className="w-3.5 h-3.5" />,
    },
    {
      key: 'inne',
      title: '5. Pęknięcia i obiekty stałe',
      colorClass: 'text-purple-400',
      borderActive: 'bg-purple-950/60 border-purple-500',
      icon: <Crosshair className="w-3.5 h-3.5" />,
    },
  ];

  return (
    <section
      id="last-5m-section"
      onPaste={handlePasteFieldPhoto}
      className="bg-[#11161D] border border-slate-800 rounded-xl p-4 sm:p-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-4 border-b border-slate-800">
        <div className="flex items-center gap-2.5">
          <Scan className="w-4 h-4 text-emerald-400 shrink-0" />
          <h2 className="font-display text-base sm:text-lg font-semibold text-slate-100 tracking-wide">
            4. Weryfikacja wizyjna, Multi-Triage i Pinpoint Transfer
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setTrainingMode(!trainingMode)}
            className={`min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              trainingMode
                ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                : 'bg-[#161D26] border-slate-700 text-slate-300 hover:border-amber-500/50'
            }`}
          >
            <GraduationCap className="w-3.5 h-3.5" />
            <span>Tryb Ćwiczeniowy / Ground Truth</span>
          </button>

          {candidates.length > 0 && (
            <button
              type="button"
              onClick={handleResetVerification}
              className="min-h-[36px] px-2.5 py-1.5 bg-red-950/40 hover:bg-red-950/70 text-red-200 rounded-lg border border-red-500/40 text-xs font-medium flex items-center gap-1 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Wyczyść</span>
            </button>
          )}
        </div>
      </div>

      {/* Compact Target Metadata Summary Bar (includes GPS radius & clickable map link) */}
      <div className="mb-4 px-3 py-2.5 bg-[#0D1117] border border-slate-800 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2 text-slate-300 font-mono tabular-nums">
          <MapPin className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="font-sans font-semibold text-slate-100">{target.name}</span>
          <span className="text-slate-600">·</span>
          <span>
            {target.lat.toFixed(6)}, {target.lng.toFixed(6)}
          </span>
          {target.accuracyMeters !== undefined && (
            <>
              <span className="text-slate-600">·</span>
              <span className="text-amber-300 font-semibold">
                Promień błędu GPS: ±{target.accuracyMeters.toFixed(2)} m
              </span>
            </>
          )}
          {target.stampLanguage && (
            <>
              <span className="text-slate-600">·</span>
              <span className="text-cyan-300">OCR: {target.stampLanguage}</span>
            </>
          )}
        </div>
        <a
          href={`https://www.google.com/maps/search/?api=1&query=${target.lat},${target.lng}`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-emerald-300 hover:text-emerald-200 flex items-center gap-1 font-medium whitespace-nowrap"
        >
          <span>Otwórz w Google Maps</span>
          <ExternalLink className="w-3 h-3" />
        </a>
      </div>

      {/* Hidden Inputs (supports single camera capture AND multi-photo batch upload) */}
      <input
        type="file"
        ref={cameraInputRef}
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        className="hidden"
        onChange={handleFileChange}
      />
      <input
        type="file"
        ref={galleryInputRef}
        accept="image/jpeg,image/png,image/webp"
        multiple
        className="hidden"
        onChange={handleFileChange}
      />
      <input
        type="file"
        ref={gtInputRef}
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={handleGroundTruthFile}
      />

      {/* Upload & Multi-Photo Triage Strip */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={handleDropFieldPhoto}
        className={`mb-4 p-3.5 rounded-lg bg-[#0D1117] border transition-colors ${
          isDragOver ? 'border-emerald-400 bg-emerald-950/15' : 'border-slate-800'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <div className="text-xs sm:text-sm font-semibold text-slate-200 flex items-center gap-2">
              <ListChecks className="w-4 h-4 text-emerald-400" />
              <span>Kandydaci terenowi / paczka Multi-Triage ({candidates.length})</span>
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Wgraj 1 zdjęcie lub całą paczkę (właściwe + dystraktory). AI zmapuje najpierw niezmienniki strukturalne (pęknięcia, tynk, dach), odrzuci dystraktory i przeniesie punkt docelowy.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              id="btn-take-photo"
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              disabled={isCompressing || isBatchRunning}
              className="min-h-[40px] px-3 py-1.5 bg-[#161D26] hover:bg-slate-800 text-emerald-300 font-semibold text-xs rounded-lg border border-emerald-500/40 flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Zrób zdjęcie</span>
            </button>
            <button
              id="btn-choose-gallery"
              type="button"
              onClick={() => galleryInputRef.current?.click()}
              disabled={isCompressing || isBatchRunning}
              className="min-h-[40px] px-3 py-1.5 bg-[#161D26] hover:bg-slate-800 text-slate-200 font-semibold text-xs rounded-lg border border-slate-700 flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <ImageIcon className="w-3.5 h-3.5 text-cyan-400" />
              <span>{isCompressing ? 'Wczytywanie...' : 'Wgraj paczkę zdjęć (Multi)'}</span>
            </button>
          </div>
        </div>

        {/* Batch Candidate Cards */}
        {candidates.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {candidates.map((cand) => {
              const isSelected = activeCandidate?.id === cand.id;
              const badge = cand.result
                ? getTriageBadgeConfig(cand.result.triageStatus, cand.result.confidence)
                : null;
              return (
                <div
                  key={cand.id}
                  onClick={() => {
                    setActiveCandidateId(cand.id);
                    setSelectedAnchorId(null);
                    setSelectedHeatmapPointId(null);
                    setGtEvaluation(null);
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') setActiveCandidateId(cand.id);
                  }}
                  className={`p-2 rounded-lg border text-left cursor-pointer transition-colors flex flex-col gap-2 ${
                    isSelected
                      ? 'bg-[#141D28] border-emerald-500'
                      : 'bg-[#090C10] border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="relative aspect-video rounded overflow-hidden bg-black">
                    <img
                      src={cand.image}
                      alt={cand.name}
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setCandidates((prev) => prev.filter((item) => item.id !== cand.id));
                        if (activeCandidateId === cand.id) setActiveCandidateId(null);
                      }}
                      className="absolute top-1.5 right-1.5 p-1 rounded bg-[#090C10]/85 text-slate-400 hover:text-red-400 border border-slate-700"
                      title="Usuń kandydata"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                    {cand.status === 'analyzing' && (
                      <div className="absolute inset-0 bg-[#090C10]/80 flex items-center justify-center text-xs text-cyan-300 gap-1.5">
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>Analiza...</span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-200 truncate">{cand.name}</span>
                    {badge ? (
                      <span className="font-mono tabular-nums text-xs font-bold text-slate-100 shrink-0">
                        {cand.result!.confidence}%
                      </span>
                    ) : (
                      <span className="text-[11px] text-slate-500 shrink-0">
                        {cand.status === 'error' ? 'Błąd' : 'Oczekuje'}
                      </span>
                    )}
                  </div>

                  {badge && cand.result && (
                    <div className="space-y-1.5">
                      <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className={`h-full transition-all ${badge.barClass}`}
                          style={{ width: `${cand.result.confidence}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between gap-1 text-[10px] font-semibold">
                        <span className={`px-1.5 py-0.5 rounded border ${badge.className}`}>
                          {badge.label}
                        </span>
                        <span className="text-slate-400 truncate">{badge.sublabel}</span>
                      </div>
                      {cand.result.structuralInvariants?.[0] && (
                        <p className="text-[11px] text-slate-400 line-clamp-2 leading-snug">
                          {cand.result.structuralInvariants[0]}
                        </p>
                      )}
                    </div>
                  )}

                  {cand.status === 'error' && cand.error && (
                    <p className="text-[11px] text-red-300 line-clamp-2">{cand.error}</p>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="py-8 border border-dashed border-slate-800 rounded-lg flex flex-col items-center justify-center text-center px-4">
            <Camera className="w-8 h-8 text-slate-600 mb-2" />
            <span className="text-xs text-slate-300 font-medium">
              Upuść paczkę zdjęć tutaj, wklej ze schowka (Ctrl+V) lub kliknij „Wgraj paczkę zdjęć (Multi)”
            </span>
            <span className="text-[11px] text-slate-500 mt-1">
              Obsługuje zdjęcia z auta, ujęcia dzienne vs nocne oraz odrzucanie dystraktorów
            </span>
          </div>
        )}
      </div>

      {/* Primary Action Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mb-4">
        <button
          id="btn-verify-5m"
          type="button"
          onClick={handleAnalyzeActive}
          disabled={isAnalyzing || isBatchRunning || isCompressing || !activeCandidate}
          className="min-h-[48px] py-3 px-4 rounded-lg font-display font-bold text-sm sm:text-base tracking-wide flex items-center justify-center gap-2 transition-colors bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950"
        >
          {isAnalyzing ? (
            <>
              <RefreshCw className="w-4 h-4 animate-spin" />
              <span>Analizowanie niezmienników i punktu...</span>
            </>
          ) : (
            <>
              <Crosshair className="w-4 h-4" />
              <span>Analizuj wybrane zdjęcie (Pinpoint AI)</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={handleAnalyzeBatchTriage}
          disabled={isAnalyzing || isBatchRunning || isCompressing || candidates.length === 0}
          className="min-h-[48px] py-3 px-4 rounded-lg font-display font-semibold text-sm tracking-wide flex items-center justify-center gap-2 transition-colors bg-[#161D26] hover:bg-slate-800 disabled:opacity-40 border border-cyan-500/40 text-cyan-300"
        >
          {isBatchRunning ? (
            <>
              <RefreshCw className="w-4 h-4 animate-spin" />
              <span>Trwa Multi-Triage paczki...</span>
            </>
          ) : (
            <>
              <ListChecks className="w-4 h-4" />
              <span>Analizuj całą paczkę ({candidates.length}) · Triage</span>
            </>
          )}
        </button>
      </div>

      {errorMessage && (
        <div className="mb-4 p-3 bg-red-950/50 border border-red-500/50 rounded-lg text-xs text-red-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* TRAINING / GROUND TRUTH PANEL */}
      {trainingMode && (
        <div className="mb-4 bg-[#0D1117] border border-amber-500/40 rounded-lg p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-800">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-amber-200">
              <GraduationCap className="w-4 h-4 text-amber-400" />
              <span>Tryb Ćwiczeniowy / Ground Truth — Weryfikacja PASS / FAIL</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => gtInputRef.current?.click()}
                className="px-3 py-1.5 bg-[#161D26] hover:bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-200 font-medium"
              >
                {gtImage ? `Zmień GT (${gtImageName || 'wzorzec'})` : 'Wgraj zdjęcie Ground Truth'}
              </button>
              <button
                type="button"
                onClick={handleEvaluateGroundTruth}
                disabled={isEvaluatingGt || !result || (!gtImage && !manualGtPoint)}
                className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-semibold rounded-lg text-xs flex items-center gap-1.5"
              >
                {isEvaluatingGt ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                <span>{isEvaluatingGt ? 'Ocenianie...' : 'Oceń trafność (PASS/FAIL)'}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
            <div className="md:col-span-4 bg-[#090C10] border border-slate-800 rounded-lg p-2.5">
              <div className="text-[11px] font-medium text-slate-400 mb-1.5">
                Wzorzec Ground Truth (odpowiedź)
              </div>
              {gtImage ? (
                <div className="relative aspect-[4/3] rounded overflow-hidden bg-black">
                  <img
                    src={gtImage}
                    alt="Ground Truth"
                    className="w-full h-full object-contain"
                    referrerPolicy="no-referrer"
                  />
                </div>
              ) : (
                <div className="aspect-[4/3] flex flex-col items-center justify-center text-center text-[11px] text-slate-500 p-3 border border-dashed border-slate-800 rounded">
                  <span>
                    Wgraj zdjęcie z żółtą etykietą / markerem GT albo kliknij bezpośrednio na zdjęcie kandydata poniżej, aby ustawić punkt GT ręcznie.
                  </span>
                  {manualGtPoint && (
                    <span className="mt-2 font-mono text-amber-300">
                      Ręczny GT: x={(manualGtPoint.x * 100).toFixed(1)}%, y={(manualGtPoint.y * 100).toFixed(1)}%
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="md:col-span-8">
              {gtEvaluation ? (
                <div className="bg-[#090C10] border border-slate-800 rounded-lg p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {gtEvaluation.verdict === 'PASS' ? (
                        <span className="px-3 py-1 rounded-md bg-emerald-500/20 border border-emerald-500 text-emerald-300 font-mono font-bold text-sm flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4" />
                          PASS
                        </span>
                      ) : (
                        <span className="px-3 py-1 rounded-md bg-red-500/20 border border-red-500 text-red-300 font-mono font-bold text-sm flex items-center gap-1.5">
                          <XCircle className="w-4 h-4" />
                          FAIL
                        </span>
                      )}
                      <span className="text-sm font-semibold text-slate-100">Raport z ćwiczenia</span>
                    </div>

                    <div className="text-xs font-mono tabular-nums text-slate-300">
                      Odchylenie: <span className="text-amber-300 font-bold">{gtEvaluation.deviationPercent}%</span> (~
                      {gtEvaluation.estimatedDeviationCm} cm)
                    </div>
                  </div>

                  <p className="text-xs text-slate-200 leading-relaxed">{gtEvaluation.summary}</p>

                  {gtEvaluation.decisiveFeatures.length > 0 && (
                    <div>
                      <div className="text-[11px] font-semibold text-emerald-400 mb-1">
                        Cechy, które zdecydowały o dopasowaniu:
                      </div>
                      <ul className="text-xs text-slate-300 space-y-1 list-disc list-inside">
                        {gtEvaluation.decisiveFeatures.map((feat, idx) => (
                          <li key={idx}>{feat}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {gtEvaluation.failureReasons.length > 0 && (
                    <div>
                      <div className="text-[11px] font-semibold text-red-400 mb-1">
                        Wykryte odchylenia / uwagi:
                      </div>
                      <ul className="text-xs text-red-200 space-y-1 list-disc list-inside">
                        {gtEvaluation.failureReasons.map((reason, idx) => (
                          <li key={idx}>{reason}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ) : (
                <div className="bg-[#090C10] border border-slate-800 rounded-lg p-3.5 text-xs text-slate-400 leading-relaxed">
                  Po analizie zdjęcia kandydata kliknij <strong className="text-amber-300">„Oceń trafność (PASS/FAIL)”</strong>. System porówna wyliczony celownik AI (<span className="text-emerald-300 font-mono">CEL AI</span>) z pozycją markera ze zdjęcia Ground Truth (<span className="text-amber-300 font-mono">GT</span>), nawet jeśli ujęcia są pod innym kątem lub obrócone o 90°.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* DUAL VECTOR OVERLAY & INTERACTIVE GHOST / HEATMAP VIEWPORT */}
      {referenceImage && currentImage && (
        <div className="mb-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-300">
              Inspektor porównawczy i transfer wektorowy
            </span>
            <div className="inline-flex items-center gap-1 bg-[#0D1117] p-1 rounded-lg border border-slate-800 text-xs">
              <button
                type="button"
                onClick={() => setVisualStageMode('dual')}
                className={`px-2.5 py-1 rounded font-medium transition-colors ${
                  visualStageMode === 'dual'
                    ? 'bg-emerald-600 text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                Wektory / Ghost Overlay
              </button>
              <button
                type="button"
                onClick={() => setVisualStageMode('heatmap')}
                className={`px-2.5 py-1 rounded font-medium transition-colors ${
                  visualStageMode === 'heatmap'
                    ? 'bg-emerald-600 text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                Heatmapa kandydata
              </button>
            </div>
          </div>

          {visualStageMode === 'dual' ? (
            <DualVectorOverlay
              referenceImage={referenceImage}
              candidateImage={currentImage}
              anchorPairs={result?.anchorPairs}
              refTarget={result?.pinpointTransfer?.refTarget || null}
              currTarget={effectivePredictedPoint}
              groundTruthPoint={effectiveGtPoint}
              activeAnchorId={selectedAnchorId}
              onSelectAnchor={setSelectedAnchorId}
              allowManualGtClick={trainingMode}
              onManualGtClick={(pt) => {
                setManualGtPoint(pt);
                setGtEvaluation(null);
              }}
            />
          ) : (
            <div className="bg-[#0D1117] p-3.5 rounded-lg border border-slate-800">
              <div className="relative aspect-video max-h-[460px] mx-auto rounded-md overflow-hidden bg-[#090C10] border border-slate-800">
                <VisionHeatmapOverlay
                  imageSrc={currentImage}
                  points={result?.punkty_heatmapy || []}
                  targetPoint={result?.targetVisible && effectivePredictedPoint ? effectivePredictedPoint : null}
                  activePointId={selectedHeatmapPointId}
                  onSelectPoint={(pt) => setSelectedHeatmapPointId(pt?.id || null)}
                  className="w-full h-full"
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Google Lens Panel */}
      <div className="bg-[#0D1117] border border-slate-800 rounded-lg p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
            <Search className="w-4 h-4 text-emerald-400" />
            <span>Google Lens — wyszukiwanie obrazem</span>
          </div>
          <button
            type="button"
            onClick={() => setShowLensDetails(!showLensDetails)}
            className="text-xs text-slate-400 hover:text-emerald-300 flex items-center gap-1"
          >
            <span>{showLensDetails ? 'Ukryj payload' : 'Szczegóły API'}</span>
            {showLensDetails ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2.5">
          {referenceImage && (
            <a
              href={refLensPayload?.lensUrl || generateLensSearchUrl(referenceImage)}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[42px] px-3 py-2 bg-[#161D26] hover:bg-slate-800 border border-slate-700 rounded-lg text-xs text-emerald-300 flex items-center justify-between font-medium transition-colors"
            >
              <span className="flex items-center gap-1.5">
                <Search className="w-3.5 h-3.5 text-emerald-400" />
                <span>Szukaj wzorca w Google Lens</span>
              </span>
              <ExternalLink className="w-3.5 h-3.5 opacity-60" />
            </a>
          )}

          {currentImage ? (
            <a
              href={capturedLensPayload?.lensUrl || 'https://lens.google.com/'}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[42px] px-3 py-2 bg-[#161D26] hover:bg-slate-800 border border-slate-700 rounded-lg text-xs text-cyan-300 flex items-center justify-between font-medium transition-colors"
            >
              <span className="flex items-center gap-1.5">
                <Camera className="w-3.5 h-3.5 text-cyan-400" />
                <span>Szukaj kandydata w Lens</span>
              </span>
              <ExternalLink className="w-3.5 h-3.5 opacity-60" />
            </a>
          ) : (
            <div className="min-h-[42px] px-3 py-2 bg-[#090C10] border border-slate-800 rounded-lg text-xs text-slate-500 flex items-center justify-between">
              <span>Dodaj kandydata, aby sprawdzić w Lens</span>
              <Camera className="w-3.5 h-3.5 text-slate-600" />
            </div>
          )}
        </div>

        {showLensDetails && (
          <div className="mt-3 pt-3 border-t border-slate-800 text-xs text-slate-400">
            <pre className="bg-[#090C10] p-3 rounded-lg border border-slate-800 font-mono text-[11px] text-slate-300 overflow-x-auto">
              {JSON.stringify(
                {
                  serpApi_lens_query: refLensPayload?.serpApiParams || { engine: 'google_lens', hl: 'pl' },
                  target: { lat: target.lat, lng: target.lng, name: target.name },
                  captured_payload_ready: Boolean(currentImage),
                },
                null,
                2
              )}
            </pre>
          </div>
        )}
      </div>

      {/* RESULT REPORT */}
      {result && triageBadge && (
        <div id="vision-result-report" className="mt-5 pt-5 border-t border-slate-800 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-emerald-400" />
              <h3 className="font-display text-sm sm:text-base font-semibold text-slate-100">
                Karta dopasowania, niezmienniki i Pinpoint Transfer
              </h3>
            </div>

            <div className="inline-flex items-center gap-1 bg-[#0D1117] p-1 rounded-lg border border-slate-800 text-xs">
              <button
                type="button"
                onClick={() => setViewMode('tactical')}
                className={`px-3 py-1 rounded font-medium transition-colors ${
                  viewMode === 'tactical'
                    ? 'bg-emerald-600 text-slate-950'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                Widok raportu
              </button>
              <button
                type="button"
                onClick={() => setViewMode('json')}
                className={`px-3 py-1 rounded font-medium flex items-center gap-1 transition-colors ${
                  viewMode === 'json'
                    ? 'bg-emerald-600 text-slate-950'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <Code2 className="w-3.5 h-3.5" />
                <span>JSON</span>
              </button>
            </div>
          </div>

          {viewMode === 'tactical' ? (
            <>
              {/* Score, Dynamic Confidence Meter & Triage Badge */}
              <div className="bg-[#0D1117] p-4 rounded-lg border border-slate-800 space-y-3">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  <div className="flex-1 w-full">
                    <div className="text-xs text-slate-400">Pewność dopasowania strukturalnego</div>
                    <div className="text-4xl sm:text-5xl font-mono tabular-nums font-bold text-emerald-400 mt-0.5 flex flex-wrap items-baseline gap-3">
                      <span>{result.confidence}%</span>
                      <span className="text-xs font-sans font-normal text-slate-400">
                        Bramka kierunkowa:{' '}
                        {result.bramka_walidacyjna?.pewnosc_dopasowania_procent ?? result.confidence}%
                      </span>
                    </div>

                    {/* Dynamic Tactical Progress Bar */}
                    <div className="w-full max-w-md h-2 bg-slate-800 rounded-full overflow-hidden mt-2.5">
                      <div
                        className={`h-full transition-all duration-300 ${triageBadge.barClass}`}
                        style={{ width: `${result.confidence}%` }}
                      />
                    </div>
                  </div>

                  <div className={`py-2.5 px-4 border rounded-lg font-semibold text-sm flex items-center gap-2 shrink-0 ${triageBadge.className}`}>
                    {result.triageStatus === 'MATCH' ? (
                      <ShieldCheck className="w-5 h-5 shrink-0" />
                    ) : result.triageStatus === 'MOŻLIWE' ? (
                      <AlertTriangle className="w-5 h-5 shrink-0" />
                    ) : (
                      <ShieldAlert className="w-5 h-5 shrink-0" />
                    )}
                    <span>{triageBadge.label}</span>
                  </div>
                </div>

                {result.verdict && (
                  <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">{result.verdict}</p>
                )}
                {result.orientationNote && (
                  <p className="text-xs text-cyan-300 font-mono">
                    Normalizacja orientacji: {result.orientationNote}
                  </p>
                )}
              </div>

              {/* Pinpoint Transfer & Structural Invariants */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-6 bg-[#0D1117] border border-slate-800 rounded-lg p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800">
                    <span className="text-xs sm:text-sm font-semibold text-emerald-300 flex items-center gap-1.5">
                      <Crosshair className="w-4 h-4" />
                      <span>Relative Anchor Mapping (Pinpoint Transfer)</span>
                    </span>
                    {result.pinpointTransfer?.estimatedPrecisionCm && (
                      <span className="text-xs font-mono tabular-nums text-cyan-300">
                        ~{result.pinpointTransfer.estimatedPrecisionCm} cm
                      </span>
                    )}
                  </div>
                  <p className="text-xs sm:text-sm font-medium text-slate-100 leading-relaxed">
                    {result.pinpointTransfer?.relativeAnchor || result.hint}
                  </p>
                  {result.pinpointTransfer?.transferRationale && (
                    <p className="text-xs text-slate-400 leading-relaxed">
                      {result.pinpointTransfer.transferRationale}
                    </p>
                  )}
                  {effectivePredictedPoint && (
                    <div className="text-[11px] font-mono tabular-nums text-emerald-400 pt-1">
                      Pozycja celownika na kadrze kandydata: X {(effectivePredictedPoint.x * 100).toFixed(1)}% · Y{' '}
                      {(effectivePredictedPoint.y * 100).toFixed(1)}%
                    </div>
                  )}
                </div>

                <div className="lg:col-span-6 bg-[#0D1117] border border-slate-800 rounded-lg p-4 space-y-3">
                  <div>
                    <div className="text-xs font-semibold text-cyan-300 mb-1.5">
                      Niezmienniki strukturalne (Structural Invariants First)
                    </div>
                    {result.structuralInvariants && result.structuralInvariants.length > 0 ? (
                      <ul className="text-xs text-slate-200 space-y-1 list-disc list-inside">
                        {result.structuralInvariants.map((inv, idx) => (
                          <li key={idx}>{inv}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-slate-400">{result.stableLandmarks}</p>
                    )}
                  </div>

                  {result.ignoredDistractors && result.ignoredDistractors.length > 0 && (
                    <div className="pt-2.5 border-t border-slate-800">
                      <div className="text-[11px] font-semibold text-slate-400 mb-1">
                        Zignorowane zakłócenia (oświetlenie / cienie / pora dnia):
                      </div>
                      <ul className="text-xs text-slate-400 space-y-0.5 list-disc list-inside">
                        {result.ignoredDistractors.map((dist, idx) => (
                          <li key={idx}>{dist}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </div>

              {/* 360° Directional Gate */}
              <div className="bg-[#0D1117] border border-slate-800 rounded-lg p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-800">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-200">
                    <Compass className="w-4 h-4 text-emerald-400" />
                    <span>Bramka kierunkowa 360° (4 sektory po 90°)</span>
                  </div>
                  <span className="text-xs font-mono text-emerald-400">
                    Wykryto: {SECTOR_CONFIGS[detectedDir]?.name || detectedDir} [{detectedDir}]
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
                  <div className="md:col-span-4 flex flex-col items-center justify-center p-3 bg-[#090C10] rounded-lg border border-slate-800">
                    <svg className="w-36 h-36" viewBox="0 0 100 100">
                      <circle
                        cx="50"
                        cy="50"
                        r="46"
                        className="stroke-slate-800 fill-[#090C10]"
                        strokeWidth="1.5"
                      />
                      <circle
                        cx="50"
                        cy="50"
                        r="30"
                        className="stroke-slate-800/80 fill-none"
                        strokeWidth="1"
                        strokeDasharray="2,2"
                      />
                      <line x1="17.4" y1="17.4" x2="82.6" y2="82.6" className="stroke-slate-800" strokeWidth="1" />
                      <line x1="82.6" y1="17.4" x2="17.4" y2="82.6" className="stroke-slate-800" strokeWidth="1" />

                      {detectedDir === 'N' && (
                        <path
                          d="M 50 50 L 17.4 17.4 A 46 46 0 0 1 82.6 17.4 Z"
                          className="fill-emerald-500/30 stroke-emerald-400"
                          strokeWidth="1.5"
                        />
                      )}
                      {detectedDir === 'E' && (
                        <path
                          d="M 50 50 L 82.6 17.4 A 46 46 0 0 1 82.6 82.6 Z"
                          className="fill-emerald-500/30 stroke-emerald-400"
                          strokeWidth="1.5"
                        />
                      )}
                      {detectedDir === 'S' && (
                        <path
                          d="M 50 50 L 82.6 82.6 A 46 46 0 0 1 17.4 82.6 Z"
                          className="fill-emerald-500/30 stroke-emerald-400"
                          strokeWidth="1.5"
                        />
                      )}
                      {detectedDir === 'W' && (
                        <path
                          d="M 50 50 L 17.4 82.6 A 46 46 0 0 1 17.4 17.4 Z"
                          className="fill-emerald-500/30 stroke-emerald-400"
                          strokeWidth="1.5"
                        />
                      )}

                      <text
                        x="50"
                        y="12"
                        textAnchor="middle"
                        className={`text-[8px] font-mono ${
                          detectedDir === 'N' ? 'fill-emerald-300 font-bold' : 'fill-slate-500'
                        }`}
                      >
                        N
                      </text>
                      <text
                        x="89"
                        y="53"
                        textAnchor="middle"
                        className={`text-[8px] font-mono ${
                          detectedDir === 'E' ? 'fill-emerald-300 font-bold' : 'fill-slate-500'
                        }`}
                      >
                        E
                      </text>
                      <text
                        x="50"
                        y="93"
                        textAnchor="middle"
                        className={`text-[8px] font-mono ${
                          detectedDir === 'S' ? 'fill-emerald-300 font-bold' : 'fill-slate-500'
                        }`}
                      >
                        S
                      </text>
                      <text
                        x="11"
                        y="53"
                        textAnchor="middle"
                        className={`text-[8px] font-mono ${
                          detectedDir === 'W' ? 'fill-emerald-300 font-bold' : 'fill-slate-500'
                        }`}
                      >
                        W
                      </text>
                      <circle cx="50" cy="50" r="3.5" className="fill-emerald-400" />
                    </svg>
                  </div>

                  <div className="md:col-span-8 space-y-2.5">
                    <div className="bg-[#090C10] p-3 rounded-lg border border-slate-800 text-xs leading-relaxed">
                      <div className="text-slate-400 font-medium mb-1">Uzasadnienie kierunku ujęcia</div>
                      <p className="text-slate-200">
                        {result.bramka_walidacyjna?.uzasadnienie ||
                          result.viewpoint ||
                          'Kierunek określono na podstawie geometrii stałych obiektów w kadrze.'}
                      </p>
                    </div>
                    {result.conflicts && (
                      <div className="bg-[#090C10] p-3 rounded-lg border border-slate-800 text-xs leading-relaxed">
                        <div className="text-amber-400 font-medium mb-1">Różnice i rozbieżności</div>
                        <p className="text-slate-300">{result.conflicts}</p>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Checkpoint Matrix */}
              <div className="bg-[#0D1117] border border-slate-800 rounded-lg p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-800">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-200">
                    <Trees className="w-4 h-4 text-emerald-400" />
                    <span>Szczegółowa matryca mikro-punktów stałych</span>
                  </div>
                  <span className="text-xs text-slate-400 flex items-center gap-1">
                    <Flame className="w-3.5 h-3.5 text-amber-400" />
                    <span>Kliknij element, aby wskazać na heatmapie</span>
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {checkpointCategories.map((cat) => {
                    const items = result.analiza_checkpointow?.[cat.key] || [];
                    return (
                      <div
                        key={cat.key}
                        className="bg-[#090C10] p-3 rounded-lg border border-slate-800"
                      >
                        <div className={`flex items-center justify-between text-xs font-semibold mb-2 ${cat.colorClass}`}>
                          <span className="flex items-center gap-1.5">
                            {cat.icon}
                            <span>{cat.title}</span>
                          </span>
                          <span className="font-mono tabular-nums text-slate-500">{items.length}</span>
                        </div>
                        <div className="space-y-1.5">
                          {items.length > 0 ? (
                            items.map((item, idx) => {
                              const matchedPoint =
                                result.punkty_heatmapy?.find(
                                  (p) => p.kategoria === cat.key && p.opis === item
                                ) || result.punkty_heatmapy?.find((p) => p.kategoria === cat.key);
                              const isSelected = Boolean(
                                matchedPoint && selectedHeatmapPointId === matchedPoint.id
                              );

                              return (
                                <button
                                  key={idx}
                                  type="button"
                                  onClick={() => {
                                    if (matchedPoint) {
                                      setSelectedHeatmapPointId(isSelected ? null : matchedPoint.id);
                                      setVisualStageMode('heatmap');
                                    }
                                  }}
                                  className={`w-full text-left text-xs p-2 rounded-md border flex items-start justify-between gap-2 transition-colors ${
                                    isSelected
                                      ? `${cat.borderActive} text-white`
                                      : 'bg-[#11161D] border-slate-800 text-slate-300 hover:border-slate-700'
                                  }`}
                                >
                                  <span className="leading-snug">{item}</span>
                                  {matchedPoint && (
                                    <Flame
                                      className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                                        isSelected ? 'text-amber-400' : 'text-slate-600'
                                      }`}
                                    />
                                  )}
                                </button>
                              );
                            })
                          ) : (
                            <p className="text-xs text-slate-500">Brak punktów w tej kategorii</p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          ) : (
            /* JSON INSPECTOR */
            <div className="bg-[#090C10] border border-slate-800 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-300">
                  Surowa struktura odpowiedzi weryfikacji
                </span>
                <button
                  type="button"
                  onClick={handleCopyJson}
                  className="px-3 py-1.5 bg-[#161D26] hover:bg-slate-800 border border-slate-700 rounded-md text-xs text-slate-200 flex items-center gap-1.5"
                >
                  {copiedJson ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedJson ? 'Skopiowano' : 'Kopiuj JSON'}</span>
                </button>
              </div>
              <pre className="p-3 bg-[#0D1117] border border-slate-800 rounded-lg text-xs font-mono text-emerald-300 overflow-x-auto max-h-96">
                {JSON.stringify(getCleanJsonPayload(), null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
