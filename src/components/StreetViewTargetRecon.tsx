import React, { useEffect, useRef, useState } from 'react';
import {
  MapPin,
  ArrowUpRight,
  Eye,
  Download,
  Copy,
  Check,
  Info,
  Maximize2,
  Minimize2,
  ChevronDown,
  ChevronUp,
  Target,
} from 'lucide-react';
import { TargetLocation } from '../types';
import { DEFAULT_RECON_IMAGE } from '../data/presets';
import { bearingToCardinal } from '../utils/geo';

interface StreetViewTargetReconProps {
  target: TargetLocation;
  onUpdateTargetPoint?: (point: { x: number; y: number; clue?: string }) => void;
  className?: string;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  if (typeof ctx.roundRect === 'function') {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export const StreetViewTargetRecon: React.FC<StreetViewTargetReconProps> = ({
  target,
  onUpdateTargetPoint,
  className = '',
}) => {
  const [targetPoint, setTargetPoint] = useState<{ x: number; y: number }>({ x: 0.5, y: 0.55 });
  const [showArrow, setShowArrow] = useState(true);
  const [showLegend, setShowLegend] = useState(true);
  const [legendMode, setLegendMode] = useState<'detailed' | 'compact'>('compact');
  const [highlightedSymbol, setHighlightedSymbol] = useState<string | null>(null);
  const [arrowPosition, setArrowPosition] = useState<
    'auto' | 'bottom-left' | 'bottom-right' | 'top-left' | 'top-right'
  >('auto');
  const [heading, setHeading] = useState<number>(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [copiedCoords, setCopiedCoords] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);

  // Reset reticle and export error when target changes
  useEffect(() => {
    setTargetPoint({ x: 0.5, y: 0.55 });
    setExportError(null);
  }, [target.id, target.lat, target.lng]);

  const activeImage = target.referenceImageUrl || DEFAULT_RECON_IMAGE;
  const headingCardinal = bearingToCardinal(heading);

  const updatePointFromPointer = (clientX: number, clientY: number) => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const x = Math.max(0.05, Math.min(0.95, (clientX - rect.left) / rect.width));
    const y = Math.max(0.05, Math.min(0.95, (clientY - rect.top) / rect.height));
    const newPoint = { x: parseFloat(x.toFixed(3)), y: parseFloat(y.toFixed(3)) };
    setTargetPoint(newPoint);
    onUpdateTargetPoint?.(newPoint);
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button, input, select, a, .no-drag')) return;
    setIsDragging(true);
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {}
    updatePointFromPointer(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging) return;
    updatePointFromPointer(e.clientX, e.clientY);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    setIsDragging(false);
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
  };

  const calculateArrowOrigin = () => {
    const tx = targetPoint.x * 100;
    const ty = targetPoint.y * 100;

    if (arrowPosition === 'bottom-left' || (arrowPosition === 'auto' && tx >= 40 && ty <= 70)) {
      return { originX: Math.max(8, tx - 28), originY: Math.min(92, ty + 22) };
    }
    if (arrowPosition === 'bottom-right' || (arrowPosition === 'auto' && tx < 40 && ty <= 70)) {
      return { originX: Math.min(92, tx + 28), originY: Math.min(92, ty + 22) };
    }
    if (arrowPosition === 'top-left' || (arrowPosition === 'auto' && tx >= 50 && ty > 70)) {
      return { originX: Math.max(8, tx - 28), originY: Math.max(8, ty - 22) };
    }
    return { originX: Math.min(92, tx + 28), originY: Math.max(8, ty - 22) };
  };

  const arrowOrigin = calculateArrowOrigin();
  const targetXPercent = targetPoint.x * 100;
  const targetYPercent = targetPoint.y * 100;

  const handleExportAnnotated = () => {
    setIsExporting(true);
    setExportError(null);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setIsExporting(false);
      return;
    }

    const img = new Image();
    if (/^https?:\/\//i.test(activeImage)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      try {
        canvas.width = img.naturalWidth || img.width;
        canvas.height = img.naturalHeight || img.height;
        ctx.drawImage(img, 0, 0);

        const tx = targetPoint.x * canvas.width;
        const ty = targetPoint.y * canvas.height;
        const scale = Math.max(1, canvas.width / 1000);

        // Crosshair guidelines
        ctx.save();
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.35)';
        ctx.lineWidth = 1.5 * scale;
        ctx.setLineDash([4 * scale, 4 * scale]);
        ctx.beginPath();
        ctx.moveTo(tx, 0);
        ctx.lineTo(tx, canvas.height);
        ctx.moveTo(0, ty);
        ctx.lineTo(canvas.width, ty);
        ctx.stroke();
        ctx.restore();

        // Target Reticle
        ctx.save();
        ctx.beginPath();
        ctx.arc(tx, ty, 30 * scale, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(239, 68, 68, 0.22)';
        ctx.fill();

        ctx.beginPath();
        ctx.arc(tx, ty, 19 * scale, 0, Math.PI * 2);
        ctx.lineWidth = 3 * scale;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(tx, ty, 15 * scale, 0, Math.PI * 2);
        ctx.lineWidth = 3.5 * scale;
        ctx.strokeStyle = '#ef4444';
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(tx, ty, 7 * scale, 0, Math.PI * 2);
        ctx.fillStyle = '#dc2626';
        ctx.fill();
        ctx.restore();

        if (showArrow) {
          const ax = (arrowOrigin.originX / 100) * canvas.width;
          const ay = (arrowOrigin.originY / 100) * canvas.height;
          ctx.save();
          ctx.strokeStyle = '#ef4444';
          ctx.lineWidth = 4 * scale;
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.lineTo(tx, ty);
          ctx.stroke();

          const angle = Math.atan2(ty - ay, tx - ax);
          const headLen = 18 * scale;
          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.lineTo(
            tx - headLen * Math.cos(angle - Math.PI / 6),
            ty - headLen * Math.sin(angle - Math.PI / 6)
          );
          ctx.lineTo(
            tx - headLen * Math.cos(angle + Math.PI / 6),
            ty - headLen * Math.sin(angle + Math.PI / 6)
          );
          ctx.closePath();
          ctx.fillStyle = '#ef4444';
          ctx.fill();
          ctx.restore();
        }

        if (showLegend) {
          const boxWidth = 410 * scale;
          const boxHeight = 165 * scale;
          const boxX = 24 * scale;
          const boxY = canvas.height - boxHeight - 24 * scale;

          ctx.save();
          ctx.fillStyle = 'rgba(9, 12, 16, 0.92)';
          ctx.strokeStyle = '#10B981';
          ctx.lineWidth = 2 * scale;
          drawRoundedRectPath(ctx, boxX, boxY, boxWidth, boxHeight, 10 * scale);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#10B981';
          ctx.font = `bold ${13 * scale}px monospace`;
          ctx.fillText('LEGENDA TAKTYCZNA · OSINT NAVIGATOR', boxX + 16 * scale, boxY + 26 * scale);

          ctx.fillStyle = '#ef4444';
          ctx.beginPath();
          ctx.arc(boxX + 24 * scale, boxY + 54 * scale, 6 * scale, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#f8fafc';
          ctx.font = `bold ${12 * scale}px monospace`;
          ctx.fillText('CEL POI: Punkt referencyjny w kadrze', boxX + 38 * scale, boxY + 58 * scale);

          ctx.fillStyle = '#ef4444';
          ctx.font = `bold ${14 * scale}px monospace`;
          ctx.fillText('↗', boxX + 18 * scale, boxY + 88 * scale);
          ctx.fillStyle = '#f8fafc';
          ctx.font = `bold ${12 * scale}px monospace`;
          ctx.fillText('WEKTOR: Linia wzroku / kierunek podejścia', boxX + 38 * scale, boxY + 86 * scale);

          ctx.fillStyle = '#94a3b8';
          ctx.font = `bold ${11 * scale}px monospace`;
          ctx.fillText(
            `GPS: ${target.lat.toFixed(6)}, ${target.lng.toFixed(6)} | AZYMUT: ${heading}° (${headingCardinal})`,
            boxX + 16 * scale,
            boxY + 124 * scale
          );
          ctx.fillText(
            `KADR: X ${Math.round(targetPoint.x * 100)}% · Y ${Math.round(targetPoint.y * 100)}%`,
            boxX + 16 * scale,
            boxY + 146 * scale
          );
          ctx.restore();
        }

        const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = `recon_${target.name.replace(/[^a-zA-Z0-9_-]/g, '_')}_${Date.now()}.jpg`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      } catch (err) {
        console.error('Błąd eksportu oznaczonego widoku:', err);
        setExportError(
          'Nie można wyeksportować zewnętrznego obrazu ze względu na restrykcje CORS. Wgraj własny plik zdjęcia.'
        );
      } finally {
        setIsExporting(false);
      }
    };
    img.onerror = () => {
      setIsExporting(false);
      setExportError('Nie udało się załadować obrazu bazowego do eksportu.');
    };
    img.src = activeImage;
  };

  const copyCoordinates = async () => {
    try {
      await navigator.clipboard.writeText(`${target.lat.toFixed(6)}, ${target.lng.toFixed(6)}`);
      setCopiedCoords(true);
      setTimeout(() => setCopiedCoords(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div
      className={`bg-[#090C10] border border-slate-800 rounded-lg overflow-hidden ${className} ${
        isFullscreen ? 'fixed inset-4 z-50 rounded-xl border-2 border-emerald-500 bg-[#090C10]' : ''
      }`}
    >
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-[#0D1117] border-b border-slate-800 text-xs">
        <div className="flex items-center gap-2 text-slate-200 font-medium">
          <Eye className="w-4 h-4 text-emerald-400" />
          <span>Oznaczenie punktu orientacyjnego (kliknij lub przeciągnij na obrazie)</span>
        </div>

        <div className="flex items-center gap-1.5 no-drag">
          <button
            type="button"
            onClick={() => setShowArrow(!showArrow)}
            className={`px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors flex items-center gap-1 ${
              showArrow
                ? 'bg-red-950/60 text-red-200 border-red-500/50'
                : 'bg-[#161D26] text-slate-400 border-slate-800'
            }`}
          >
            <ArrowUpRight className="w-3.5 h-3.5 text-red-400" />
            <span>Wektor</span>
          </button>

          <button
            type="button"
            onClick={() => setShowLegend(!showLegend)}
            className={`px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors flex items-center gap-1 ${
              showLegend
                ? 'bg-emerald-950/60 text-emerald-200 border-emerald-500/50'
                : 'bg-[#161D26] text-slate-400 border-slate-800'
            }`}
          >
            <Info className="w-3.5 h-3.5 text-emerald-400" />
            <span>Legenda</span>
          </button>

          <button
            type="button"
            onClick={handleExportAnnotated}
            disabled={isExporting}
            className="px-2.5 py-1.5 bg-[#161D26] hover:bg-slate-800 text-slate-200 border border-slate-700 rounded-md text-xs font-medium transition-colors flex items-center gap-1"
            title="Pobierz obraz z naniesionym celownikiem i legendą"
          >
            <Download className="w-3.5 h-3.5 text-emerald-400" />
            <span>{isExporting ? 'Zapis...' : 'Eksport JPG'}</span>
          </button>

          <button
            type="button"
            onClick={() => setIsFullscreen(!isFullscreen)}
            className="p-1.5 bg-[#161D26] hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-700 rounded-md transition-colors"
            title={isFullscreen ? 'Zamknij pełny ekran' : 'Pełny ekran'}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {exportError && (
        <div className="bg-red-950/80 border-b border-red-500/40 px-3.5 py-2 text-xs text-red-200 flex items-center justify-between">
          <span>{exportError}</span>
          <button
            type="button"
            onClick={() => setExportError(null)}
            className="text-red-300 hover:text-white ml-2 font-semibold"
          >
            ✕
          </button>
        </div>
      )}

      {/* Interactive Stage */}
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        className={`relative select-none cursor-crosshair overflow-hidden bg-[#090C10] ${
          isFullscreen ? 'h-[calc(100vh-140px)]' : 'h-[360px] sm:h-[440px]'
        }`}
      >
        <img
          src={activeImage}
          alt={target.name}
          className="w-full h-full object-cover pointer-events-none"
          referrerPolicy="no-referrer"
        />

        {/* Crosshair Guidelines */}
        <div
          className={`absolute inset-0 pointer-events-none transition-opacity duration-200 ${
            highlightedSymbol === 'crosshair' ? 'opacity-100' : 'opacity-65'
          }`}
        >
          <div
            className="absolute top-0 bottom-0 w-px bg-red-500/35"
            style={{ left: `${targetXPercent}%` }}
          />
          <div
            className="absolute left-0 right-0 h-px bg-red-500/35"
            style={{ top: `${targetYPercent}%` }}
          />
        </div>

        {/* Targeting Arrow SVG */}
        {showArrow && (
          <svg className="absolute inset-0 w-full h-full pointer-events-none z-20">
            <defs>
              <marker
                id="target-arrow-head-legend"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="8"
                markerHeight="8"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#ef4444" stroke="#ffffff" strokeWidth="0.8" />
              </marker>
            </defs>
            <line
              x1={`${arrowOrigin.originX}%`}
              y1={`${arrowOrigin.originY}%`}
              x2={`${targetXPercent}%`}
              y2={`${targetYPercent}%`}
              stroke="#ef4444"
              strokeWidth={highlightedSymbol === 'arrow' ? '4.5' : '3'}
              strokeDasharray="6 3"
              markerEnd="url(#target-arrow-head-legend)"
            />
            <circle
              cx={`${arrowOrigin.originX}%`}
              cy={`${arrowOrigin.originY}%`}
              r={highlightedSymbol === 'arrow' ? '5.5' : '4'}
              fill="#ef4444"
              stroke="#ffffff"
              strokeWidth="1.5"
            />
          </svg>
        )}

        {/* Red Dot Reticle */}
        <div
          className="absolute z-30 -translate-x-1/2 -translate-y-1/2 pointer-events-none"
          style={{ left: `${targetXPercent}%`, top: `${targetYPercent}%` }}
        >
          <div className="relative flex items-center justify-center">
            <div
              className={`rounded-full border-2 border-white bg-[#090C10]/60 flex items-center justify-center transition-transform ${
                highlightedSymbol === 'dot' ? 'scale-125 w-11 h-11' : 'w-9 h-9'
              }`}
            >
              <div className="w-6 h-6 rounded-full border-2 border-red-500 flex items-center justify-center">
                <div className="w-2.5 h-2.5 rounded-full bg-red-500" />
              </div>
            </div>
            <div className="absolute top-11 left-1/2 -translate-x-1/2 whitespace-nowrap bg-[#090C10]/90 px-2 py-0.5 rounded text-[11px] font-medium text-slate-100 border border-red-500/70">
              {target.name}
            </div>
          </div>
        </div>

        {/* Tactical Legend Box */}
        {showLegend && (
          <div className="absolute bottom-2.5 left-2.5 z-40 bg-[#0D1117]/95 border border-slate-700 rounded-lg p-3 max-w-[320px] text-xs backdrop-blur-md no-drag">
            <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2 mb-2">
              <div className="flex items-center gap-1.5 font-semibold text-emerald-400">
                <Target className="w-3.5 h-3.5" />
                <span>Legenda kadru</span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setLegendMode(legendMode === 'detailed' ? 'compact' : 'detailed')}
                  className="px-2 py-0.5 rounded bg-[#161D26] hover:bg-slate-800 text-[11px] text-slate-300 border border-slate-700 flex items-center gap-0.5"
                >
                  {legendMode === 'detailed' ? (
                    <>
                      <span>Zwiń</span>
                      <ChevronUp className="w-3 h-3" />
                    </>
                  ) : (
                    <>
                      <span>Więcej</span>
                      <ChevronDown className="w-3 h-3" />
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setShowLegend(false)}
                  className="text-slate-400 hover:text-white px-1"
                  title="Ukryj legendę"
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="space-y-2 text-[11px]">
              <div
                onMouseEnter={() => setHighlightedSymbol('dot')}
                onMouseLeave={() => setHighlightedSymbol(null)}
                className="flex items-center gap-2 text-slate-200 cursor-pointer"
              >
                <span className="w-3 h-3 rounded-full bg-red-500 border border-white shrink-0" />
                <span>Czerwony punkt · obiekt referencyjny (POI)</span>
              </div>
              <div
                onMouseEnter={() => setHighlightedSymbol('arrow')}
                onMouseLeave={() => setHighlightedSymbol(null)}
                className="flex items-center gap-2 text-slate-300 cursor-pointer"
              >
                <ArrowUpRight className="w-3.5 h-3.5 text-red-400 shrink-0" />
                <span>Strzałka · wektor linii wzroku z drogi</span>
              </div>

              {legendMode === 'detailed' && (
                <div className="pt-2 border-t border-slate-800 grid grid-cols-2 gap-2 font-mono tabular-nums text-[11px]">
                  <div>
                    <span className="text-slate-500 block font-sans text-[10px]">Azymut kamery</span>
                    <span className="text-emerald-400 font-semibold">
                      {heading}° ({headingCardinal})
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block font-sans text-[10px]">Punkt kadru</span>
                    <span className="text-amber-300 font-semibold">
                      X:{Math.round(targetPoint.x * 100)}% Y:{Math.round(targetPoint.y * 100)}%
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Quick Azimuth & Arrow Placement */}
        <div className="absolute top-2.5 right-2.5 z-40 flex flex-col items-end gap-1.5 no-drag">
          <div className="flex items-center gap-1 bg-[#090C10]/90 p-1 rounded-lg border border-slate-800 text-[11px] font-mono">
            {[
              { label: '0° N', val: 0 },
              { label: '90° E', val: 90 },
              { label: '180° S', val: 180 },
              { label: '270° W', val: 270 },
            ].map((d) => (
              <button
                key={d.val}
                type="button"
                onClick={() => setHeading(d.val)}
                className={`px-2 py-1 rounded font-semibold transition-colors ${
                  heading === d.val
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 bg-[#090C10]/90 p-1 rounded-lg border border-slate-800 text-[11px]">
            {[
              { id: 'auto', label: 'Auto' },
              { id: 'bottom-left', label: 'Dół-L' },
              { id: 'bottom-right', label: 'Dół-P' },
              { id: 'top-left', label: 'Góra-L' },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setArrowPosition(p.id as any)}
                className={`px-2 py-0.5 rounded font-medium transition-colors ${
                  arrowPosition === p.id
                    ? 'bg-red-600 text-white'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Bottom Telemetry Strip */}
      <div className="px-3.5 py-2.5 bg-[#0D1117] border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-3 flex-wrap">
          <span className="flex items-center gap-1.5 text-slate-200 font-medium">
            <MapPin className="w-3.5 h-3.5 text-red-400" />
            <span>{target.name}</span>
          </span>
          <button
            type="button"
            onClick={copyCoordinates}
            className="flex items-center gap-1.5 text-slate-400 hover:text-emerald-300 font-mono tabular-nums transition-colors"
          >
            {copiedCoords ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span>
              {copiedCoords ? 'Skopiowano' : `${target.lat.toFixed(6)}, ${target.lng.toFixed(6)}`}
            </span>
          </button>
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-400 font-mono tabular-nums">
          <span>
            Azymut: <strong className="text-emerald-400">{heading}° ({headingCardinal})</strong>
          </span>
          <span>·</span>
          <span>
            Kadr: X {Math.round(targetPoint.x * 100)}% / Y {Math.round(targetPoint.y * 100)}%
          </span>
          <button
            type="button"
            onClick={() => {
              const centerPoint = { x: 0.5, y: 0.55 };
              setTargetPoint(centerPoint);
              onUpdateTargetPoint?.(centerPoint);
            }}
            className="font-sans text-slate-400 hover:text-slate-100 underline underline-offset-2"
          >
            Wyśrodkuj
          </button>
        </div>
      </div>
    </div>
  );
};
