import React, { useMemo, useState } from 'react';
import {
  Sun,
  Clock,
  Globe2,
  RefreshCw,
  ExternalLink,
  AlertCircle,
  Copy,
  Check,
  BookmarkPlus,
  Compass,
} from 'lucide-react';
import { AreaIntelResponse, TargetLocation } from '../types';
import { calculateSolarPosition } from '../utils/solar';
import { appendMissionLog } from '../utils/missionLog';

interface TacticalIntelPanelProps {
  target: TargetLocation;
}

function toDateTimeLocalValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

export const TacticalIntelPanel: React.FC<TacticalIntelPanelProps> = ({ target }) => {
  const [dateTimeInput, setDateTimeInput] = useState<string>(() => toDateTimeLocalValue(new Date()));
  const [intel, setIntel] = useState<AreaIntelResponse | null>(null);
  const [isLoadingIntel, setIsLoadingIntel] = useState(false);
  const [intelError, setIntelError] = useState<string | null>(null);
  const [copiedBrief, setCopiedBrief] = useState(false);
  const [loggedBrief, setLoggedBrief] = useState(false);

  const selectedDate = useMemo(() => {
    const parsed = new Date(dateTimeInput);
    return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  }, [dateTimeInput]);

  const solar = useMemo(
    () => calculateSolarPosition(target.lat, target.lng, selectedDate),
    [target.lat, target.lng, selectedDate]
  );

  // Convert azimuth (0° = North / top, clockwise) to SVG coordinates around center (60, 60)
  const sunRad = ((solar.azimuthDeg - 90) * Math.PI) / 180;
  const shadowRad = ((solar.shadowAzimuthDeg - 90) * Math.PI) / 180;
  const sunX = 60 + Math.cos(sunRad) * 42;
  const sunY = 60 + Math.sin(sunRad) * 42;
  const shadowLen = solar.isDaylight
    ? Math.min(40, Math.max(12, (solar.shadowLengthRatio ?? 1.5) * 14))
    : 0;
  const shadowX = 60 + Math.cos(shadowRad) * shadowLen;
  const shadowY = 60 + Math.sin(shadowRad) * shadowLen;

  const handleFetchAreaIntel = async () => {
    try {
      setIsLoadingIntel(true);
      setIntelError(null);
      setLoggedBrief(false);

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 30000);

      const response = await fetch('/api/area-intel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          lat: target.lat,
          lng: target.lng,
          targetName: target.name,
          description: target.description || '',
        }),
      });
      clearTimeout(timeoutId);

      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.error) {
        throw new Error(data.error || `Błąd pobierania raportu (${response.status})`);
      }

      setIntel(data);
    } catch (err: any) {
      const msg =
        err?.name === 'AbortError'
          ? 'Przekroczono limit czasu podczas generowania raportu okolicy.'
          : err?.message || 'Nie udało się pobrać raportu wywiadowczego.';
      setIntelError(msg);
    } finally {
      setIsLoadingIntel(false);
    }
  };

  const handleCopyBrief = async () => {
    if (!intel?.brief) return;
    try {
      await navigator.clipboard.writeText(intel.brief);
      setCopiedBrief(true);
      setTimeout(() => setCopiedBrief(false), 2200);
    } catch {
      // Ignore clipboard failure in restricted iframes
    }
  };

  const handleSaveBriefToLog = () => {
    if (!intel?.brief) return;
    appendMissionLog({
      type: 'osint_discovery',
      title: `Raport okolicy OSINT: ${target.name}`,
      details: intel.brief.slice(0, 600),
      targetName: target.name,
      coordinates: { lat: target.lat, lng: target.lng },
      metadata: {
        sourcesCount: intel.sources?.length || 0,
      },
    });
    setLoggedBrief(true);
    setTimeout(() => setLoggedBrief(false), 2500);
  };

  return (
    <section
      id="intel-chronolocation-section"
      className="bg-[#11161D] border border-slate-800 rounded-xl p-4 sm:p-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-4 border-b border-slate-800">
        <div className="flex items-center gap-2.5">
          <Sun className="w-4 h-4 text-amber-400 shrink-0" />
          <h2 className="font-display text-base sm:text-lg font-semibold text-slate-100 tracking-wide">
            Chronolokacja słoneczna i wywiad okolicy
          </h2>
        </div>
        <div className="text-xs text-slate-400 font-mono tabular-nums">
          {target.lat.toFixed(5)}, {target.lng.toFixed(5)}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Solar & Shadow Chronolocation Calculator (100% Offline) */}
        <div className="lg:col-span-5 bg-[#0D1117] border border-slate-800/90 rounded-lg p-4 flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-200">
                <Compass className="w-4 h-4 text-amber-400" />
                <span>Kalkulator słońca i cieni</span>
              </div>
              <button
                type="button"
                onClick={() => setDateTimeInput(toDateTimeLocalValue(new Date()))}
                className="text-xs text-cyan-400 hover:text-cyan-300 font-medium px-2 py-1 rounded hover:bg-slate-800/70 transition-colors"
              >
                Teraz
              </button>
            </div>

            <label className="block text-xs text-slate-400 mb-1.5" htmlFor="solar-datetime-input">
              Data i godzina wykonania zdjęcia
            </label>
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-slate-500 shrink-0" />
              <input
                id="solar-datetime-input"
                type="datetime-local"
                value={dateTimeInput}
                onChange={(e) => setDateTimeInput(e.target.value)}
                className="w-full bg-[#161D26] border border-slate-700 focus:border-emerald-500 rounded-md px-3 py-2 text-xs text-slate-100 font-mono tabular-nums outline-none min-h-[40px]"
              />
            </div>
          </div>

          {/* Sun / Shadow SVG Diagram + Telemetry */}
          <div className="grid grid-cols-12 gap-3 items-center">
            <div className="col-span-5 flex items-center justify-center">
              <svg
                viewBox="0 0 120 120"
                className="w-28 h-28 sm:w-32 sm:h-32"
                role="img"
                aria-label={`Azymut słońca ${solar.azimuthDeg} stopni, kierunek cienia ${solar.shadowAzimuthDeg} stopni`}
              >
                <circle cx="60" cy="60" r="50" fill="#090C10" stroke="#1E293B" strokeWidth="1.5" />
                <circle
                  cx="60"
                  cy="60"
                  r="30"
                  fill="none"
                  stroke="#1E293B"
                  strokeWidth="1"
                  strokeDasharray="2 3"
                />
                <line x1="60" y1="10" x2="60" y2="110" stroke="#1E293B" strokeWidth="1" />
                <line x1="10" y1="60" x2="110" y2="60" stroke="#1E293B" strokeWidth="1" />

                <text x="60" y="20" textAnchor="middle" className="fill-slate-400 text-[9px] font-mono">
                  N
                </text>
                <text x="103" y="63" textAnchor="middle" className="fill-slate-500 text-[9px] font-mono">
                  E
                </text>
                <text x="60" y="106" textAnchor="middle" className="fill-slate-500 text-[9px] font-mono">
                  S
                </text>
                <text x="17" y="63" textAnchor="middle" className="fill-slate-500 text-[9px] font-mono">
                  W
                </text>

                {/* Shadow vector (opposite to sun) */}
                {solar.isDaylight && (
                  <line
                    x1="60"
                    y1="60"
                    x2={shadowX}
                    y2={shadowY}
                    stroke="#06B6D4"
                    strokeWidth="3"
                    strokeLinecap="round"
                  />
                )}

                {/* Sun ray line */}
                <line
                  x1="60"
                  y1="60"
                  x2={sunX}
                  y2={sunY}
                  stroke={solar.isDaylight ? '#F59E0B' : '#475569'}
                  strokeWidth="1.5"
                  strokeDasharray="3 2"
                />

                {/* Sun marker */}
                <circle
                  cx={sunX}
                  cy={sunY}
                  r="5.5"
                  fill={solar.isDaylight ? '#F59E0B' : '#475569'}
                  stroke="#090C10"
                  strokeWidth="1.5"
                />

                {/* Center object (vertical pole / tree / building) */}
                <circle cx="60" cy="60" r="3.5" fill="#10B981" />
              </svg>
            </div>

            <div className="col-span-7 space-y-2 text-xs">
              <div className="flex items-center justify-between border-b border-slate-800/80 pb-1.5">
                <span className="text-slate-400">Azymut słońca</span>
                <span className="font-mono tabular-nums font-semibold text-amber-400">
                  {solar.azimuthDeg}° ({solar.azimuthCardinal})
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-slate-800/80 pb-1.5">
                <span className="text-slate-400">Kierunek cienia</span>
                <span className="font-mono tabular-nums font-semibold text-cyan-400">
                  {solar.isDaylight
                    ? `${solar.shadowAzimuthDeg}° (${solar.shadowCardinal})`
                    : 'Brak'}
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-slate-800/80 pb-1.5">
                <span className="text-slate-400">Elewacja słońca</span>
                <span className="font-mono tabular-nums font-semibold text-slate-200">
                  {solar.elevationDeg > 0 ? `+${solar.elevationDeg}°` : `${solar.elevationDeg}°`}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Długość cienia (1 m)</span>
                <span className="font-mono tabular-nums font-semibold text-emerald-400">
                  {solar.shadowLengthRatio !== null ? `${solar.shadowLengthRatio} m` : '---'}
                </span>
              </div>
            </div>
          </div>

          <p className="text-xs text-slate-400 border-t border-slate-800/80 pt-2.5 leading-relaxed">
            <span className="text-slate-200 font-medium">{solar.phaseLabelPl}.</span> Porównaj
            kierunek padania cieni na zdjęciu wzorcowym (linia cyjanowa) z wyliczonym azymutem, aby
            zweryfikować porę dnia i kierunek kadru.
          </p>
        </div>

        {/* Right: Grounded OSINT Area Intelligence Brief */}
        <div className="lg:col-span-7 bg-[#0D1117] border border-slate-800/90 rounded-lg p-4 flex flex-col justify-between gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-200">
                <Globe2 className="w-4 h-4 text-emerald-400" />
                <span>Wywiad okolicy z wyszukiwaniem w sieci</span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Pobiera aktualny opis punktów orientacyjnych, zabudowy i dróg dojścia wokół celu wraz
                ze zweryfikowanymi źródłami.
              </p>
            </div>

            <button
              type="button"
              onClick={handleFetchAreaIntel}
              disabled={isLoadingIntel}
              className="min-h-[44px] px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-xs rounded-lg flex items-center gap-2 transition-colors shrink-0"
            >
              {isLoadingIntel ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Pobieranie raportu...</span>
                </>
              ) : (
                <>
                  <Globe2 className="w-4 h-4" />
                  <span>{intel ? 'Odśwież raport okolicy' : 'Pobierz raport okolicy'}</span>
                </>
              )}
            </button>
          </div>

          {intelError && (
            <div className="p-3 rounded-lg bg-red-950/40 border border-red-500/40 text-xs text-red-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{intelError}</span>
            </div>
          )}

          {intel?.brief ? (
            <div className="space-y-3 flex-1 flex flex-col">
              <div className="bg-[#11161D] border border-slate-800 rounded-lg p-3.5 text-xs sm:text-sm text-slate-200 leading-relaxed whitespace-pre-line max-h-60 overflow-y-auto">
                {intel.brief}
              </div>

              {intel.sources && intel.sources.length > 0 && (
                <div>
                  <div className="text-[11px] font-medium text-slate-400 mb-1.5">
                    Zweryfikowane źródła sieciowe ({intel.sources.length})
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {intel.sources.slice(0, 6).map((src, i) => (
                      <a
                        key={`${src.uri}-${i}`}
                        href={src.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs text-cyan-300 hover:text-cyan-200 bg-[#161D26] hover:bg-slate-800 border border-slate-700/80 rounded-md px-2.5 py-1.5 transition-colors max-w-[240px]"
                      >
                        <span className="truncate">{src.title}</span>
                        <ExternalLink className="w-3 h-3 shrink-0 opacity-75" />
                      </a>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80 mt-auto">
                <span className="text-[11px] text-slate-500 font-mono">
                  {intel.generatedAt
                    ? `Wygenerowano: ${new Date(intel.generatedAt).toLocaleTimeString('pl-PL')}`
                    : ''}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyBrief}
                    className="px-3 py-1.5 text-xs text-slate-300 hover:text-white bg-[#161D26] hover:bg-slate-800 border border-slate-700 rounded-md flex items-center gap-1.5 transition-colors"
                  >
                    {copiedBrief ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedBrief ? 'Skopiowano' : 'Kopiuj'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveBriefToLog}
                    className="px-3 py-1.5 text-xs text-emerald-300 hover:text-emerald-200 bg-emerald-950/40 hover:bg-emerald-950/70 border border-emerald-500/40 rounded-md flex items-center gap-1.5 transition-colors"
                  >
                    {loggedBrief ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <BookmarkPlus className="w-3.5 h-3.5" />
                    )}
                    <span>{loggedBrief ? 'Zapisano w dzienniku' : 'Zapisz w dzienniku'}</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-8 px-4 border border-dashed border-slate-800 rounded-lg text-xs text-slate-400">
              <Globe2 className="w-7 h-7 text-slate-600 mb-2" />
              <p className="font-medium text-slate-300 mb-1">
                Brak wygenerowanego raportu dla tego punktu
              </p>
              <p className="max-w-md text-slate-500 leading-relaxed">
                Kliknij „Pobierz raport okolicy”, aby zebrać stałe punkty orientacyjne, ulice
                dojazdowe i cechy zabudowy wokół celu „{target.name}”.
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
