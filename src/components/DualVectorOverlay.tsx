import React, { useState } from 'react';
import {
  RotateCw,
  SlidersHorizontal,
  Layers,
  Crosshair,
  GitCompare,
  Eye,
  EyeOff,
  RotateCcw,
} from 'lucide-react';
import { AnchorCorrespondencePair } from '../types';

export type DualOverlayMode = 'vectors' | 'ghost' | 'split';

interface DualVectorOverlayProps {
  referenceImage: string;
  candidateImage: string;
  anchorPairs?: AnchorCorrespondencePair[];
  refTarget?: { x: number; y: number } | null;
  currTarget?: { x: number; y: number } | null;
  groundTruthPoint?: { x: number; y: number } | null;
  activeAnchorId?: string | null;
  onSelectAnchor?: (id: string | null) => void;
  allowManualGtClick?: boolean;
  onManualGtClick?: (pt: { x: number; y: number }) => void;
}

const ANCHOR_COLORS = ['#10B981', '#06B6D4', '#F59E0B', '#A855F7', '#EC4899', '#84CC16'];

export const DualVectorOverlay: React.FC<DualVectorOverlayProps> = ({
  referenceImage,
  candidateImage,
  anchorPairs = [],
  refTarget,
  currTarget,
  groundTruthPoint,
  activeAnchorId,
  onSelectAnchor,
  allowManualGtClick = false,
  onManualGtClick,
}) => {
  const [mode, setMode] = useState<DualOverlayMode>('vectors');
  const [showVectors, setShowVectors] = useState(true);
  const [ghostOpacity, setGhostOpacity] = useState(48);
  const [splitPercent, setSplitPercent] = useState(50);
  const [candRotation, setCandRotation] = useState<0 | 90 | 180 | 270>(0);
  const [offsetX, setOffsetX] = useState(0);
  const [offsetY, setOffsetY] = useState(0);
  const [ghostScale, setGhostScale] = useState(100);
  const [hoveredAnchorId, setHoveredAnchorId] = useState<string | null>(null);

  const effectiveActiveId = hoveredAnchorId || activeAnchorId || null;

  const handleCandidateClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!allowManualGtClick || !onManualGtClick) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    onManualGtClick({ x, y });
  };

  const resetGhostTransform = () => {
    setOffsetX(0);
    setOffsetY(0);
    setGhostScale(100);
    setCandRotation(0);
    setGhostOpacity(48);
  };

  const cycleRotation = () => {
    setCandRotation((prev) => ((prev + 90) % 360) as 0 | 90 | 180 | 270);
  };

  return (
    <div className="bg-[#0D1117] border border-slate-800 rounded-lg p-3.5 space-y-3">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1 bg-[#090C10] p-1 rounded-lg border border-slate-800 text-xs">
          <button
            type="button"
            onClick={() => setMode('vectors')}
            className={`px-2.5 py-1.5 rounded-md font-medium whitespace-nowrap transition-colors flex items-center gap-1.5 ${
              mode === 'vectors'
                ? 'bg-emerald-600 text-slate-950 font-semibold'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <GitCompare className="w-3.5 h-3.5" />
            <span>Wektory cech</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('ghost')}
            className={`px-2.5 py-1.5 rounded-md font-medium whitespace-nowrap transition-colors flex items-center gap-1.5 ${
              mode === 'ghost'
                ? 'bg-emerald-600 text-slate-950 font-semibold'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Ghost Overlay</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('split')}
            className={`px-2.5 py-1.5 rounded-md font-medium whitespace-nowrap transition-colors flex items-center gap-1.5 ${
              mode === 'split'
                ? 'bg-emerald-600 text-slate-950 font-semibold'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Kurtyna A/B</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={cycleRotation}
            className="px-2.5 py-1.5 bg-[#161D26] hover:bg-slate-800 border border-slate-700 rounded-md text-xs font-mono text-cyan-300 flex items-center gap-1.5 transition-colors whitespace-nowrap"
            title="Obróć zdjęcie kandydata o 90° (np. dla zdjęć wykonanych poziomo/pionowo)"
          >
            <RotateCw className="w-3.5 h-3.5" />
            <span>Obrót {candRotation}°</span>
          </button>

          {mode === 'vectors' && (
            <button
              type="button"
              onClick={() => setShowVectors(!showVectors)}
              className={`px-2.5 py-1.5 rounded-md border text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                showVectors
                  ? 'bg-emerald-950/60 border-emerald-500/50 text-emerald-300'
                  : 'bg-[#161D26] border-slate-700 text-slate-400'
              }`}
            >
              {showVectors ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span>Linie cech</span>
            </button>
          )}
        </div>
      </div>

      {/* MODE 1: DUAL VECTOR & PINPOINT TRANSFER VIEWPORT */}
      {mode === 'vectors' && (
        <div className="relative">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 relative">
            {/* Reference Image */}
            <div className="relative aspect-[4/3] rounded-lg overflow-hidden bg-[#090C10] border border-slate-800">
              <img
                src={referenceImage}
                alt="Zdjęcie referencyjne (wzorzec)"
                className="w-full h-full object-contain"
                referrerPolicy="no-referrer"
              />
              <div className="absolute top-2 left-2 z-20 bg-[#090C10]/85 px-2.5 py-1 rounded text-[11px] font-medium text-emerald-300 border border-slate-700">
                Wzorzec (Noc / Referencja)
              </div>

              {showVectors &&
                anchorPairs.map((pair, idx) => {
                  const color = ANCHOR_COLORS[idx % ANCHOR_COLORS.length];
                  const isActive = effectiveActiveId === pair.id;
                  return (
                    <button
                      key={`ref-${pair.id}`}
                      type="button"
                      onMouseEnter={() => setHoveredAnchorId(pair.id)}
                      onMouseLeave={() => setHoveredAnchorId(null)}
                      onClick={() => onSelectAnchor?.(isActive ? null : pair.id)}
                      className={`absolute -translate-x-1/2 -translate-y-1/2 z-20 w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-mono font-bold border-2 transition-transform ${
                        isActive ? 'scale-125 ring-2 ring-white' : 'hover:scale-110'
                      }`}
                      style={{
                        left: `${pair.refX * 100}%`,
                        top: `${pair.refY * 100}%`,
                        backgroundColor: '#090C10',
                        borderColor: color,
                        color,
                      }}
                      title={pair.label}
                    >
                      {idx + 1}
                    </button>
                  );
                })}

              {refTarget && (
                <div
                  className="absolute -translate-x-1/2 -translate-y-1/2 z-30 pointer-events-none"
                  style={{ left: `${refTarget.x * 100}%`, top: `${refTarget.y * 100}%` }}
                >
                  <div className="relative flex items-center justify-center">
                    <span className="absolute w-9 h-9 rounded-full border-2 border-red-500 animate-ping opacity-60" />
                    <span className="w-6 h-6 rounded-full border-2 border-red-400 bg-red-500/20 flex items-center justify-center">
                      <Crosshair className="w-3.5 h-3.5 text-red-400" />
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Candidate Field Image */}
            <div
              onClick={handleCandidateClick}
              className={`relative aspect-[4/3] rounded-lg overflow-hidden bg-[#090C10] border ${
                allowManualGtClick
                  ? 'border-amber-500/60 cursor-crosshair'
                  : 'border-slate-800'
              }`}
            >
              <img
                src={candidateImage}
                alt="Zdjęcie kandydata z terenu"
                className="w-full h-full object-contain transition-transform duration-200"
                style={{ transform: `rotate(${candRotation}deg)` }}
                referrerPolicy="no-referrer"
              />
              <div className="absolute top-2 left-2 z-20 bg-[#090C10]/85 px-2.5 py-1 rounded text-[11px] font-medium text-cyan-300 border border-slate-700">
                Kandydat terenowy{allowManualGtClick ? ' · Kliknij, aby ustawić GT' : ''}
              </div>

              {showVectors &&
                anchorPairs.map((pair, idx) => {
                  const color = ANCHOR_COLORS[idx % ANCHOR_COLORS.length];
                  const isActive = effectiveActiveId === pair.id;
                  return (
                    <button
                      key={`curr-${pair.id}`}
                      type="button"
                      onMouseEnter={() => setHoveredAnchorId(pair.id)}
                      onMouseLeave={() => setHoveredAnchorId(null)}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectAnchor?.(isActive ? null : pair.id);
                      }}
                      className={`absolute -translate-x-1/2 -translate-y-1/2 z-20 w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-mono font-bold border-2 transition-transform ${
                        isActive ? 'scale-125 ring-2 ring-white' : 'hover:scale-110'
                      }`}
                      style={{
                        left: `${pair.currX * 100}%`,
                        top: `${pair.currY * 100}%`,
                        backgroundColor: '#090C10',
                        borderColor: color,
                        color,
                      }}
                      title={pair.label}
                    >
                      {idx + 1}
                    </button>
                  );
                })}

              {/* Predicted Transferred Pinpoint Crosshair */}
              {currTarget && (
                <div
                  className="absolute -translate-x-1/2 -translate-y-1/2 z-30 pointer-events-none"
                  style={{ left: `${currTarget.x * 100}%`, top: `${currTarget.y * 100}%` }}
                >
                  <div className="relative flex items-center justify-center">
                    <span className="absolute w-11 h-11 rounded-full border-2 border-emerald-400 animate-ping opacity-55" />
                    <span className="w-7 h-7 rounded-full border-2 border-emerald-400 bg-emerald-500/20 flex items-center justify-center shadow-lg">
                      <Crosshair className="w-4 h-4 text-emerald-300" />
                    </span>
                    <span className="absolute top-8 whitespace-nowrap bg-[#090C10]/95 border border-emerald-500/70 px-1.5 py-0.5 rounded text-[10px] font-mono text-emerald-300">
                      CEL AI
                    </span>
                  </div>
                </div>
              )}

              {/* Ground Truth Marker */}
              {groundTruthPoint && (
                <div
                  className="absolute -translate-x-1/2 -translate-y-1/2 z-30 pointer-events-none"
                  style={{
                    left: `${groundTruthPoint.x * 100}%`,
                    top: `${groundTruthPoint.y * 100}%`,
                  }}
                >
                  <div className="relative flex items-center justify-center">
                    <span className="w-7 h-7 rounded-full border-2 border-amber-300 bg-amber-400/25 flex items-center justify-center">
                      <span className="w-2.5 h-2.5 rounded-full bg-amber-300" />
                    </span>
                    <span className="absolute -top-6 whitespace-nowrap bg-[#090C10]/95 border border-amber-400 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold text-amber-300">
                      GT
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Desktop SVG Vector Bridge connecting matched pairs between left & right image */}
            {showVectors && anchorPairs.length > 0 && (
              <svg
                className="hidden md:block absolute inset-0 w-full h-full pointer-events-none z-25"
                viewBox="0 0 1000 375"
                preserveAspectRatio="none"
              >
                {anchorPairs.map((pair, idx) => {
                  const color = ANCHOR_COLORS[idx % ANCHOR_COLORS.length];
                  const isActive = !effectiveActiveId || effectiveActiveId === pair.id;
                  const x1 = pair.refX * 492;
                  const y1 = pair.refY * 375;
                  const x2 = 508 + pair.currX * 492;
                  const y2 = pair.currY * 375;
                  return (
                    <line
                      key={`bridge-${pair.id}`}
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={color}
                      strokeWidth={effectiveActiveId === pair.id ? 2.5 : 1.4}
                      strokeDasharray={effectiveActiveId === pair.id ? undefined : '5 4'}
                      strokeOpacity={isActive ? 0.8 : 0.18}
                    />
                  );
                })}
              </svg>
            )}
          </div>

          {/* Anchor Legend Strip */}
          {anchorPairs.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {anchorPairs.map((pair, idx) => {
                const color = ANCHOR_COLORS[idx % ANCHOR_COLORS.length];
                const isActive = effectiveActiveId === pair.id;
                return (
                  <button
                    key={pair.id}
                    type="button"
                    onMouseEnter={() => setHoveredAnchorId(pair.id)}
                    onMouseLeave={() => setHoveredAnchorId(null)}
                    onClick={() => onSelectAnchor?.(isActive ? null : pair.id)}
                    className={`px-2.5 py-1 rounded border text-[11px] flex items-center gap-1.5 transition-colors ${
                      isActive
                        ? 'bg-[#161D26] border-white text-white'
                        : 'bg-[#090C10] border-slate-800 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    <span
                      className="w-4 h-4 rounded-full text-[10px] font-mono font-bold flex items-center justify-center text-slate-950 shrink-0"
                      style={{ backgroundColor: color }}
                    >
                      {idx + 1}
                    </span>
                    <span className="truncate max-w-[220px]">{pair.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* MODE 2: INTERACTIVE GHOST OVERLAY */}
      {mode === 'ghost' && (
        <div className="space-y-3">
          <div className="relative aspect-video max-h-[460px] w-full mx-auto rounded-lg overflow-hidden bg-[#090C10] border border-slate-800 select-none">
            <img
              src={candidateImage}
              alt="Kandydat terenowy (warstwa bazowa)"
              className="w-full h-full object-contain transition-transform duration-150"
              style={{ transform: `rotate(${candRotation}deg)` }}
              referrerPolicy="no-referrer"
            />
            <img
              src={referenceImage}
              alt="Wzorzec referencyjny (Ghost Overlay)"
              className="absolute inset-0 w-full h-full object-contain pointer-events-none"
              style={{
                opacity: ghostOpacity / 100,
                transform: `translate(${offsetX}px, ${offsetY}px) scale(${ghostScale / 100})`,
              }}
              referrerPolicy="no-referrer"
            />

            {currTarget && (
              <div
                className="absolute -translate-x-1/2 -translate-y-1/2 z-20 pointer-events-none"
                style={{ left: `${currTarget.x * 100}%`, top: `${currTarget.y * 100}%` }}
              >
                <span className="w-6 h-6 rounded-full border-2 border-emerald-400 bg-emerald-500/20 flex items-center justify-center">
                  <Crosshair className="w-3.5 h-3.5 text-emerald-300" />
                </span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-[#090C10] p-3 rounded-lg border border-slate-800 text-xs">
            <label className="flex flex-col gap-1 text-slate-300">
              <div className="flex justify-between">
                <span>Krycie Ghost</span>
                <span className="font-mono tabular-nums text-emerald-400">{ghostOpacity}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={ghostOpacity}
                onChange={(e) => setGhostOpacity(Number(e.target.value))}
                className="accent-emerald-500 cursor-pointer"
              />
            </label>

            <label className="flex flex-col gap-1 text-slate-300">
              <div className="flex justify-between">
                <span>Przesunięcie X</span>
                <span className="font-mono tabular-nums text-cyan-300">{offsetX}px</span>
              </div>
              <input
                type="range"
                min={-160}
                max={160}
                value={offsetX}
                onChange={(e) => setOffsetX(Number(e.target.value))}
                className="accent-cyan-500 cursor-pointer"
              />
            </label>

            <label className="flex flex-col gap-1 text-slate-300">
              <div className="flex justify-between">
                <span>Przesunięcie Y</span>
                <span className="font-mono tabular-nums text-cyan-300">{offsetY}px</span>
              </div>
              <input
                type="range"
                min={-160}
                max={160}
                value={offsetY}
                onChange={(e) => setOffsetY(Number(e.target.value))}
                className="accent-cyan-500 cursor-pointer"
              />
            </label>

            <div className="flex flex-col justify-between gap-1 text-slate-300">
              <div className="flex justify-between">
                <span>Skala wzorca</span>
                <span className="font-mono tabular-nums text-emerald-400">{ghostScale}%</span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={60}
                  max={160}
                  value={ghostScale}
                  onChange={(e) => setGhostScale(Number(e.target.value))}
                  className="flex-1 accent-emerald-500 cursor-pointer"
                />
                <button
                  type="button"
                  onClick={resetGhostTransform}
                  className="p-1 bg-[#161D26] hover:bg-slate-800 border border-slate-700 rounded text-slate-300"
                  title="Resetuj dopasowanie"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODE 3: SPLIT-SCREEN CURTAIN */}
      {mode === 'split' && (
        <div className="space-y-3">
          <div className="relative aspect-video max-h-[460px] w-full mx-auto rounded-lg overflow-hidden bg-[#090C10] border border-slate-800 select-none">
            <img
              src={candidateImage}
              alt="Kandydat terenowy"
              className="w-full h-full object-contain"
              style={{ transform: `rotate(${candRotation}deg)` }}
              referrerPolicy="no-referrer"
            />
            <div
              className="absolute inset-0 overflow-hidden"
              style={{ clipPath: `inset(0 ${100 - splitPercent}% 0 0)` }}
            >
              <img
                src={referenceImage}
                alt="Wzorzec referencyjny"
                className="w-full h-full object-contain"
                referrerPolicy="no-referrer"
              />
            </div>
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-emerald-400 pointer-events-none"
              style={{ left: `${splitPercent}%` }}
            >
              <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-emerald-500 text-slate-950 flex items-center justify-center font-bold text-xs shadow-lg">
                ↔
              </div>
            </div>
            <div className="absolute top-2.5 left-2.5 bg-[#090C10]/85 px-2.5 py-1 rounded text-[11px] text-emerald-300 font-medium border border-slate-700">
              Wzorzec
            </div>
            <div className="absolute top-2.5 right-2.5 bg-[#090C10]/85 px-2.5 py-1 rounded text-[11px] text-cyan-300 font-medium border border-slate-700">
              Kandydat
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-400">
            <span className="shrink-0">Wzorzec</span>
            <input
              type="range"
              min={0}
              max={100}
              value={splitPercent}
              onChange={(e) => setSplitPercent(Number(e.target.value))}
              className="flex-1 accent-emerald-500 cursor-pointer"
              aria-label="Suwak porównania kurtynowego"
            />
            <span className="shrink-0 font-mono tabular-nums text-emerald-400">{splitPercent}%</span>
          </div>
        </div>
      )}
    </div>
  );
};
