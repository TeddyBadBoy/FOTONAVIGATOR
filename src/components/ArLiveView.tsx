import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  ExternalLink,
  Navigation2,
} from 'lucide-react';
import { Coordinates, TargetLocation } from '../types';
import { bearingToCardinal, formatDistance, formatWalkingEta } from '../utils/geo';

interface ArLiveViewProps {
  target: TargetLocation;
  userPosition: Coordinates | null;
  targetBearing: number | null;
  deviceHeading: number | null;
  distance: number | null;
  isSimulating: boolean;
}

const FOV_DEGREES = 72;

function getSignedDelta(targetDeg: number, headingDeg: number): number {
  return ((targetDeg - headingDeg + 540) % 360) - 180;
}

function getCardinalLabel(deg: number): string {
  const norm = ((deg % 360) + 360) % 360;
  const labels: Record<number, string> = {
    0: 'N',
    45: 'NE',
    90: 'E',
    135: 'SE',
    180: 'S',
    225: 'SW',
    270: 'W',
    315: 'NW',
  };
  return labels[norm] ?? `${norm}°`;
}

export const ArLiveView: React.FC<ArLiveViewProps> = ({
  target,
  userPosition,
  targetBearing,
  deviceHeading,
  distance,
  isSimulating,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraWanted, setCameraWanted] = useState(true);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraFallbackReason, setCameraFallbackReason] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const stopStream = () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
      setCameraActive(false);
    };

    if (!cameraWanted) {
      stopStream();
      setCameraFallbackReason('Podgląd kamery wyłączony — aktywny tryb taktyczny HUD.');
      return () => {
        stopStream();
      };
    }

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      setCameraActive(false);
      setCameraFallbackReason('Brak dostępu do tylnej kamery — aktywny tryb zastępczy HUD.');
      return () => {
        stopStream();
      };
    }

    const startCamera = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        setCameraActive(true);
        setCameraFallbackReason(null);
      } catch {
        if (!cancelled) {
          setCameraActive(false);
          setCameraFallbackReason(
            'Kamera niedostępna lub brak uprawnień — aktywny tryb zastępczy HUD.'
          );
        }
      }
    };

    startCamera();

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [cameraWanted]);

  const effectiveHeading = deviceHeading ?? 0;
  const signedDelta =
    targetBearing !== null ? getSignedDelta(targetBearing, effectiveHeading) : null;
  const halfFov = FOV_DEGREES / 2;

  const isInFov = signedDelta !== null && Math.abs(signedDelta) <= halfFov;
  const isLocked = signedDelta !== null && Math.abs(signedDelta) <= 8;
  const isAtTarget = distance !== null && distance <= 5;
  const markerLeftPercent =
    signedDelta !== null
      ? Math.max(8, Math.min(92, 50 + (signedDelta / halfFov) * 44))
      : 50;

  // Build scrolling horizontal compass tape ticks around current heading (-45° .. +45°)
  const tapeTicks: Array<{ deg: number; offsetPercent: number; isMajor: boolean; label: string }> =
    [];
  const baseStep = Math.floor(effectiveHeading / 15) * 15;
  for (let offset = -60; offset <= 60; offset += 15) {
    const tickDeg = ((baseStep + offset) % 360 + 360) % 360;
    const diff = getSignedDelta(tickDeg, effectiveHeading);
    if (Math.abs(diff) <= 45) {
      tapeTicks.push({
        deg: tickDeg,
        offsetPercent: 50 + (diff / 45) * 48,
        isMajor: tickDeg % 45 === 0,
        label: getCardinalLabel(tickDeg),
      });
    }
  }

  const googleMapsWalkUrl = `https://www.google.com/maps/dir/?api=1&destination=${target.lat},${target.lng}&travelmode=walking`;

  return (
    <div className="space-y-3">
      {/* AR Viewport */}
      <div className="relative h-72 sm:h-80 w-full rounded-lg overflow-hidden border border-slate-800 bg-[#06090D] select-none">
        {/* Live Rear Camera Feed */}
        <video
          ref={videoRef}
          playsInline
          muted
          className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ${
            cameraActive ? 'opacity-80' : 'opacity-0 pointer-events-none'
          }`}
        />

        {/* Tactical HUD Fallback Backdrop when Camera Unavailable */}
        {!cameraActive && (
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_38%,rgba(16,185,129,0.16),rgba(6,9,13,0.96)_72%)]">
            {/* Perspective horizon & ground grid */}
            <svg
              viewBox="0 0 400 260"
              preserveAspectRatio="none"
              className="w-full h-full opacity-45"
              aria-hidden="true"
            >
              <line x1="0" y1="130" x2="400" y2="130" stroke="#10B981" strokeWidth="0.7" strokeDasharray="4 4" />
              {[150, 175, 205, 240].map((y) => (
                <line key={y} x1="0" y1={y} x2="400" y2={y} stroke="#1E293B" strokeWidth="0.8" />
              ))}
              {[-180, -110, -55, 0, 55, 110, 180].map((dx) => (
                <line
                  key={dx}
                  x1={200 + dx * 0.25}
                  y1="130"
                  x2={200 + dx * 1.45}
                  y2="260"
                  stroke="#1E293B"
                  strokeWidth="0.8"
                />
              ))}
            </svg>
          </div>
        )}

        {/* Top Horizontal Compass Tape */}
        <div className="absolute top-0 inset-x-0 h-11 bg-[#090C10]/85 border-b border-slate-800/90 backdrop-blur-sm overflow-hidden">
          {tapeTicks.map((tick) => (
            <div
              key={`${tick.deg}-${tick.offsetPercent.toFixed(1)}`}
              style={{ left: `${tick.offsetPercent}%` }}
              className="absolute top-0 bottom-0 -translate-x-1/2 flex flex-col items-center justify-end pb-1.5 pointer-events-none"
            >
              <span
                className={`font-mono tabular-nums leading-none mb-1 ${
                  tick.deg === 0
                    ? 'text-[11px] font-bold text-red-400'
                    : tick.isMajor
                    ? 'text-[11px] font-semibold text-emerald-300'
                    : 'text-[9px] text-slate-500'
                }`}
              >
                {tick.label}
              </span>
              <span
                className={`w-px ${tick.isMajor ? 'h-2 bg-emerald-400/80' : 'h-1.5 bg-slate-600'}`}
              />
            </div>
          ))}

          {/* Target Bearing Tick on Compass Tape */}
          {signedDelta !== null && Math.abs(signedDelta) <= 45 && (
            <div
              style={{ left: `${50 + (signedDelta / 45) * 48}%` }}
              className="absolute bottom-0 -translate-x-1/2 pointer-events-none"
            >
              <div className="w-2.5 h-2.5 bg-amber-400 rotate-45 translate-y-1 border border-slate-950" />
            </div>
          )}

          {/* Center Heading Caret */}
          <div className="absolute top-0 bottom-0 left-1/2 -translate-x-1/2 flex flex-col items-center pointer-events-none">
            <div className="px-1.5 py-0.5 bg-emerald-500 text-slate-950 font-mono tabular-nums text-[10px] font-bold rounded-b">
              {Math.round(effectiveHeading)}° {bearingToCardinal(effectiveHeading)}
            </div>
          </div>
        </div>

        {/* Center Reticle Crosshair */}
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div
            className={`w-10 h-10 rounded-full border transition-colors ${
              isLocked
                ? 'border-emerald-400/90 shadow-[0_0_16px_rgba(16,185,129,0.4)]'
                : 'border-slate-500/40'
            } flex items-center justify-center`}
          >
            <div className="w-1.5 h-1.5 rounded-full bg-emerald-400/80" />
          </div>
        </div>

        {/* Floating AR Target Pin (in-FOV) OR Off-Screen Steering Arrows */}
        {targetBearing !== null && signedDelta !== null ? (
          isInFov ? (
            <div
              style={{ left: `${markerLeftPercent}%` }}
              className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 transition-all duration-200 ease-out pointer-events-none"
            >
              <div className="flex flex-col items-center">
                <div
                  className={`px-2.5 py-1.5 rounded-lg border backdrop-blur-md shadow-lg text-center min-w-[112px] ${
                    isAtTarget
                      ? 'bg-emerald-950/90 border-emerald-400 text-emerald-200'
                      : isLocked
                      ? 'bg-[#090C10]/90 border-emerald-400 text-emerald-200'
                      : 'bg-[#090C10]/85 border-amber-400/80 text-amber-200'
                  }`}
                >
                  <div className="text-[10px] uppercase tracking-wider text-slate-400 truncate max-w-[130px]">
                    {target.name}
                  </div>
                  <div className="text-base font-mono tabular-nums font-bold leading-tight">
                    {formatDistance(distance)}
                  </div>
                  <div className="text-[10px] font-mono tabular-nums text-slate-300">
                    {Math.round(targetBearing)}° ({bearingToCardinal(targetBearing)})
                  </div>
                </div>
                <div className="w-px h-7 bg-gradient-to-b from-emerald-400 to-transparent" />
                <div className="w-4 h-4 rounded-full border-2 border-emerald-400 bg-emerald-400/25 flex items-center justify-center">
                  <div className="w-1.5 h-1.5 rounded-full bg-emerald-300" />
                </div>
              </div>
            </div>
          ) : signedDelta < 0 ? (
            <div className="absolute left-3 top-1/2 -translate-y-1/2 flex items-center gap-1.5 bg-[#090C10]/90 border border-amber-500/70 rounded-lg px-2.5 py-2 text-amber-200 backdrop-blur-sm">
              <ChevronLeft className="w-5 h-5 text-amber-400 animate-pulse" />
              <div className="text-left leading-tight">
                <div className="text-[10px] uppercase tracking-wider text-amber-300 font-semibold">
                  Obróć w lewo
                </div>
                <div className="text-xs font-mono tabular-nums text-slate-200">
                  {Math.round(Math.abs(signedDelta))}° · {formatDistance(distance)}
                </div>
              </div>
            </div>
          ) : (
            <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1.5 bg-[#090C10]/90 border border-amber-500/70 rounded-lg px-2.5 py-2 text-amber-200 backdrop-blur-sm">
              <div className="text-right leading-tight">
                <div className="text-[10px] uppercase tracking-wider text-amber-300 font-semibold">
                  Obróć w prawo
                </div>
                <div className="text-xs font-mono tabular-nums text-slate-200">
                  {Math.round(Math.abs(signedDelta))}° · {formatDistance(distance)}
                </div>
              </div>
              <ChevronRight className="w-5 h-5 text-amber-400 animate-pulse" />
            </div>
          )
        ) : (
          <div className="absolute inset-x-4 bottom-12 text-center">
            <span className="inline-flex items-center gap-1.5 bg-[#090C10]/90 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-300">
              <Crosshair className="w-3.5 h-3.5 text-emerald-400" />
              <span>Uruchom GPS lub tryb Symulacja, aby zablokować znacznik AR na celu.</span>
            </span>
          </div>
        )}

        {/* Bottom HUD Bar */}
        <div className="absolute bottom-2.5 inset-x-2.5 flex items-center justify-between gap-2">
          <div className="bg-[#090C10]/85 border border-slate-800 rounded-md px-2.5 py-1 text-[11px] text-slate-300 font-mono tabular-nums flex items-center gap-2 truncate">
            <Navigation2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>
              {distance !== null
                ? `${formatDistance(distance)} · ${formatWalkingEta(distance)}`
                : 'Brak dystansu'}
            </span>
            {isSimulating && <span className="text-cyan-300">· SYM</span>}
          </div>

          <button
            type="button"
            onClick={() => setCameraWanted((prev) => !prev)}
            className="min-h-[32px] px-2.5 py-1 rounded-md bg-[#090C10]/90 hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 flex items-center gap-1.5 transition-colors shrink-0"
            title={cameraWanted ? 'Przełącz na tryb HUD bez kamery' : 'Włącz tylną kamerę AR'}
          >
            {cameraActive ? (
              <>
                <CameraOff className="w-3.5 h-3.5 text-slate-400" />
                <span>Tryb HUD</span>
              </>
            ) : (
              <>
                <Camera className="w-3.5 h-3.5 text-emerald-400" />
                <span>Kamera</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Camera fallback hint (subtle, non-intrusive) */}
      {cameraFallbackReason && !cameraActive && (
        <p className="text-[11px] text-slate-400">{cameraFallbackReason}</p>
      )}

      {/* Action Footer: Open Walking Navigation in Google Maps */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <div className="text-xs text-slate-400 font-mono tabular-nums">
          {userPosition
            ? `Namiar: ${targetBearing !== null ? `${Math.round(targetBearing)}° (${bearingToCardinal(targetBearing)})` : '---'}`
            : 'Brak bieżącej pozycji GPS'}
        </div>
        <a
          href={googleMapsWalkUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[40px] px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-semibold text-xs flex items-center gap-1.5 transition-colors"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          <span>Nawigacja piesza Google Maps</span>
        </a>
      </div>
    </div>
  );
};
