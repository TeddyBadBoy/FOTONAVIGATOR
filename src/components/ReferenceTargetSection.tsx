import React, { useState, useRef, useEffect } from 'react';
import {
  Target,
  Upload,
  Link,
  Sparkles,
  CheckCircle,
  RefreshCw,
  Globe2,
  Search,
  AlertCircle,
  Scan,
  Check,
  Bookmark,
  Trash2,
  ClipboardPaste,
} from 'lucide-react';
import { AiModelPreference, TargetLocation } from '../types';
import { PRESET_TARGETS } from '../data/presets';
import {
  compressAndResizeImage,
  ensureMax1024Jpeg75,
  extractTopAndBottomCrops,
  formatCoordinatesDMS,
  parseSmartCoordinates,
} from '../utils/geo';
import { extractExifGps } from '../utils/exif';
import { appendMissionLog } from '../utils/missionLog';
import { deleteSavedTarget, getSavedTargets, saveCustomTarget } from '../utils/savedTargets';

interface ReferenceTargetSectionProps {
  currentTarget: TargetLocation | null;
  onTargetChange: (target: TargetLocation | null) => void;
  referenceImage: string;
  onReferenceImageChange: (imageUrlOrData: string) => void;
  aiModelPreference?: AiModelPreference;
}

export const ReferenceTargetSection: React.FC<ReferenceTargetSectionProps> = ({
  currentTarget,
  onTargetChange,
  referenceImage,
  onReferenceImageChange,
  aiModelPreference = 'auto',
}) => {
  const [selectedPresetId, setSelectedPresetId] = useState<string>('');
  const [savedTargets, setSavedTargets] = useState<TargetLocation[]>(() => getSavedTargets());
  const [smartCoordInput, setSmartCoordInput] = useState('');
  const [customUrlInput, setCustomUrlInput] = useState('');
  const [isOsintAnalyzing, setIsOsintAnalyzing] = useState(false);
  const [isOcrScanning, setIsOcrScanning] = useState(false);
  const [isGeocoding, setIsGeocoding] = useState(false);
  const [addressSearchQuery, setAddressSearchQuery] = useState('');
  const [osintClue, setOsintClue] = useState('');
  const [showOsintBox, setShowOsintBox] = useState(false);
  const [osintSuccessMsg, setOsintSuccessMsg] = useState<string | null>(null);
  const [osintErrorMsg, setOsintErrorMsg] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [lastDetectedStamp, setLastDetectedStamp] = useState<string | null>(null);
  const [savedFeedback, setSavedFeedback] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Sync preset selection only when mission is fully cleared
  useEffect(() => {
    if (!currentTarget && !referenceImage) {
      setSelectedPresetId('');
      setLastDetectedStamp(null);
      setOsintSuccessMsg(null);
      setOsintErrorMsg(null);
    }
  }, [currentTarget, referenceImage]);

  const toBackendSafeImage = async (imgSource: string): Promise<string> => {
    if (!imgSource) return '';
    if (/^https?:\/\//i.test(imgSource)) {
      return imgSource;
    }
    // Downscale large data URIs and serialize same-origin Vite assets to <=1280px JPEG for fast mobile upload & inference
    try {
      return await ensureMax1024Jpeg75(imgSource, 1280, 0.82);
    } catch {
      return imgSource;
    }
  };

  const handleSelectTarget = (preset: TargetLocation) => {
    setSelectedPresetId(preset.id);
    onTargetChange(preset);
    onReferenceImageChange(preset.referenceImageUrl);
    setOsintSuccessMsg(null);
    setOsintErrorMsg(null);
    setLastDetectedStamp(null);

    appendMissionLog({
      type: 'target_set',
      title: `Wybór celu: ${preset.name}`,
      details: `${preset.description || ''} Współrzędne: ${preset.lat.toFixed(5)}, ${preset.lng.toFixed(5)}.`.trim(),
      targetName: preset.name,
      coordinates: { lat: preset.lat, lng: preset.lng },
    });
  };

  const handleSaveCurrentTarget = () => {
    if (!currentTarget) return;
    const updated = saveCustomTarget({
      name: currentTarget.name,
      codeName: currentTarget.codeName || 'CEL_ZAPISANY',
      lat: currentTarget.lat,
      lng: currentTarget.lng,
      altitude: currentTarget.altitude,
      description: currentTarget.description,
      hint: currentTarget.hint,
      referenceImageUrl: referenceImage || currentTarget.referenceImageUrl,
      targetPointClue: currentTarget.targetPointClue,
    });
    setSavedTargets(updated);
    setSavedFeedback(true);
    setTimeout(() => setSavedFeedback(false), 2000);
  };

  const handleDeleteSavedTarget = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    const updated = deleteSavedTarget(id);
    setSavedTargets(updated);
  };

  /**
   * Smart coordinate parser: accepts Google Maps URL, geo: URI, DMS, or decimal coordinates
   */
  const handleApplySmartCoords = () => {
    const raw = smartCoordInput.trim();
    if (!raw) return;

    const parsed = parseSmartCoordinates(raw);
    if (!parsed) {
      setOsintErrorMsg(
        'Nie rozpoznano formatu współrzędnych. Wklej link Google Maps, zapis DMS (np. 52°11\'14"N 21°01\'22"E) lub liczby (np. 52.1851, 21.0708).'
      );
      return;
    }

    setOsintErrorMsg(null);
    const formatLabels: Record<string, string> = {
      'google-maps-url': 'linku Google Maps',
      'geo-uri': 'adresu geo:',
      dms: 'zapisu DMS',
      decimal: 'współrzędnych dziesiętnych',
      'plus-code': 'kodu Plus Code',
    };

    const updatedTarget: TargetLocation = {
      id: currentTarget?.id || `custom-coord-${Date.now()}`,
      codeName: 'CEL_COORD',
      name: currentTarget?.name || `Punkt (${parsed.lat.toFixed(4)}, ${parsed.lng.toFixed(4)})`,
      lat: parsed.lat,
      lng: parsed.lng,
      referenceImageUrl: referenceImage || currentTarget?.referenceImageUrl || '',
      description:
        currentTarget?.description ||
        `Współrzędne odczytane z ${formatLabels[parsed.format] || 'wejścia'}.`,
      hint: currentTarget?.hint,
    };

    onTargetChange(updatedTarget);
    setSelectedPresetId('custom');
    setSmartCoordInput('');
    setOsintSuccessMsg(
      `Ustawiono cel z ${formatLabels[parsed.format]}: ${parsed.lat.toFixed(6)}, ${parsed.lng.toFixed(6)}.`
    );

    appendMissionLog({
      type: 'target_set',
      title: `Wklejono współrzędne (${parsed.format.toUpperCase()})`,
      details: `Pozycja celu: ${parsed.lat.toFixed(6)}, ${parsed.lng.toFixed(6)} (${formatCoordinatesDMS(parsed.lat, parsed.lng)}).`,
      targetName: updatedTarget.name,
      coordinates: { lat: parsed.lat, lng: parsed.lng },
    });
  };

  /**
   * Scans an image for visual watermarks / stamped coordinates (NoteCam, Solocator, etc.)
   */
  const scanImageForVisualCoordinates = async (
    fileOrImageData: File | Blob | string,
    fallbackName: string,
    previewUrl?: string
  ): Promise<{ success: boolean; error?: string }> => {
    if (aiModelPreference === 'offline') {
      return {
        success: false,
        error:
          'Tryb lokalny / Offline aktywny — użyto wyłącznie lokalnego odczytu EXIF/XMP. Przełącz silnik AI w Module 3, aby uruchomić OCR stempla w chmurze.',
      };
    }

    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    try {
      setIsOcrScanning(true);
      const controller = new AbortController();
      timeoutId = setTimeout(() => controller.abort(), 50000);

      let topCrop: string | undefined;
      let bottomCrop: string | undefined;
      try {
        const crops = await extractTopAndBottomCrops(fileOrImageData, 0.2, 0.35);
        topCrop = crops.topCrop;
        bottomCrop = crops.bottomCrop;
      } catch (cropErr) {
        console.warn('[OCR] Wycięcie pasów nie powiodło się, używam obrazu głównego:', cropErr);
      }

      const rawMainImage = typeof fileOrImageData === 'string' ? fileOrImageData : previewUrl || '';
      const mainImagePayload = await toBackendSafeImage(rawMainImage);

      const response = await fetch('/api/extract-coordinates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          image: mainImagePayload,
          top_crop: topCrop,
          bottom_crop: bottomCrop,
          filename: fallbackName,
          preferred_model: aiModelPreference !== 'auto' ? aiModelPreference : undefined,
        }),
      });
      clearTimeout(timeoutId);

      if (!response.ok) {
        const errJson = await response.json().catch(() => ({}));
        throw new Error(errJson.error || `Błąd serwera OCR (${response.status})`);
      }

      const data = await response.json();
      if (data.hasVisualCoordinates && typeof data.coordinates?.lat === 'number' && typeof data.coordinates?.lng === 'number') {
        const cleanLat = Number(data.coordinates.lat);
        const cleanLng = Number(data.coordinates.lng);
        const stampText = data.rawWatermarkText || '';
        const accuracyMeters =
          typeof data.accuracyMeters === 'number' && Number.isFinite(data.accuracyMeters)
            ? Number(data.accuracyMeters)
            : undefined;
        const altitudeMeters =
          typeof data.altitudeMeters === 'number' && Number.isFinite(data.altitudeMeters)
            ? Number(data.altitudeMeters)
            : undefined;
        const altitudeUncertainty =
          typeof data.altitudeUncertaintyMeters === 'number' && Number.isFinite(data.altitudeUncertaintyMeters)
            ? Number(data.altitudeUncertaintyMeters)
            : undefined;
        const stampLanguage = typeof data.stampLanguage === 'string' ? data.stampLanguage : undefined;
        const stampApp = typeof data.stampApp === 'string' ? data.stampApp : undefined;

        const plusCodeTag = data.fullPlusCode ? `Plus Code: ${data.fullPlusCode}` : '';
        const accTag = accuracyMeters !== undefined ? `±${accuracyMeters.toFixed(2)} m` : '';
        setLastDetectedStamp(
          [plusCodeTag ? `${stampText} → ${plusCodeTag}` : stampText, accTag].filter(Boolean).join(' · ')
        );

        const isPlusCode = data.source === 'plus_code_ocr';
        const updatedTarget: TargetLocation = {
          id: `custom-stamp-${Date.now()}`,
          codeName: isPlusCode ? 'CEL_PLUS_CODE' : 'CEL_STEMPEL_OCR',
          name: data.targetName || fallbackName || 'Punkt terenowy — stempel GPS',
          lat: cleanLat,
          lng: cleanLng,
          altitude: altitudeMeters,
          altitudeUncertainty,
          accuracyMeters,
          stampLanguage,
          stampApp,
          rawStampText: stampText,
          referenceImageUrl: previewUrl || (typeof fileOrImageData === 'string' ? fileOrImageData : ''),
          description:
            data.tacticalDescription ||
            (isPlusCode
              ? `Zdekodowano kod Plus Code ${data.fullPlusCode || stampText} do dokładnych współrzędnych WGS84.`
              : `Współrzędne odczytane ze stempla fotograficznego${stampApp ? ` (${stampApp})` : ''}: ${stampText}`),
          hint: plusCodeTag || (stampText ? `Stempel: ${stampText}` : 'Współrzędne ze stempla graficznego'),
        };

        onTargetChange(updatedTarget);
        setOsintErrorMsg(null);
        setOsintSuccessMsg(
          isPlusCode
            ? `Zdekodowano Plus Code (${data.fullPlusCode || stampText}): ${cleanLat.toFixed(6)}, ${cleanLng.toFixed(6)}.`
            : `Odczytano stempel GPS${stampLanguage ? ` [${stampLanguage}]` : ''}: ${cleanLat.toFixed(
                6
              )}, ${cleanLng.toFixed(6)}${accTag ? ` (dokładność ${accTag})` : ''}.`
        );

        appendMissionLog({
          type: 'target_set',
          title: `Odczyt stempla zdjęcia (OCR): ${updatedTarget.name}`,
          details: `Koordynaty ze stempla: ${cleanLat.toFixed(6)}, ${cleanLng.toFixed(6)}${
            accTag ? `, promień błędu ${accTag}` : ''
          }. Tekst: "${stampText}". Pewność: ${data.coordinates.confidence || 98}%.`,
          targetName: updatedTarget.name,
          coordinates: { lat: cleanLat, lng: cleanLng, accuracy: accuracyMeters },
        });

        return { success: true };
      }

      return { success: false };
    } catch (err: any) {
      if (timeoutId) clearTimeout(timeoutId);
      const isAbort = err?.name === 'AbortError';
      const errMessage = isAbort
        ? 'Przekroczono limit czasu skanowania OCR.'
        : err?.message || 'Błąd odczytu stempla OCR.';
      return { success: false, error: errMessage };
    } finally {
      setIsOcrScanning(false);
    }
  };

  const processReferenceFile = async (file: File) => {
    try {
      setIsUploading(true);
      setOsintSuccessMsg(null);
      setOsintErrorMsg(null);
      setLastDetectedStamp(null);

      const compressedData = await compressAndResizeImage(file, 1920, 0.88);
      const cleanName = file.name.replace(/\.[^/.]+$/, '') || 'Własny cel wywiadowczy';

      setSelectedPresetId('custom');
      onReferenceImageChange(compressedData);

      const exifGps = await extractExifGps(file);
      if (exifGps && !Number.isNaN(exifGps.lat) && !Number.isNaN(exifGps.lng)) {
        const updatedTarget: TargetLocation = {
          id: `custom-exif-${Date.now()}`,
          codeName: 'CEL_EXIF',
          name: cleanName,
          lat: exifGps.lat,
          lng: exifGps.lng,
          referenceImageUrl: compressedData,
          description: `Współrzędne celu odczytane automatycznie z metadanych ${
            exifGps.source === 'xmp' ? 'XMP' : 'EXIF'
          } zdjęcia.`,
          hint: `Pozycja GPS z aparatu (${exifGps.source || 'EXIF'}).`,
        };
        onTargetChange(updatedTarget);
        setOsintSuccessMsg(
          `Odczytano współrzędne GPS z metadanych ${
            exifGps.source === 'xmp' ? 'XMP' : 'EXIF'
          }: ${exifGps.lat.toFixed(6)}, ${exifGps.lng.toFixed(6)}.`
        );

        appendMissionLog({
          type: 'target_set',
          title: `Odczyt EXIF/XMP GPS: ${cleanName}`,
          details: `Koordynaty z metadanych pliku: ${exifGps.lat.toFixed(6)}, ${exifGps.lng.toFixed(6)}.`,
          targetName: cleanName,
          coordinates: { lat: exifGps.lat, lng: exifGps.lng },
        });
        return;
      }

      setOsintSuccessMsg('Brak metadanych EXIF. Skanuję stempel GPS i Plus Code (OCR)...');
      const ocrResult = await scanImageForVisualCoordinates(file, cleanName, compressedData);

      if (!ocrResult.success) {
        // Never silently inherit stale coordinates from a previous preset/target
        onTargetChange(null);
        setShowOsintBox(true);
        setOsintSuccessMsg(null);
        setOsintErrorMsg(
          ocrResult.error
            ? `${ocrResult.error} Poprzednie współrzędne zostały wyczyszczone — spróbuj ponownie „Skanuj stempel OCR”, kliknij „Namierz przez AI” albo wklej Plus Code / link z mapy.`
            : 'Wgrano zdjęcie bez EXIF i bez wykrytego stempla GPS/Plus Code. Poprzednie współrzędne zostały wyczyszczone — użyj „Namierz przez AI”, wklej Plus Code lub wyszukaj adres.'
        );

        appendMissionLog({
          type: 'target_set',
          title: `Wgrano nowy wzorzec (oczekuje na lokalizację): ${cleanName}`,
          details: ocrResult.error
            ? `Błąd OCR: ${ocrResult.error}`
            : 'Zdjęcie referencyjne bez metadanych GPS. Wyczyszczono poprzednie współrzędne.',
          targetName: cleanName,
        });
      }
    } catch (err: any) {
      console.error('Błąd wgrywania wzorca:', err);
      setOsintErrorMsg(`Błąd przetwarzania zdjęcia: ${err?.message || 'Nieznany błąd'}`);
    } finally {
      setIsUploading(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await processReferenceFile(file);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleDropFile = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      await processReferenceFile(file);
    }
  };

  const handlePasteImage = async (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith('image/')) {
        const file = items[i].getAsFile();
        if (file) {
          e.preventDefault();
          await processReferenceFile(file);
          return;
        }
      }
    }
  };

  const handleManualScanOcr = async () => {
    if (!referenceImage) {
      setOsintErrorMsg('Najpierw wgraj zdjęcie lub wybierz scenariusz.');
      return;
    }
    setOsintErrorMsg(null);
    setOsintSuccessMsg('Skanowanie stempla fotograficznego i kodów Plus Code...');
    const result = await scanImageForVisualCoordinates(
      referenceImage,
      currentTarget?.name || 'Cel terenowy'
    );
    if (!result.success) {
      setOsintSuccessMsg(null);
      setOsintErrorMsg(
        result.error ||
          'Na zdjęciu nie odnaleziono widocznego stempla GPS ani Plus Code. Użyj rozpoznania OSINT AI lub wyszukiwarki adresu.'
      );
    }
  };

  const handleApplyUrl = async () => {
    if (!customUrlInput.trim()) return;
    const url = customUrlInput.trim();
    setSelectedPresetId('custom');
    onReferenceImageChange(url);
    setOsintErrorMsg(null);
    setOsintSuccessMsg('Wczytano wzorzec z adresu URL. Skanuję w poszukiwaniu stempla współrzędnych...');

    const ocrResult = await scanImageForVisualCoordinates(url, 'Cel z adresu URL');
    if (!ocrResult.success) {
      onTargetChange(null);
      setShowOsintBox(true);
      setOsintSuccessMsg(null);
      setOsintErrorMsg(
        ocrResult.error
          ? `${ocrResult.error} Wyczyszczono poprzednie współrzędne — użyj „Namierz przez AI” lub wpisz lokalizację.`
          : 'Wczytano wzorzec z URL bez stempla GPS/Plus Code. Wyczyszczono poprzednie współrzędne — użyj rozpoznania OSINT AI lub wyszukiwarki adresu.'
      );
    }
  };

  const handleSearchAddress = async () => {
    if (!addressSearchQuery.trim()) return;
    try {
      setIsGeocoding(true);
      setOsintErrorMsg(null);
      setOsintSuccessMsg(null);

      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(
          addressSearchQuery.trim()
        )}&limit=1`,
        { headers: { 'Accept-Language': 'pl' } }
      );
      if (!res.ok) throw new Error('Błąd połączenia z bazą adresową OpenStreetMap');
      const data = await res.json();
      if (data && data.length > 0) {
        const item = data[0];
        const newLat = parseFloat(item.lat);
        const newLng = parseFloat(item.lon);
        onTargetChange({
          id: currentTarget?.id || `custom-${Date.now()}`,
          codeName: 'CEL_WYSZUKANY',
          referenceImageUrl: referenceImage,
          name: item.display_name.split(',')[0] || currentTarget?.name || 'Nowy cel',
          lat: newLat,
          lng: newLng,
          description: item.display_name,
        });
        setOsintSuccessMsg(
          `Zaktualizowano lokalizację: ${item.display_name} (${newLat.toFixed(5)}, ${newLng.toFixed(5)}).`
        );

        appendMissionLog({
          type: 'target_set',
          title: `Wyszukano adres: ${item.display_name.split(',')[0]}`,
          details: `Geokodowanie OpenStreetMap: ${item.display_name}. Współrzędne: ${newLat.toFixed(
            5
          )}, ${newLng.toFixed(5)}.`,
          targetName: item.display_name.split(',')[0],
          coordinates: { lat: newLat, lng: newLng },
        });
      } else {
        throw new Error('Nie znaleziono podanego adresu lub miejsca. Spróbuj innej frazy.');
      }
    } catch (err: any) {
      setOsintErrorMsg(err?.message || 'Błąd wyszukiwania adresu');
    } finally {
      setIsGeocoding(false);
    }
  };

  const handleOsintAutoLocate = async () => {
    if (aiModelPreference === 'offline') {
      setOsintErrorMsg(
        'Tryb lokalny / Offline aktywny. Przełącz silnik AI w Module 3, aby uruchomić analizę OSINT w chmurze.'
      );
      return;
    }

    if (!referenceImage && !osintClue.trim()) {
      setOsintErrorMsg('Najpierw wgraj zdjęcie lub podaj wskazówki opisowe dla analizy OSINT.');
      return;
    }

    try {
      setIsOsintAnalyzing(true);
      setOsintSuccessMsg(null);
      setOsintErrorMsg(null);

      const safeImage = referenceImage ? await toBackendSafeImage(referenceImage) : undefined;

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 50000);

      const response = await fetch('/api/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          image: safeImage,
          clues: osintClue || currentTarget?.description || currentTarget?.name || '',
          estimatedArea: 'Polska',
          preferred_model: aiModelPreference !== 'auto' ? aiModelPreference : undefined,
        }),
      });
      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || `Błąd serwera (${response.status})`);
      }

      const data = await response.json();
      if (typeof data.coordinates?.lat === 'number' && typeof data.coordinates?.lng === 'number') {
        const plusTag = data.fullPlusCode ? `Plus Code: ${data.fullPlusCode}` : '';
        if (plusTag) {
          setLastDetectedStamp(`${data.plusCode || ''} → ${plusTag}`.trim());
        }
        onTargetChange({
          id: currentTarget?.id || `osint-${Date.now()}`,
          codeName: data.fullPlusCode ? 'CEL_PLUS_CODE' : 'CEL_OSINT',
          referenceImageUrl: referenceImage,
          name: data.targetName || currentTarget?.name || 'Wykryty cel OSINT',
          lat: data.coordinates.lat,
          lng: data.coordinates.lng,
          description: data.tacticalDescription || currentTarget?.description,
          hint: plusTag || `Zalecany azymut podejścia: ${data.suggestedApproachAzimuth || 0}°`,
        });
        setOsintSuccessMsg(
          data.fullPlusCode
            ? `Zdekodowano Plus Code (${data.fullPlusCode}): ${data.coordinates.lat.toFixed(6)}, ${data.coordinates.lng.toFixed(6)} — mapa i kompas zaktualizowane.`
            : `Rozpoznano cel: ${data.targetName}${
                data.formattedAddress ? ` (${data.formattedAddress})` : ''
              } — Street View i kompas zaktualizowane.`
        );

        appendMissionLog({
          type: 'osint_discovery',
          title: `Rozpoznanie OSINT: ${data.targetName} (${data.coordinates.confidence || 90}%)`,
          details: `${data.tacticalDescription || ''} Adres: ${
            data.formattedAddress || 'Polska'
          }. Zalecany azymut: ${data.suggestedApproachAzimuth || 0}°. Punkty odniesienia: ${(
            data.landmarksIdentified || []
          ).join(', ')}.`,
          confidence: data.coordinates.confidence || 90,
          targetName: data.targetName,
          coordinates: { lat: data.coordinates.lat, lng: data.coordinates.lng },
          metadata: {
            landmarks: data.landmarksIdentified,
            azimuth: data.suggestedApproachAzimuth,
          },
        });
      } else {
        throw new Error(data.error || 'Nie udało się ustalić współrzędnych ze zdjęcia');
      }
    } catch (err: any) {
      const isAbort = err?.name === 'AbortError';
      setOsintErrorMsg(
        isAbort
          ? 'Przekroczono limit czasu oczekiwania na analizę OSINT.'
          : err?.message || 'Nie udało się połączyć z usługą analizy. Spróbuj ponownie.'
      );
    } finally {
      setIsOsintAnalyzing(false);
    }
  };

  const getSourceLabel = () => {
    if (!currentTarget) return null;
    const code = currentTarget.codeName || '';
    if (code.includes('EXIF')) return 'Źródło: metadane EXIF GPS';
    if (code.includes('PLUS_CODE')) return 'Źródło: dekoder Plus Code (OCR)';
    if (code.includes('STEMPEL') || code.includes('OCR')) return 'Źródło: stempel zdjęcia (OCR)';
    if (code.includes('OSINT')) return 'Źródło: rozpoznanie OSINT AI';
    if (code.includes('WYSZUKANY')) return 'Źródło: geokodowanie adresu';
    if (code.includes('COORD')) return 'Źródło: wklejone współrzędne';
    if (currentTarget.isCustomSaved) return 'Źródło: zapisany cel';
    return `Scenariusz · ${code || 'Operator'}`;
  };

  return (
    <section
      id="reference-target-section"
      onPaste={handlePasteImage}
      className="bg-[#11161D] border border-slate-800 rounded-xl p-4 sm:p-5"
    >
      {/* Section Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-4 border-b border-slate-800">
        <div className="flex items-center gap-2.5">
          <Target className="w-4 h-4 text-emerald-400 shrink-0" />
          <h2 className="font-display text-base sm:text-lg font-semibold text-slate-100 tracking-wide">
            1. Cel wywiadowczy i wzorzec referencyjny
          </h2>
        </div>
        {currentTarget && (
          <div className="text-xs text-slate-400 font-mono tabular-nums">
            {getSourceLabel()} · {formatCoordinatesDMS(currentTarget.lat, currentTarget.lng)}
          </div>
        )}
      </div>

      {/* Quick Smart Coordinate / Maps Link Bar */}
      <div className="mb-4 flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <ClipboardPaste className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={smartCoordInput}
            onChange={(e) => setSmartCoordInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleApplySmartCoords()}
            placeholder="Wklej link Google Maps, Plus Code (np. 636H+99W Warszawa), DMS lub współrzędne (52.1851, 21.0708)..."
            className="w-full min-h-[44px] pl-9 pr-3 py-2 bg-[#0D1117] border border-slate-700/80 focus:border-emerald-500 rounded-lg text-xs sm:text-sm text-slate-100 placeholder:text-slate-500 outline-none"
          />
        </div>
        <button
          type="button"
          onClick={handleApplySmartCoords}
          disabled={!smartCoordInput.trim()}
          className="min-h-[44px] px-4 py-2 bg-[#161D26] hover:bg-slate-800 disabled:opacity-40 border border-slate-700 hover:border-emerald-500/60 text-emerald-300 text-xs font-semibold rounded-lg transition-colors shrink-0"
        >
          Ustaw z linku / współrzędnych
        </button>
      </div>

      {/* Scenario Selector + Saved Targets */}
      <div className="mb-4 space-y-3">
        <div>
          <div className="text-xs font-medium text-slate-400 mb-2">
            Scenariusze terenowe
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
            {PRESET_TARGETS.map((preset) => {
              const isSelected = selectedPresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectTarget(preset)}
                  className={`min-h-[56px] p-2.5 rounded-lg border text-left transition-colors flex flex-col justify-between ${
                    isSelected
                      ? 'bg-emerald-950/40 border-emerald-500 text-slate-100'
                      : 'bg-[#0D1117] border-slate-800 text-slate-300 hover:border-slate-700 hover:bg-[#141B24]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 text-xs font-semibold">
                    <span className="font-mono text-[11px] text-emerald-400 truncate">
                      {preset.codeName}
                    </span>
                    {isSelected && <CheckCircle className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                  </div>
                  <div className="text-xs text-slate-300 truncate mt-1">
                    {preset.name.includes(':') ? preset.name.split(':')[1].trim() : preset.name}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {savedTargets.length > 0 && (
          <div>
            <div className="text-xs font-medium text-slate-400 mb-2 flex items-center gap-1.5">
              <Bookmark className="w-3.5 h-3.5 text-cyan-400" />
              <span>Zapisane cele własne ({savedTargets.length})</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {savedTargets.map((saved) => {
                const isSelected = selectedPresetId === saved.id;
                return (
                  <div
                    key={saved.id}
                    onClick={() => handleSelectTarget(saved)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') handleSelectTarget(saved);
                    }}
                    className={`group flex items-center gap-2 px-3 py-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-cyan-950/40 border-cyan-500 text-cyan-200'
                        : 'bg-[#0D1117] border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <span className="font-medium max-w-[180px] truncate">{saved.name}</span>
                    <span className="font-mono tabular-nums text-[11px] text-slate-500">
                      {saved.lat.toFixed(4)}, {saved.lng.toFixed(4)}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => handleDeleteSavedTarget(e, saved.id)}
                      className="text-slate-500 hover:text-red-400 p-0.5 transition-colors"
                      title="Usuń zapisany cel"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Reference Image & Target Fields */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Image Dropzone & Actions */}
        <div className="lg:col-span-5 flex flex-col gap-2.5">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={handleDropFile}
            className={`relative aspect-video rounded-lg overflow-hidden bg-[#090C10] border transition-colors ${
              isDragOver ? 'border-emerald-400 bg-emerald-950/20' : 'border-slate-800'
            }`}
          >
            {referenceImage ? (
              <img
                src={referenceImage}
                alt="Wzorzec referencyjny celu"
                className="w-full h-full object-cover"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center text-xs text-slate-500 gap-2 p-4 text-center">
                <Target className="w-6 h-6 text-slate-700" />
                <span>Przeciągnij zdjęcie tutaj, wklej ze schowka (Ctrl+V) lub wybierz plik</span>
              </div>
            )}

            {(isUploading || isOcrScanning) && (
              <div className="absolute inset-0 bg-[#090C10]/85 flex flex-col items-center justify-center text-xs text-cyan-300 font-medium gap-2 p-4 text-center">
                <RefreshCw className="w-5 h-5 animate-spin text-cyan-400" />
                <span>
                  {isOcrScanning
                    ? 'Odczytywanie stempla GPS (NoteCam / OCR)...'
                    : 'Przetwarzanie zdjęcia...'}
                </span>
              </div>
            )}
          </div>

          <input
            type="file"
            ref={fileInputRef}
            accept="image/*"
            className="hidden"
            onChange={handleFileUpload}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading || isOcrScanning}
              className="min-h-[44px] py-2 px-3 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-slate-950 font-semibold text-xs rounded-lg flex items-center justify-center gap-2 transition-colors"
            >
              <Upload className="w-4 h-4" />
              <span>{isUploading ? 'Przetwarzanie...' : 'Wgraj zdjęcie'}</span>
            </button>

            <button
              type="button"
              onClick={handleManualScanOcr}
              disabled={!referenceImage || isOcrScanning || isUploading}
              className="min-h-[44px] py-2 px-3 bg-[#161D26] hover:bg-slate-800 disabled:opacity-40 border border-slate-700 hover:border-cyan-500/60 text-cyan-300 font-semibold text-xs rounded-lg flex items-center justify-center gap-2 transition-colors"
              title="Odczytaj współrzędne ze stempla graficznego na zdjęciu"
            >
              {isOcrScanning ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Scan className="w-4 h-4 text-cyan-400" />
              )}
              <span>Skanuj stempel OCR</span>
            </button>
          </div>
        </div>

        {/* Right: Target Parameters & OSINT Discovery */}
        <div className="lg:col-span-7 flex flex-col gap-3">
          <div className="p-4 rounded-lg bg-[#0D1117] border border-slate-800">
            {!currentTarget ? (
              <div className="text-slate-300 text-sm flex items-start gap-2.5 leading-relaxed">
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  Wybierz scenariusz powyżej, wklej link z Google Maps albo wgraj zdjęcie
                  referencyjne (z EXIF lub stemplem NoteCam), aby uruchomić nawigację GPS,
                  chronolokację oraz weryfikację ostatnich 5 metrów.
                </span>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-end gap-2">
                  <div className="flex-1 min-w-[200px]">
                    <label
                      htmlFor="target-name-input"
                      className="text-xs text-slate-400 font-medium block mb-1"
                    >
                      Nazwa punktu docelowego
                    </label>
                    <input
                      id="target-name-input"
                      type="text"
                      value={currentTarget.name}
                      onChange={(e) => onTargetChange({ ...currentTarget, name: e.target.value })}
                      className="w-full min-h-[40px] bg-[#161D26] border border-slate-700 focus:border-emerald-500 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleSaveCurrentTarget}
                    className="min-h-[40px] px-3 py-2 bg-[#161D26] hover:bg-slate-800 border border-slate-700 hover:border-cyan-500/50 rounded-lg text-xs font-medium text-cyan-300 flex items-center gap-1.5 transition-colors shrink-0"
                    title="Zapisz cel w pamięci przeglądarki"
                  >
                    {savedFeedback ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Zapisano</span>
                      </>
                    ) : (
                      <>
                        <Bookmark className="w-3.5 h-3.5" />
                        <span>Zapisz cel</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="target-lat-input"
                      className="text-xs text-slate-400 font-medium block mb-1"
                    >
                      Szerokość geograficzna (LAT)
                    </label>
                    <input
                      id="target-lat-input"
                      type="number"
                      step="0.000001"
                      value={currentTarget.lat}
                      onChange={(e) =>
                        onTargetChange({
                          ...currentTarget,
                          lat: Number.isFinite(parseFloat(e.target.value))
                            ? parseFloat(e.target.value)
                            : 0,
                        })
                      }
                      className="w-full min-h-[40px] bg-[#161D26] border border-slate-700 focus:border-emerald-500 rounded-lg px-3 py-2 text-sm text-emerald-300 font-mono tabular-nums font-semibold outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="target-lng-input"
                      className="text-xs text-slate-400 font-medium block mb-1"
                    >
                      Długość geograficzna (LNG)
                    </label>
                    <input
                      id="target-lng-input"
                      type="number"
                      step="0.000001"
                      value={currentTarget.lng}
                      onChange={(e) =>
                        onTargetChange({
                          ...currentTarget,
                          lng: Number.isFinite(parseFloat(e.target.value))
                            ? parseFloat(e.target.value)
                            : 0,
                        })
                      }
                      className="w-full min-h-[40px] bg-[#161D26] border border-slate-700 focus:border-emerald-500 rounded-lg px-3 py-2 text-sm text-emerald-300 font-mono tabular-nums font-semibold outline-none"
                    />
                  </div>
                </div>

                {(lastDetectedStamp || currentTarget.accuracyMeters !== undefined) && (
                  <div className="text-xs text-cyan-100 bg-cyan-950/25 p-3 rounded-lg border border-cyan-500/35 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-cyan-300 flex items-center gap-1.5">
                        <Scan className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                        <span>
                          Wykryte metadane GPS
                          {currentTarget.stampApp ? ` · ${currentTarget.stampApp}` : ''}
                          {currentTarget.stampLanguage ? ` · ${currentTarget.stampLanguage}` : ''}
                        </span>
                      </span>
                      <a
                        href={`https://www.google.com/maps/search/?api=1&query=${currentTarget.lat},${currentTarget.lng}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[11px] font-medium text-emerald-300 hover:text-emerald-200 underline underline-offset-2"
                      >
                        Otwórz pinezkę w Google Maps
                      </a>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
                      <div className="bg-[#090C10] px-2.5 py-1.5 rounded border border-slate-800">
                        <span className="text-slate-500 block font-sans">Szerokość</span>
                        <span className="text-slate-100 font-semibold">{currentTarget.lat.toFixed(6)}</span>
                      </div>
                      <div className="bg-[#090C10] px-2.5 py-1.5 rounded border border-slate-800">
                        <span className="text-slate-500 block font-sans">Długość</span>
                        <span className="text-slate-100 font-semibold">{currentTarget.lng.toFixed(6)}</span>
                      </div>
                      <div className="bg-[#090C10] px-2.5 py-1.5 rounded border border-slate-800">
                        <span className="text-slate-500 block font-sans">Promień błędu</span>
                        <span className="text-amber-300 font-semibold">
                          {currentTarget.accuracyMeters !== undefined
                            ? `±${currentTarget.accuracyMeters.toFixed(2)} m`
                            : 'Nie podano'}
                        </span>
                      </div>
                      <div className="bg-[#090C10] px-2.5 py-1.5 rounded border border-slate-800">
                        <span className="text-slate-500 block font-sans">Wysokość npm</span>
                        <span className="text-slate-200 font-semibold">
                          {currentTarget.altitude !== undefined
                            ? `${currentTarget.altitude.toFixed(2)}${
                                currentTarget.altitudeUncertainty !== undefined
                                  ? `±${currentTarget.altitudeUncertainty.toFixed(2)}`
                                  : ''
                              } m`
                            : 'Brak'}
                        </span>
                      </div>
                    </div>

                    {currentTarget.accuracyMeters !== undefined && (
                      <div className="flex items-center gap-3 pt-1">
                        <div className="relative w-10 h-10 shrink-0 flex items-center justify-center rounded-full bg-[#090C10] border border-cyan-500/40">
                          <div
                            className="rounded-full border border-amber-400/70 bg-amber-400/15 flex items-center justify-center"
                            style={{
                              width: `${Math.min(34, Math.max(14, Math.round(currentTarget.accuracyMeters * 5)))}px`,
                              height: `${Math.min(34, Math.max(14, Math.round(currentTarget.accuracyMeters * 5)))}px`,
                            }}
                          >
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                          </div>
                        </div>
                        <p className="text-[11px] text-slate-300 leading-snug">
                          Strefa niepewności odbiornika GPS: okrąg o promieniu{' '}
                          <span className="font-mono tabular-nums text-amber-300 font-semibold">
                            {currentTarget.accuracyMeters.toFixed(2)} m
                          </span>{' '}
                          wokół punktu ({Math.round(currentTarget.accuracyMeters * 2)} m średnicy poszukiwań w terenie).
                        </p>
                      </div>
                    )}

                    {lastDetectedStamp && (
                      <div className="text-[11px] font-mono text-slate-400 truncate" title={lastDetectedStamp}>
                        Surowy odczyt: „{lastDetectedStamp}”
                      </div>
                    )}
                  </div>
                )}

                {currentTarget.description && (
                  <div className="text-xs text-slate-300 bg-[#11161D] p-3 rounded-lg border border-slate-800 leading-relaxed">
                    <span className="text-slate-400 font-medium block mb-0.5">Opis taktyczny</span>
                    {currentTarget.description}
                  </div>
                )}
              </div>
            )}
          </div>

          {osintSuccessMsg && (
            <div className="text-xs text-emerald-200 bg-emerald-950/40 border border-emerald-500/40 p-3 rounded-lg flex items-start gap-2">
              <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>{osintSuccessMsg}</span>
            </div>
          )}

          {osintErrorMsg && (
            <div className="text-xs text-amber-200 bg-amber-950/40 border border-amber-500/40 p-3 rounded-lg flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>{osintErrorMsg}</span>
            </div>
          )}

          {/* Expandable OSINT AI / Address Geocoder / External URL Panel */}
          <div>
            <button
              type="button"
              onClick={() => setShowOsintBox(!showOsintBox)}
              className="text-xs text-emerald-400 hover:text-emerald-300 flex items-center gap-1.5 font-medium py-1"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {showOsintBox
                  ? 'Ukryj narzędzia geolokalizacji OSINT i wyszukiwarkę adresu'
                  : 'Otwórz narzędzia geolokalizacji OSINT, geokodowanie i wczytanie URL'}
              </span>
            </button>

            {showOsintBox && (
              <div className="mt-2 p-4 bg-[#0D1117] border border-slate-800 rounded-lg space-y-4">
                {/* 1. AI Geolocalization */}
                <div>
                  <label className="text-xs text-slate-300 font-semibold block mb-1.5">
                    1. Rozpoznanie lokalizacji ze zdjęcia (OSINT AI)
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      placeholder="Opcjonalne wskazówki (np. miasto, dzielnica, napisy z szyldów)..."
                      value={osintClue}
                      onChange={(e) => setOsintClue(e.target.value)}
                      className="flex-1 min-h-[40px] bg-[#161D26] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 outline-none focus:border-emerald-500"
                    />
                    <button
                      type="button"
                      onClick={handleOsintAutoLocate}
                      disabled={isOsintAnalyzing || isOcrScanning || (!referenceImage && !osintClue.trim())}
                      className="min-h-[40px] px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-slate-950 font-semibold text-xs rounded-lg flex items-center justify-center gap-1.5 transition-colors shrink-0"
                    >
                      {isOsintAnalyzing ? (
                        <>
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          <span>Analizowanie...</span>
                        </>
                      ) : (
                        <>
                          <Globe2 className="w-3.5 h-3.5" />
                          <span>Namierz przez AI</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* 2. OpenStreetMap Address Search */}
                <div className="pt-3 border-t border-slate-800">
                  <label className="text-xs text-slate-300 font-semibold block mb-1.5">
                    2. Wyszukaj adres lub obiekt (OpenStreetMap)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="np. Warszawa, ul. Ksawerów 21..."
                      value={addressSearchQuery}
                      onChange={(e) => setAddressSearchQuery(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleSearchAddress()}
                      className="flex-1 min-h-[40px] bg-[#161D26] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 outline-none focus:border-emerald-500"
                    />
                    <button
                      type="button"
                      onClick={handleSearchAddress}
                      disabled={isGeocoding || !addressSearchQuery.trim()}
                      className="min-h-[40px] px-4 py-2 bg-[#161D26] hover:bg-slate-800 border border-slate-700 text-emerald-300 text-xs font-semibold rounded-lg flex items-center gap-1.5 shrink-0 disabled:opacity-40"
                    >
                      {isGeocoding ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Search className="w-3.5 h-3.5" />
                      )}
                      <span>Szukaj</span>
                    </button>
                  </div>
                </div>

                {/* 3. External Image URL */}
                <div className="pt-3 border-t border-slate-800">
                  <label className="text-xs text-slate-300 font-semibold block mb-1.5">
                    3. Wczytaj obraz referencyjny z adresu URL
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="url"
                      placeholder="https://example.com/zdjecie.jpg"
                      value={customUrlInput}
                      onChange={(e) => setCustomUrlInput(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleApplyUrl()}
                      className="flex-1 min-h-[40px] bg-[#161D26] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 outline-none focus:border-emerald-500"
                    />
                    <button
                      type="button"
                      onClick={handleApplyUrl}
                      disabled={!customUrlInput.trim()}
                      className="min-h-[40px] px-4 py-2 bg-[#161D26] hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold rounded-lg flex items-center gap-1.5 shrink-0 disabled:opacity-40"
                    >
                      <Link className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Wczytaj</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
