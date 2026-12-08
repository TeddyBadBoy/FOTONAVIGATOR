import React, { useMemo, useState } from 'react';
import { Radio, Satellite } from 'lucide-react';
import { Coordinates, TargetLocation } from '../types';

export type GnssConstellation = 'ALL' | 'GPS' | 'Galileo' | 'GLONASS' | 'BeiDou';

interface SatelliteObservation {
  id: string;
  constellation: Exclude<GnssConstellation, 'ALL'>;
  azimuthDeg: number;
  elevationDeg: number;
  snrDbHz: number;
  inFix: boolean;
}

interface GnssTelemetryPanelProps {
  target: TargetLocation;
  userPosition: Coordinates | null;
  simulationTick: number;
  isSimulating: boolean;
}

const CONSTELLATION_COLORS: Record<Exclude<GnssConstellation, 'ALL'>, { stroke: string; fill: string; bar: string }> = {
  GPS: { stroke: '#34D399', fill: '#10B981', bar: 'bg-emerald-500' },
  Galileo: { stroke: '#38BDF8', fill: '#0EA5E9', bar: 'bg-sky-500' },
  GLONASS: { stroke: '#FBBF24', fill: '#F59E0B', bar: 'bg-amber-400' },
  BeiDou: { stroke: '#C084FC', fill: '#A855F7', bar: 'bg-purple-400' },
};

const BASE_SATELLITES: Array<{
  id: string;
  constellation: Exclude<GnssConstellation, 'ALL'>;
  baseAz: number;
  baseEl: number;
  driftSpeed: number;
}> = [
  { id: 'G04', constellation: 'GPS', baseAz: 28, baseEl: 68, driftSpeed: 0.9 },
  { id: 'G12', constellation: 'GPS', baseAz: 142, baseEl: 54, driftSpeed: -0.7 },
  { id: 'G21', constellation: 'GPS', baseAz: 248, baseEl: 34, driftSpeed: 1.1 },
  { id: 'G29', constellation: 'GPS', baseAz: 318, baseEl: 19, driftSpeed: 0.6 },
  { id: 'E03', constellation: 'Galileo', baseAz: 72, baseEl: 76, driftSpeed: -0.5 },
  { id: 'E11', constellation: 'Galileo', baseAz: 196, baseEl: 46, driftSpeed: 0.8 },
  { id: 'E24', constellation: 'Galileo', baseAz: 294, baseEl: 28, driftSpeed: -0.6 },
  { id: 'R07', constellation: 'GLONASS', baseAz: 112, baseEl: 62, driftSpeed: 0.7 },
  { id: 'R15', constellation: 'GLONASS', baseAz: 222, baseEl: 41, driftSpeed: -0.9 },
  { id: 'R23', constellation: 'GLONASS', baseAz: 346, baseEl: 22, driftSpeed: 0.5 },
  { id: 'C08', constellation: 'BeiDou', baseAz: 52, baseEl: 49, driftSpeed: -0.4 },
  { id: 'C19', constellation: 'BeiDou', baseAz: 168, baseEl: 31, driftSpeed: 0.8 },
  { id: 'C32', constellation: 'BeiDou', baseAz: 274, baseEl: 15, driftSpeed: -0.7 },
];

function computeSatellites(
  lat: number,
  lng: number,
  phase: number,
  accuracyMeters?: number
): SatelliteObservation[] {
  const geoOffset = ((Math.abs(lat) * 7.3 + Math.abs(lng) * 5.1) % 360);
  const accPenalty =
    accuracyMeters !== undefined && Number.isFinite(accuracyMeters)
      ? Math.max(0, Math.min(14, (accuracyMeters - 4) * 0.45))
      : 2;

  return BASE_SATELLITES.map((sat, idx) => {
    const az = (sat.baseAz + geoOffset * 0.35 + phase * sat.driftSpeed * 1.4 + 360) % 360;
    const elWave = Math.sin((phase * 0.08) + idx * 1.3) * 5.5;
    const el = Math.max(8, Math.min(86, sat.baseEl + elWave));

    // Higher elevation -> stronger carrier-to-noise density (dB-Hz), modulated smoothly
    const rawSnr =
      18 +
      (el / 90) * 26 +
      Math.cos(phase * 0.12 + idx * 0.9) * 2.4 -
      accPenalty;
    const snrDbHz = Math.round(Math.max(12, Math.min(48, rawSnr)));
    const inFix = el >= 18 && snrDbHz >= 24;

    return {
      id: sat.id,
      constellation: sat.constellation,
      azimuthDeg: Math.round(az),
      elevationDeg: Math.round(el),
      snrDbHz,
      inFix,
    };
  });
}

export const GnssTelemetryPanel: React.FC<GnssTelemetryPanelProps> = ({
  target,
  userPosition,
  simulationTick,
  isSimulating,
}) => {
  const [filter, setFilter] = useState<GnssConstellation>('ALL');
  const [selectedSatId, setSelectedSatId] = useState<string | null>(null);

  const refLat = userPosition?.lat ?? target.lat;
  const refLng = userPosition?.lng ?? target.lng;

  const satellites = useMemo(
    () => computeSatellites(refLat, refLng, simulationTick, userPosition?.accuracy),
    [refLat, refLng, simulationTick, userPosition?.accuracy]
  );

  const filtered = useMemo(
    () => (filter === 'ALL' ? satellites : satellites.filter((s) => s.constellation === filter)),
    [satellites, filter]
  );

  const inFixCount = filtered.filter((s) => s.inFix).length;
  const avgSnr =
    filtered.length > 0
      ? Math.round(filtered.reduce((acc, s) => acc + s.snrDbHz, 0) / filtered.length)
      : 0;
  const estimatedHdop =
    userPosition?.accuracy !== undefined
      ? Math.max(0.6, Math.min(5.5, userPosition.accuracy / 4.2)).toFixed(1)
      : inFixCount >= 8
      ? '0.9'
      : '1.4';

  const selectedSat = filtered.find((s) => s.id === selectedSatId) || null;

  const filterTabs: Array<{ id: GnssConstellation; label: string }> = [
    { id: 'ALL', label: 'Wszystkie' },
    { id: 'GPS', label: 'GPS' },
    { id: 'Galileo', label: 'Galileo' },
    { id: 'GLONASS', label: 'GLONASS' },
    { id: 'BeiDou', label: 'BeiDou' },
  ];

  // Polar Skyplot math: center (100, 100), radius 82 (0° horizon -> r=82, 90° zenith -> r=0)
  const cx = 100;
  const cy = 100;
  const maxR = 80;

  return (
    <div className="rounded-lg border border-slate-800 bg-[#0D1117] p-3.5 space-y-3">
      {/* Header & Constellation Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Satellite className="w-4 h-4 text-emerald-400" />
          <span className="text-xs font-semibold text-slate-100">
            Telemetria GNSS (Skyplot &amp; SNR)
          </span>
        </div>

        <span className="text-[11px] font-mono tabular-nums text-slate-400">
          {inFixCount}/{filtered.length} w użyciu · HDOP {estimatedHdop} · śr. {avgSnr} dB-Hz
        </span>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap gap-1">
        {filterTabs.map((tab) => {
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`min-h-[30px] px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                active
                  ? 'bg-emerald-500/15 border-emerald-500/60 text-emerald-300'
                  : 'bg-[#090C10] border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Skyplot + SNR Bar Chart */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
        {/* SVG Skyplot */}
        <div className="sm:col-span-5 flex flex-col items-center">
          <svg
            viewBox="0 0 200 200"
            className="w-44 h-44 sm:w-48 sm:h-48"
            role="img"
            aria-label="Wykres biegunowy Skyplot widocznych satelitów GNSS"
          >
            {/* Concentric elevation rings: 0°, 30°, 60° */}
            <circle cx={cx} cy={cy} r={maxR} fill="#090C10" stroke="#334155" strokeWidth="1" />
            <circle cx={cx} cy={cy} r={(maxR * 2) / 3} fill="none" stroke="#1E293B" strokeWidth="1" strokeDasharray="3 3" />
            <circle cx={cx} cy={cy} r={maxR / 3} fill="none" stroke="#1E293B" strokeWidth="1" strokeDasharray="3 3" />

            {/* Crosshairs */}
            <line x1={cx} y1={cy - maxR} x2={cx} y2={cy + maxR} stroke="#1E293B" strokeWidth="1" />
            <line x1={cx - maxR} y1={cy} x2={cx + maxR} y2={cy} stroke="#1E293B" strokeWidth="1" />

            {/* Cardinal labels */}
            <text x={cx} y="14" textAnchor="middle" className="fill-red-400 text-[10px] font-mono font-bold">
              N
            </text>
            <text x={cx} y="195" textAnchor="middle" className="fill-slate-500 text-[10px] font-mono">
              S
            </text>
            <text x="191" y={cy + 3} textAnchor="middle" className="fill-slate-500 text-[10px] font-mono">
              E
            </text>
            <text x="9" y={cy + 3} textAnchor="middle" className="fill-slate-500 text-[10px] font-mono">
              W
            </text>

            {/* Satellite Dots */}
            {filtered.map((sat) => {
              const r = ((90 - sat.elevationDeg) / 90) * maxR;
              const rad = ((sat.azimuthDeg - 90) * Math.PI) / 180;
              const x = cx + r * Math.cos(rad);
              const y = cy + r * Math.sin(rad);
              const palette = CONSTELLATION_COLORS[sat.constellation];
              const isSelected = selectedSatId === sat.id;

              return (
                <g
                  key={sat.id}
                  onClick={() => setSelectedSatId(isSelected ? null : sat.id)}
                  className="cursor-pointer"
                >
                  {isSelected && (
                    <circle
                      cx={x}
                      cy={y}
                      r="9"
                      fill="none"
                      stroke="#FFFFFF"
                      strokeWidth="1.2"
                      strokeOpacity="0.85"
                    />
                  )}
                  <circle
                    cx={x}
                    cy={y}
                    r={sat.inFix ? 4.5 : 3.5}
                    fill={sat.inFix ? palette.fill : '#090C10'}
                    stroke={palette.stroke}
                    strokeWidth="1.5"
                  />
                  <text
                    x={x + 6}
                    y={y - 4}
                    className="fill-slate-300 text-[8px] font-mono"
                  >
                    {sat.id}
                  </text>
                </g>
              );
            })}
          </svg>

          {selectedSat && (
            <div className="text-[11px] font-mono tabular-nums text-slate-300 text-center">
              {selectedSat.id} ({selectedSat.constellation}) · Az {selectedSat.azimuthDeg}° · El{' '}
              {selectedSat.elevationDeg}° · {selectedSat.snrDbHz} dB-Hz
            </div>
          )}
        </div>

        {/* SNR dB-Hz Bar Chart */}
        <div className="sm:col-span-7 space-y-2">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span className="flex items-center gap-1">
              <Radio className="w-3.5 h-3.5 text-cyan-400" />
              <span>Siła sygnału SNR (dB-Hz)</span>
            </span>
            <span className="font-mono text-[10px] text-slate-500">0 — 50 dB-Hz</span>
          </div>

          <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
            {filtered.map((sat) => {
              const palette = CONSTELLATION_COLORS[sat.constellation];
              const widthPct = Math.min(100, Math.round((sat.snrDbHz / 50) * 100));
              const isSelected = selectedSatId === sat.id;

              return (
                <button
                  key={sat.id}
                  type="button"
                  onClick={() => setSelectedSatId(isSelected ? null : sat.id)}
                  className={`w-full flex items-center gap-2 text-left rounded px-1.5 py-0.5 transition-colors ${
                    isSelected ? 'bg-slate-800/80' : 'hover:bg-slate-800/40'
                  }`}
                >
                  <span className="w-8 font-mono tabular-nums text-[11px] font-semibold text-slate-200 shrink-0">
                    {sat.id}
                  </span>
                  <div className="flex-1 h-2 bg-slate-900 rounded-full overflow-hidden border border-slate-800">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        sat.inFix ? palette.bar : 'bg-slate-600'
                      }`}
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                  <span className="w-14 text-right font-mono tabular-nums text-[11px] text-slate-300 shrink-0">
                    {sat.snrDbHz} dB
                  </span>
                  <span className="w-9 text-right font-mono tabular-nums text-[10px] text-slate-500 shrink-0">
                    {sat.elevationDeg}°
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Legend & Note */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80 text-[10px] text-slate-500">
        <div className="flex flex-wrap items-center gap-3">
          {(['GPS', 'Galileo', 'GLONASS', 'BeiDou'] as const).map((name) => (
            <span key={name} className="inline-flex items-center gap-1 text-slate-400">
              <span
                className={`w-2 h-2 rounded-full ${CONSTELLATION_COLORS[name].bar}`}
              />
              <span>{name}</span>
            </span>
          ))}
        </div>
        <span>
          {isSimulating
            ? 'Profil symulacji efemeryd GNSS'
            : 'Szacowany profil konstelacji (API przeglądarki nie udostępnia surowego NMEA)'}
        </span>
      </div>
    </div>
  );
};
