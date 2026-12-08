import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Flame,
  Crosshair,
  Trees,
  Footprints,
  Sparkles,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  Radio,
  Sliders,
  X,
} from 'lucide-react';
import { HeatmapPoint } from '../types';

interface VisionHeatmapOverlayProps {
  imageSrc: string;
  points?: HeatmapPoint[];
  targetPoint?: { x: number; y: number } | null;
  activePointId?: string | null;
  onSelectPoint?: (point: HeatmapPoint | null) => void;
  className?: string;
}

export type HeatmapViewMode = 'hybrid' | 'heatmap' | 'hud' | 'off';

const CATEGORY_CONFIG: Record<
  string,
  { label: string; color: string; rgb: [number, number, number]; icon: any }
> = {
  drzewa: { label: 'Drzewa', color: '#10B981', rgb: [16, 185, 129], icon: Trees },
  korzenie: { label: 'Korzenie', color: '#F59E0B', rgb: [245, 158, 11], icon: Footprints },
  trawniki: { label: 'Trawniki', color: '#84CC16', rgb: [132, 204, 22], icon: Sparkles },
  chodniki: { label: 'Chodniki', color: '#06B6D4', rgb: [6, 182, 212], icon: Footprints },
  inne: { label: 'Inne', color: '#A855F7', rgb: [168, 85, 247], icon: Crosshair },
  cel: { label: 'Cel 5M', color: '#EF4444', rgb: [239, 68, 68], icon: Crosshair },
};

export const VisionHeatmapOverlay: React.FC<VisionHeatmapOverlayProps> = ({
  imageSrc,
  points = [],
  targetPoint,
  activePointId,
  onSelectPoint,
  className = '',
}) => {
  const [viewMode, setViewMode] = useState<HeatmapViewMode>('hybrid');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [opacity, setOpacity] = useState<number>(0.75);
  const [showScanlines, setShowScanlines] = useState<boolean>(false);
  const [hoveredPoint, setHoveredPoint] = useState<HeatmapPoint | null>(null);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [showControls, setShowControls] = useState<boolean>(false);
  const [containerSize, setContainerSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Observe container resize so heatmap canvas remains aligned on resize / orientation change
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      setContainerSize({
        width: Math.floor(rect.width),
        height: Math.floor(rect.height),
      });
    };

    updateSize();

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateSize);
      observer.observe(el);
      return () => observer.disconnect();
    }

    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, [isFullscreen]);

  const filteredPoints = useMemo(() => {
    if (selectedCategory === 'all') return points;
    return points.filter((p) => p.kategoria === selectedCategory);
  }, [points, selectedCategory]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: points.length };
    points.forEach((p) => {
      counts[p.kategoria] = (counts[p.kategoria] || 0) + 1;
    });
    return counts;
  }, [points]);

  // Draw radial gradient heatmap
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { width, height } = containerSize;
    if (width === 0 || height === 0) return;

    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, width, height);

    if (viewMode === 'off' || viewMode === 'hud' || (filteredPoints.length === 0 && !targetPoint)) {
      return;
    }

    filteredPoints.forEach((pt) => {
      const cx = pt.x * width;
      const cy = pt.y * height;
      const conf = CATEGORY_CONFIG[pt.kategoria] || CATEGORY_CONFIG.inne;
      const weight = pt.waga || 0.85;
      const radius = (pt.promien || Math.min(width, height) * 0.22) * (weight * 0.9 + 0.3);

      const radGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, radius);
      const [r, g, b] = conf.rgb;

      radGrad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${0.8 * opacity})`);
      radGrad.addColorStop(0.35, `rgba(${r}, ${g}, ${b}, ${0.5 * opacity})`);
      radGrad.addColorStop(0.7, `rgba(${r}, ${g}, ${b}, ${0.18 * opacity})`);
      radGrad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);

      ctx.save();
      ctx.fillStyle = radGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });

    if (targetPoint && (selectedCategory === 'all' || selectedCategory === 'cel')) {
      const tx = targetPoint.x * width;
      const ty = targetPoint.y * height;
      const tRadius = Math.min(width, height) * 0.24;

      const tGrad = ctx.createRadialGradient(tx, ty, 3, tx, ty, tRadius);
      tGrad.addColorStop(0, `rgba(239, 68, 68, ${0.9 * opacity})`);
      tGrad.addColorStop(0.35, `rgba(249, 115, 22, ${0.55 * opacity})`);
      tGrad.addColorStop(0.7, `rgba(234, 179, 8, ${0.2 * opacity})`);
      tGrad.addColorStop(1, 'rgba(239, 68, 68, 0)');

      ctx.save();
      ctx.fillStyle = tGrad;
      ctx.beginPath();
      ctx.arc(tx, ty, tRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }, [filteredPoints, targetPoint, viewMode, opacity, selectedCategory, containerSize]);

  const activePoint = points.find((p) => p.id === activePointId) || hoveredPoint;
  const hasOverlayData = points.length > 0 || Boolean(targetPoint);

  return (
    <div
      ref={containerRef}
      className={`relative rounded-lg overflow-hidden bg-[#090C10] select-none ${className} ${
        isFullscreen ? 'fixed inset-4 z-50 rounded-xl border-2 border-emerald-500 bg-[#090C10]' : ''
      }`}
    >
      <img
        src={imageSrc}
        alt="Widok terenowy 5m"
        className="w-full h-full object-cover pointer-events-none"
        referrerPolicy="no-referrer"
      />

      {/* Heatmap Canvas Layer */}
      {(viewMode === 'hybrid' || viewMode === 'heatmap') && (
        <canvas
          ref={canvasRef}
          className="absolute inset-0 pointer-events-none w-full h-full mix-blend-screen transition-opacity duration-300"
        />
      )}

      {/* Optional Radar Scanline */}
      {showScanlines && viewMode !== 'off' && (
        <div className="absolute inset-x-0 h-0.5 bg-gradient-to-r from-transparent via-emerald-400 to-transparent opacity-70 animate-scanline pointer-events-none" />
      )}

      {/* Interactive Pin Layer */}
      {(viewMode === 'hybrid' || viewMode === 'hud') && (
        <div className="absolute inset-0 pointer-events-auto">
          {filteredPoints.map((pt) => {
            const conf = CATEGORY_CONFIG[pt.kategoria] || CATEGORY_CONFIG.inne;
            const Icon = conf.icon;
            const isSelected = pt.id === activePointId;
            const isHovered = pt.id === hoveredPoint?.id;

            return (
              <div
                key={pt.id}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectPoint?.(isSelected ? null : pt);
                }}
                onMouseEnter={() => setHoveredPoint(pt)}
                onMouseLeave={() => setHoveredPoint(null)}
                className={`absolute -translate-x-1/2 -translate-y-1/2 cursor-pointer transition-transform duration-150 z-20 ${
                  isSelected || isHovered ? 'scale-125 z-30' : 'hover:scale-110'
                }`}
                style={{ left: `${pt.x * 100}%`, top: `${pt.y * 100}%` }}
              >
                <div className="relative flex items-center justify-center group">
                  <div
                    className={`w-7 h-7 rounded-full flex items-center justify-center border-2 backdrop-blur-sm transition-colors ${
                      isSelected
                        ? 'border-white bg-[#090C10] ring-2 ring-emerald-400'
                        : isHovered
                        ? 'border-white bg-[#090C10]/90'
                        : 'bg-[#090C10]/80'
                    }`}
                    style={{
                      borderColor: isSelected || isHovered ? '#ffffff' : conf.color,
                      color: conf.color,
                    }}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                  </div>

                  <div
                    className={`absolute top-8 left-1/2 -translate-x-1/2 whitespace-nowrap px-2 py-0.5 rounded text-[10px] font-medium border transition-opacity pointer-events-none ${
                      isSelected || isHovered
                        ? 'opacity-100 bg-[#090C10]/95 text-white border-emerald-500'
                        : 'opacity-0 group-hover:opacity-100 bg-[#090C10]/85 text-slate-300 border-slate-700'
                    }`}
                  >
                    {pt.opis}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Selected Point Inspector Card */}
      {activePoint && viewMode !== 'off' && (
        <div className="absolute top-2 left-2 z-40 bg-[#0D1117]/95 border border-slate-700 rounded-lg p-2.5 max-w-[240px] text-xs backdrop-blur-md">
          <div className="flex items-center justify-between gap-2 mb-1 pb-1 border-b border-slate-800">
            <span
              className="text-[11px] font-semibold"
              style={{ color: (CATEGORY_CONFIG[activePoint.kategoria] || CATEGORY_CONFIG.inne).color }}
            >
              {(CATEGORY_CONFIG[activePoint.kategoria] || CATEGORY_CONFIG.inne).label}
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setHoveredPoint(null);
                onSelectPoint?.(null);
              }}
              className="text-slate-400 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="font-medium text-slate-100 text-xs mb-1.5 line-clamp-2">
            {activePoint.opis}
          </div>
          <div className="text-[11px] text-slate-400 font-mono tabular-nums">
            X {Math.round(activePoint.x * 100)}% · Y {Math.round(activePoint.y * 100)}% · Waga{' '}
            {Math.round((activePoint.waga || 0.85) * 100)}%
          </div>
        </div>
      )}

      {/* Top-Right Controls (shown when overlay data exists) */}
      {hasOverlayData && (
        <div className="absolute top-2 right-2 z-30 flex items-center gap-1.5">
          <div className="flex items-center bg-[#090C10]/90 border border-slate-700 rounded-lg p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setViewMode('hybrid')}
              className={`px-2 py-1 rounded font-medium transition-colors flex items-center gap-1 ${
                viewMode === 'hybrid' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
              title="Hybryda (Heatmapa + Piny)"
            >
              <Flame className="w-3 h-3" />
              <span className="hidden sm:inline">Hybryda</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('heatmap')}
              className={`px-2 py-1 rounded font-medium transition-colors flex items-center gap-1 ${
                viewMode === 'heatmap' ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
              title="Tylko mapa ciepła"
            >
              <Radio className="w-3 h-3" />
              <span className="hidden sm:inline">Heat</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('hud')}
              className={`px-2 py-1 rounded font-medium transition-colors flex items-center gap-1 ${
                viewMode === 'hud' ? 'bg-cyan-500 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
              title="Tylko piny"
            >
              <Crosshair className="w-3 h-3" />
              <span className="hidden sm:inline">Piny</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode(viewMode === 'off' ? 'hybrid' : 'off')}
              className={`px-2 py-1 rounded transition-colors ${
                viewMode === 'off' ? 'bg-red-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
              title="Ukryj/pokaż nakładkę"
            >
              {viewMode === 'off' ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowControls(!showControls)}
            className={`p-1.5 rounded-lg border transition-colors ${
              showControls
                ? 'bg-emerald-950/90 border-emerald-500 text-emerald-300'
                : 'bg-[#090C10]/90 border-slate-700 text-slate-400 hover:text-white'
            }`}
            title="Filtry i intensywność"
          >
            <Sliders className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setIsFullscreen(!isFullscreen)}
            className="p-1.5 bg-[#090C10]/90 hover:bg-slate-800 text-slate-300 hover:text-white rounded-lg border border-slate-700 transition-colors"
            title={isFullscreen ? 'Zamknij pełny ekran' : 'Pełny ekran'}
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      )}

      {/* Expandable Bottom Controls */}
      {hasOverlayData && showControls && viewMode !== 'off' && (
        <div className="absolute bottom-2 inset-x-2 z-30 bg-[#0D1117]/95 border border-slate-700 rounded-lg p-2.5 backdrop-blur-md space-y-2">
          <div className="flex items-center gap-1.5 overflow-x-auto text-[11px]">
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`px-2 py-1 rounded font-medium whitespace-nowrap transition-colors ${
                selectedCategory === 'all'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-[#161D26] text-slate-300 border border-slate-700'
              }`}
            >
              Wszystkie ({categoryCounts.all || 0})
            </button>

            {Object.entries(CATEGORY_CONFIG).map(([catKey, conf]) => {
              const count = categoryCounts[catKey] || 0;
              if (count === 0 && catKey !== 'cel') return null;
              const isCatSelected = selectedCategory === catKey;

              return (
                <button
                  key={catKey}
                  type="button"
                  onClick={() => setSelectedCategory(isCatSelected ? 'all' : catKey)}
                  className={`px-2 py-1 rounded font-medium whitespace-nowrap transition-colors border ${
                    isCatSelected
                      ? 'text-slate-950'
                      : 'bg-[#161D26] text-slate-300 border-slate-700 hover:border-slate-500'
                  }`}
                  style={{
                    backgroundColor: isCatSelected ? conf.color : undefined,
                    borderColor: isCatSelected ? conf.color : undefined,
                  }}
                >
                  {conf.label} ({count})
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-3 pt-1.5 border-t border-slate-800 text-[11px] text-slate-400">
            <div className="flex items-center gap-2 flex-1 max-w-[230px]">
              <span className="shrink-0">Intensywność</span>
              <input
                type="range"
                min="0.2"
                max="1.0"
                step="0.05"
                value={opacity}
                onChange={(e) => setOpacity(parseFloat(e.target.value))}
                className="w-full h-1 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-emerald-500"
              />
              <span className="text-emerald-400 font-mono tabular-nums w-8 text-right">
                {Math.round(opacity * 100)}%
              </span>
            </div>

            <button
              type="button"
              onClick={() => setShowScanlines(!showScanlines)}
              className={`px-2 py-0.5 rounded text-[11px] font-medium border transition-colors ${
                showScanlines
                  ? 'bg-emerald-950/70 text-emerald-300 border-emerald-500/50'
                  : 'bg-[#161D26] text-slate-400 border-slate-700'
              }`}
            >
              Skaner: {showScanlines ? 'Wł.' : 'Wył.'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
