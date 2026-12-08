import React, { useEffect, useState, useRef } from 'react';
import {
  Navigation2,
  AlertCircle,
  Play,
  Square,
  MapPin,
  Gauge,
  BookmarkPlus,
  Compass,
  Camera,
  Satellite,
  Sliders,
  Activity,
  Copy,
  Check,
  Cpu,
  Globe,
  WifiOff,
  Tag,
} from 'lucide-react';
import { AiModelPreference, Coordinates, TargetLocation } from '../types';
import {
  GeodeticFormat,
  bearingToCardinal,
  calculateBearingDeg,
  calculateDistanceMeters,
  formatCoordinatesBySystem,
  formatDistance,
  formatWalkingEta,
} from '../utils/geo';
import { appendMissionLog } from '../utils/missionLog';
import { ArLiveView } from './ArLiveView';
import { GnssTelemetryPanel } from './GnssTelemetryPanel';
import { TacticalGoogleMap } from './TacticalGoogleMap';

type Module3Tab = 'compass' | 'ar' | 'satellites' | 'config';

const GOOGLE_MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';

const GEODETIC_FORMATS: Array<{ id: GeodeticFormat; label: string; desc: string }> = [
  { id: 'WGS84', label: 'WGS84', desc: 'Stopnie dziesiętne (DD)' },
  { id: 'DMS', label: 'DMS', desc: 'Stopnie, minuty, sekundy' },
  { id: 'UTM', label: 'UTM', desc: 'Siatka metryczna strefowa' },
  { id: 'MGRS', label: 'MGRS', desc: 'Siatka wojskowa NATO' },
];

const AI_MODEL_OPTIONS: Array<{
  id: AiModelPreference;
  label: string;
  tag: string;
  description: string;
}> = [
  {
    id: 'auto',
    label: 'Auto (Flash Lite → Hydrogen)',
    tag: 'Zalecany',
    description: 'Szybki start na Gemini 3.1 Flash Lite z automatycznym failoverem do Gemini 4 Hydrogen.',
  },
  {
    id: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash Lite',
    tag: 'Szybki',
    description: 'Najniższe opóźnienie dla OCR stempli GPS, triage paczki zdjęć i szybkiego rozpoznania.',
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    tag: 'Precyzyjny',
    description: 'Pogłębiona analiza niezmienników strukturalnych dzień/noc i przenoszenia punktu (Pinpoint Transfer).',
  },
  {
    id: 'offline',
    label: 'Tryb lokalny / Offline',
    tag: 'Bez chmury',
    description: 'Wyłącza zapytania do chmury AI. Działają lokalnie: EXIF/XMP, Plus Code, kompas, AR, chronolokacja i GNSS.',
  },
];

interface CompassHUDProps {
  target: TargetLocation;
  userPosition: Coordinates | null;
  onPositionUpdate: (pos: Coordinates | null) => void;
  aiModelPreference: AiModelPreference;
  onAiModelPreferenceChange: (pref: AiModelPreference) => void;
}

export const CompassHUD: React.FC<CompassHUDProps> = ({
  target,
  userPosition,
  onPositionUpdate,
  aiModelPreference,
  onAiModelPreferenceChange,
}) => {
  const [activeTab, setActiveTab] = useState<Module3Tab>('compass');
  const [isTracking, setIsTracking] = useState(false);
  const [isSimulating, setIsSimulating] = useState(false);
  const [simulationTick, setSimulationTick] = useState(0);
  const [deviceHeading, setDeviceHeading] = useState<number | null>(null);
  const [unwrappedRelativeAngle, setUnwrappedRelativeAngle] = useState<number>(0);
  const [geodeticFormat, setGeodeticFormat] = useState<GeodeticFormat>('WGS84');
  const [showSatelliteLabels, setShowSatelliteLabels] = useState(true);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [savedCheckpointFeedback, setSavedCheckpointFeedback] = useState(false);
  const [copiedTargetCoord, setCopiedTargetCoord] = useState(false);

  const watchIdRef = useRef<number | null>(null);
  const loggedMilestonesRef = useRef<{ close?: boolean; atTarget?: boolean }>({});
  const lastUnwrappedAngleRef = useRef<number>(0);
  const simStepRef = useRef<number>(0);

  useEffect(() => {
    loggedMilestonesRef.current = {};
  }, [target.id, target.lat, target.lng]);

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, []);

  // Animated Simulation Loop: smoothly moves operator toward target + sweeps compass heading for Kompas, AR, Satelity, and GNSS
  useEffect(() => {
    if (!isSimulating) return;

    const metersPerDegLat = 111320;
    const metersPerDegLng = Math.max(1000, 111320 * Math.cos((target.lat * Math.PI) / 180));

    const emitSimulatedFrame = () => {
      const step = simStepRef.current;
      simStepRef.current += 1;
      setSimulationTick((t) => t + 1);

      // Smoothly approach from ~44 m down to ~3.8 m and gently orbit in the 4 m verification zone
      const progress = Math.min(1, step / 45);
      const radiusMeters = 44 - progress * 40.2 + Math.sin(step * 0.18) * 0.6;
      const approachAzRad = ((215 + Math.sin(step * 0.06) * 28) * Math.PI) / 180;

      const dNorth = radiusMeters * Math.cos(approachAzRad);
      const dEast = radiusMeters * Math.sin(approachAzRad);
      const simLat = target.lat + dNorth / metersPerDegLat;
      const simLng = target.lng + dEast / metersPerDegLng;

      const bearingToTarget = calculateBearingDeg(simLat, simLng, target.lat, target.lng);
      // Sweep heading smoothly around target bearing (-52° .. +52°) so AR steering arrows & floating marker both demonstrate live
      const sweepOffset = Math.sin(step * 0.14) * 52;
      const heading = ((bearingToTarget + sweepOffset) % 360 + 360) % 360;

      onPositionUpdate({
        lat: simLat,
        lng: simLng,
        accuracy: Number((2.6 + Math.abs(Math.sin(step * 0.11)) * 1.4).toFixed(1)),
        altitude: target.altitude ?? 108,
        speed: progress < 1 ? 1.3 : 0.2,
        heading: Math.round(heading),
        timestamp: Date.now(),
      });
      setDeviceHeading(Math.round(heading));
    };

    emitSimulatedFrame();
    const intervalId = window.setInterval(emitSimulatedFrame, 300);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [isSimulating, target.lat, target.lng, target.altitude, onPositionUpdate]);

  const distance = userPosition
    ? calculateDistanceMeters(userPosition.lat, userPosition.lng, target.lat, target.lng)
    : null;

  const targetBearing = userPosition
    ? calculateBearingDeg(userPosition.lat, userPosition.lng, target.lat, target.lng)
    : null;

  const rawRelativeAngle =
    targetBearing !== null ? (targetBearing - (deviceHeading ?? 0) + 360) % 360 : 0;

  // Unwrap compass angle so crossing 359° <-> 1° takes the shortest path instead of spinning 358°
  useEffect(() => {
    const prev = lastUnwrappedAngleRef.current;
    const prevMod = ((prev % 360) + 360) % 360;
    let delta = rawRelativeAngle - prevMod;
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;
    const next = prev + delta;
    lastUnwrappedAngleRef.current = next;
    setUnwrappedRelativeAngle(next);
  }, [rawRelativeAngle]);

  const isClose = distance !== null && distance <= 15;
  const isAtTarget = distance !== null && distance <= 5;

  // Auto-log proximity milestones (skip spam if purely simulating unless reached)
  useEffect(() => {
    if (!userPosition || distance === null || isSimulating) return;

    if (isAtTarget && !loggedMilestonesRef.current.atTarget) {
      loggedMilestonesRef.current.atTarget = true;
      loggedMilestonesRef.current.close = true;
      appendMissionLog({
        type: 'proximity_alert',
        title: `Wejście w strefę 5 metrów celu [${formatDistance(distance)}]`,
        details: `Osiągnięto bezpośrednie otoczenie celu: ${target.name}. Uruchom weryfikację wizyjną ostatnich 5 metrów.`,
        targetName: target.name,
        targetDistanceMeters: distance,
        coordinates: {
          lat: userPosition.lat,
          lng: userPosition.lng,
          accuracy: userPosition.accuracy || undefined,
        },
      });
    } else if (isClose && !loggedMilestonesRef.current.close) {
      loggedMilestonesRef.current.close = true;
      appendMissionLog({
        type: 'proximity_alert',
        title: `Zbliżenie do celu (<15 m) [${formatDistance(distance)}]`,
        details: `Podejście do celu ${target.name}. Azymut: ${
          targetBearing !== null ? `${Math.round(targetBearing)}°` : '---'
        }.`,
        targetName: target.name,
        targetDistanceMeters: distance,
        coordinates: {
          lat: userPosition.lat,
          lng: userPosition.lng,
          accuracy: userPosition.accuracy || undefined,
        },
      });
    }
  }, [distance, isAtTarget, isClose, target, userPosition, targetBearing, isSimulating]);

  // Listen to deviceorientationabsolute (Android true north) and deviceorientation (iOS / fallback)
  useEffect(() => {
    if (!isTracking || isSimulating) return;

    let receivedAbsolute = false;

    const handleOrientation = (e: DeviceOrientationEvent, isAbsoluteEvent: boolean) => {
      if (!isAbsoluteEvent && receivedAbsolute) return;
      if (isAbsoluteEvent) receivedAbsolute = true;

      let heading: number | null = null;
      if (typeof (e as any).webkitCompassHeading === 'number') {
        heading = (e as any).webkitCompassHeading;
      } else if (e.alpha !== null) {
        heading = (360 - e.alpha) % 360;
      }

      if (heading !== null && !Number.isNaN(heading)) {
        setDeviceHeading(Math.round(((heading % 360) + 360) % 360));
      }
    };

    const absListener = (e: Event) => handleOrientation(e as DeviceOrientationEvent, true);
    const stdListener = (e: DeviceOrientationEvent) => handleOrientation(e, false);

    if (window.DeviceOrientationEvent) {
      window.addEventListener('deviceorientationabsolute', absListener, true);
      window.addEventListener('deviceorientation', stdListener, true);
    }

    return () => {
      window.removeEventListener('deviceorientationabsolute', absListener, true);
      window.removeEventListener('deviceorientation', stdListener, true);
    };
  }, [isTracking, isSimulating]);

  const requestCompassPermission = async () => {
    if (
      typeof DeviceOrientationEvent !== 'undefined' &&
      typeof (DeviceOrientationEvent as any).requestPermission === 'function'
    ) {
      try {
        await (DeviceOrientationEvent as any).requestPermission();
      } catch (err) {
        console.warn('Sensor permission error:', err);
      }
    }
  };

  const startTracking = () => {
    setGpsError(null);
    setIsSimulating(false);
    requestCompassPermission();

    if (!navigator.geolocation) {
      setGpsError('Twoje urządzenie lub przeglądarka nie obsługuje GPS.');
      return;
    }

    setIsTracking(true);

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        onPositionUpdate({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          altitude: pos.coords.altitude,
          speed: pos.coords.speed,
          heading: pos.coords.heading,
          timestamp: pos.timestamp,
        });
      },
      (err) => {
        console.error('GPS error:', err);
        setGpsError(`Błąd GPS: ${err.message || 'Brak uprawnień lub słaby sygnał'}`);
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 1000,
      }
    );
  };

  const stopTracking = () => {
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setIsTracking(false);
    setIsSimulating(false);
  };

  const toggleSimulation = () => {
    if (isSimulating) {
      setIsSimulating(false);
      return;
    }
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setIsTracking(false);
    setGpsError(null);
    simStepRef.current = 0;
    setIsSimulating(true);
  };

  const handleSaveCheckpoint = () => {
    if (userPosition) {
      appendMissionLog({
        type: 'gps_checkpoint',
        title: `Punkt kontrolny GPS [${formatCoordinatesBySystem(userPosition.lat, userPosition.lng, geodeticFormat)}]`,
        details: `Dystans do ${target.name}: ${formatDistance(distance)}. Azymut: ${
          targetBearing !== null
            ? `${Math.round(targetBearing)}° (${bearingToCardinal(targetBearing)})`
            : '---'
        }. Dokładność: ±${Math.round(userPosition.accuracy || 0)} m.${isSimulating ? ' (Tryb symulacji)' : ''}`,
        coordinates: {
          lat: userPosition.lat,
          lng: userPosition.lng,
          accuracy: userPosition.accuracy || undefined,
        },
        targetName: target.name,
        targetDistanceMeters: distance,
      });
      setSavedCheckpointFeedback(true);
      setTimeout(() => setSavedCheckpointFeedback(false), 2000);
    } else {
      startTracking();
    }
  };

  const handleCopyFormattedTarget = async () => {
    const formatted = formatCoordinatesBySystem(target.lat, target.lng, geodeticFormat);
    try {
      await navigator.clipboard.writeText(formatted);
      setCopiedTargetCoord(true);
      setTimeout(() => setCopiedTargetCoord(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const cycleGeodeticFormat = () => {
    const order: GeodeticFormat[] = ['WGS84', 'DMS', 'UTM', 'MGRS'];
    const nextIdx = (order.indexOf(geodeticFormat) + 1) % order.length;
    setGeodeticFormat(order[nextIdx]);
  };

  const activeModelMeta =
    AI_MODEL_OPTIONS.find((m) => m.id === aiModelPreference) || AI_MODEL_OPTIONS[0];

  const moduleTabs: Array<{ id: Module3Tab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'compass', label: 'Kompas', icon: Compass },
    { id: 'ar', label: 'Google AR', icon: Camera },
    { id: 'satellites', label: 'Satelity', icon: Satellite },
    { id: 'config', label: 'Model i Format', icon: Sliders },
  ];

  const formattedUserCoord = userPosition
    ? formatCoordinatesBySystem(userPosition.lat, userPosition.lng, geodeticFormat)
    : 'Nieaktywny';
  const formattedTargetCoord = formatCoordinatesBySystem(target.lat, target.lng, geodeticFormat);

  return (
    <section
      id="gps-compass-section"
      className="bg-[#11161D] border border-slate-800 rounded-xl p-4 sm:p-5"
    >
      {/* Header with Live Simulation Trigger */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3.5 border-b border-slate-800">
        <div className="flex items-center gap-2.5 min-w-0">
          {isTracking || isSimulating ? (
            <span
              className={`w-2.5 h-2.5 rounded-full animate-pulse shrink-0 ${
                isSimulating ? 'bg-cyan-400' : 'bg-emerald-400'
              }`}
            />
          ) : (
            <Compass className="w-4 h-4 text-emerald-400 shrink-0" />
          )}
          <h2 className="font-display text-base sm:text-lg font-semibold text-slate-100 tracking-wide truncate">
            3. Nawigacja, Google AR i Satelity
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden sm:inline-flex items-center gap-1 text-xs text-slate-400 font-mono tabular-nums">
            <Gauge className="w-3.5 h-3.5 text-emerald-400" />
            <span>
              {userPosition?.accuracy ? `±${userPosition.accuracy.toFixed(1)} m` : '---'}
            </span>
          </span>

          <button
            id="btn-simulate-gps"
            type="button"
            onClick={toggleSimulation}
            className={`min-h-[34px] px-3 py-1 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors ${
              isSimulating
                ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                : 'bg-[#161D26] hover:bg-slate-800 border-slate-700 text-emerald-300'
            }`}
            title="Uruchom lub zatrzymaj animowaną symulację podejścia, kompasu, AR i telemetrii GNSS"
          >
            <Activity className={`w-3.5 h-3.5 ${isSimulating ? 'animate-pulse text-cyan-300' : 'text-emerald-400'}`} />
            <span>{isSimulating ? 'Zatrzymaj symulację' : 'Symulacja'}</span>
          </button>
        </div>
      </div>

      {/* Module 3 Mode Switcher Tabs */}
      <div
        role="tablist"
        aria-label="Tryby Modułu 3"
        className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 mb-4"
      >
        {moduleTabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[40px] px-2.5 py-2 rounded-lg text-xs font-semibold border flex items-center justify-center gap-1.5 transition-colors ${
                active
                  ? 'bg-emerald-500/15 border-emerald-500/70 text-emerald-300'
                  : 'bg-[#0D1117] border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {gpsError && (
        <div className="mb-4 p-3 bg-red-950/40 border border-red-500/40 rounded-lg flex items-start gap-2.5 text-xs text-red-200">
          <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
          <div className="flex-1">
            <span>{gpsError}</span>
            <button
              type="button"
              onClick={toggleSimulation}
              className="mt-1.5 block text-xs underline text-cyan-300 hover:text-cyan-200 font-medium"
            >
              Uruchom tryb Symulacja bez sygnału GPS
            </button>
          </div>
        </div>
      )}

      {/* TAB 1: KOMPAS */}
      {activeTab === 'compass' && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
          {/* Left: Compass Ring */}
          <div className="md:col-span-5 flex flex-col items-center justify-center">
            <div className="w-48 h-48 sm:w-52 sm:h-52 relative rounded-full border border-slate-700 bg-[#090C10] flex items-center justify-center">
              {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg) => (
                <div
                  key={deg}
                  className="absolute inset-0 flex items-start justify-center pointer-events-none"
                  style={{ transform: `rotate(${deg}deg)` }}
                >
                  <div
                    className={`w-px ${deg % 90 === 0 ? 'h-3 bg-emerald-400' : 'h-1.5 bg-slate-700'}`}
                  />
                </div>
              ))}

              <span className="absolute top-3 text-[11px] font-mono font-bold text-red-400">N</span>
              <span className="absolute bottom-3 text-[11px] font-mono font-semibold text-slate-500">
                S
              </span>
              <span className="absolute right-3 text-[11px] font-mono font-semibold text-slate-500">
                E
              </span>
              <span className="absolute left-3 text-[11px] font-mono font-semibold text-slate-500">
                W
              </span>

              {/* Continuous unwrapped bearing pointer */}
              <div
                className="absolute inset-0 flex items-center justify-center transition-transform duration-300 ease-out pointer-events-none"
                style={{ transform: `rotate(${unwrappedRelativeAngle}deg)` }}
              >
                <div className="flex flex-col items-center -translate-y-16">
                  <Navigation2 className="w-6 h-6 text-emerald-400 fill-emerald-400" />
                </div>
              </div>

              {/* Center Telemetry */}
              <div className="z-10 text-center flex flex-col items-center justify-center bg-[#11161D] rounded-full border border-slate-800 w-24 h-24">
                <span className="text-[10px] text-slate-400 uppercase tracking-wider">Azymut</span>
                <span className="text-xl font-mono tabular-nums font-bold text-emerald-400 leading-tight mt-0.5">
                  {targetBearing !== null ? `${Math.round(targetBearing)}°` : '---'}
                </span>
                <span className="text-[10px] font-mono tabular-nums text-slate-500">
                  {targetBearing !== null ? bearingToCardinal(targetBearing) : '---'} · HDG{' '}
                  {deviceHeading !== null ? `${deviceHeading}°` : '---'}
                </span>
              </div>
            </div>
          </div>

          {/* Right: Distance & Controls */}
          <div className="md:col-span-7 flex flex-col gap-3">
            <div
              className={`p-3.5 rounded-lg border transition-colors ${
                isAtTarget
                  ? 'bg-emerald-950/40 border-emerald-500'
                  : isClose
                  ? 'bg-amber-950/30 border-amber-500/70'
                  : 'bg-[#0D1117] border-slate-800'
              }`}
            >
              <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
                <span>Dystans do punktu</span>
                <span className="font-mono tabular-nums text-slate-300">
                  {isAtTarget
                    ? 'Strefa 5 m osiągnięta'
                    : distance !== null
                    ? `Marsz: ${formatWalkingEta(distance)}`
                    : 'Oczekiwanie na sygnał'}
                </span>
              </div>

              <div className="flex items-baseline gap-3">
                <span
                  className={`text-4xl font-mono tabular-nums font-bold tracking-tight ${
                    isAtTarget
                      ? 'text-emerald-300'
                      : isClose
                      ? 'text-amber-300'
                      : 'text-emerald-400'
                  }`}
                >
                  {formatDistance(distance)}
                </span>
              </div>

              <div className="mt-2 text-xs text-slate-300 flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="truncate">{target.name}</span>
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>Układ współrzędnych: {geodeticFormat}</span>
                <button
                  type="button"
                  onClick={cycleGeodeticFormat}
                  className="text-cyan-400 hover:text-cyan-300 font-medium"
                >
                  Zmień ({geodeticFormat})
                </button>
              </div>
              <div className="grid grid-cols-1 gap-2">
                <div className="bg-[#0D1117] p-2.5 rounded-lg border border-slate-800">
                  <div className="text-[11px] text-slate-500 mb-0.5">Twoja pozycja ({geodeticFormat})</div>
                  <div
                    className="text-slate-200 font-mono tabular-nums text-xs truncate"
                    title={formattedUserCoord}
                  >
                    {formattedUserCoord}
                  </div>
                </div>
                <div className="bg-[#0D1117] p-2.5 rounded-lg border border-slate-800">
                  <div className="text-[11px] text-slate-500 mb-0.5">Pozycja celu ({geodeticFormat})</div>
                  <div
                    className="text-emerald-300 font-mono tabular-nums text-xs truncate"
                    title={formattedTargetCoord}
                  >
                    {formattedTargetCoord}
                  </div>
                </div>
              </div>
            </div>

            {/* Action Controls */}
            <div className="flex flex-wrap gap-2 pt-0.5">
              {!isTracking ? (
                <button
                  id="btn-start-gps"
                  type="button"
                  onClick={startTracking}
                  className="flex-1 min-h-[44px] py-2 px-3.5 bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-semibold text-xs sm:text-sm rounded-lg flex items-center justify-center gap-2 transition-colors"
                >
                  <Play className="w-4 h-4 fill-slate-950" />
                  <span>Uruchom GPS</span>
                </button>
              ) : (
                <button
                  id="btn-stop-gps"
                  type="button"
                  onClick={stopTracking}
                  className="flex-1 min-h-[44px] py-2 px-3.5 bg-red-600 hover:bg-red-500 text-white font-semibold text-xs sm:text-sm rounded-lg flex items-center justify-center gap-2 transition-colors"
                >
                  <Square className="w-4 h-4 fill-white" />
                  <span>Zatrzymaj GPS</span>
                </button>
              )}

              <button
                id="btn-save-checkpoint-hud"
                type="button"
                onClick={handleSaveCheckpoint}
                className={`min-h-[44px] py-2 px-3.5 text-xs font-semibold rounded-lg border flex items-center gap-1.5 transition-colors ${
                  savedCheckpointFeedback
                    ? 'bg-emerald-950/60 border-emerald-500 text-emerald-200'
                    : 'bg-[#161D26] hover:bg-slate-800 border-slate-700 text-slate-200'
                }`}
                title="Zapisz bieżący punkt w Dzienniku Misji"
              >
                <BookmarkPlus className="w-4 h-4 text-emerald-400" />
                <span>{savedCheckpointFeedback ? 'Zapisano' : 'Checkpoint'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: GOOGLE AR (LIVE VIEW) */}
      {activeTab === 'ar' && (
        <ArLiveView
          target={target}
          userPosition={userPosition}
          targetBearing={targetBearing}
          deviceHeading={deviceHeading}
          distance={distance}
          isSimulating={isSimulating}
        />
      )}

      {/* TAB 3: SATELITY (GOOGLE SATELLITE MAP + GNSS TELEMETRY) */}
      {activeTab === 'satellites' && (
        <div className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-slate-300 font-medium">
              Widok satelitarny z linią namiaru
            </span>
            <button
              type="button"
              onClick={() => setShowSatelliteLabels((v) => !v)}
              className={`min-h-[32px] px-2.5 py-1 rounded-md border text-xs font-medium flex items-center gap-1.5 transition-colors ${
                showSatelliteLabels
                  ? 'bg-emerald-500/15 border-emerald-500/60 text-emerald-300'
                  : 'bg-[#0D1117] border-slate-700 text-slate-400 hover:text-slate-200'
              }`}
            >
              <Tag className="w-3.5 h-3.5" />
              <span>{showSatelliteLabels ? 'Etykiety: Wł. (Hybryda)' : 'Etykiety: Wył. (Satelita)'}</span>
            </button>
          </div>

          {GOOGLE_MAPS_API_KEY ? (
            <TacticalGoogleMap
              instanceId="osint-module3-satellite"
              heightClass="h-64 sm:h-72"
              target={target}
              userPosition={userPosition}
              mapType={showSatelliteLabels ? 'hybrid' : 'satellite'}
            />
          ) : (
            <div className="rounded-lg border border-slate-800 bg-[#090C10] h-64 flex items-center justify-center p-4 text-xs text-slate-400 text-center">
              Brak skonfigurowanego klucza Google Maps API dla widoku satelitarnego.
            </div>
          )}

          <GnssTelemetryPanel
            target={target}
            userPosition={userPosition}
            simulationTick={simulationTick}
            isSimulating={isSimulating}
          />
        </div>
      )}

      {/* TAB 4: MODEL AI & FORMAT GEODEZYJNY */}
      {activeTab === 'config' && (
        <div className="space-y-4">
          {/* Geodetic Coordinate System Selector */}
          <div className="rounded-lg border border-slate-800 bg-[#0D1117] p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-cyan-400" />
                <h3 className="text-xs font-semibold text-slate-100 uppercase tracking-wider">
                  Format geodezyjny (przeliczanie na żywo)
                </h3>
              </div>
              <button
                type="button"
                onClick={handleCopyFormattedTarget}
                className="min-h-[30px] px-2.5 py-1 rounded-md bg-[#161D26] hover:bg-slate-800 border border-slate-700 text-[11px] font-medium text-slate-200 flex items-center gap-1.5 transition-colors"
              >
                {copiedTargetCoord ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-slate-400" />
                )}
                <span>{copiedTargetCoord ? 'Skopiowano' : 'Kopiuj cel'}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {GEODETIC_FORMATS.map((fmt) => {
                const active = geodeticFormat === fmt.id;
                return (
                  <button
                    key={fmt.id}
                    type="button"
                    onClick={() => setGeodeticFormat(fmt.id)}
                    className={`p-2 rounded-lg border text-left transition-colors ${
                      active
                        ? 'bg-cyan-500/15 border-cyan-500/70 text-cyan-200'
                        : 'bg-[#090C10] border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <div className="text-xs font-mono font-bold">{fmt.label}</div>
                    <div className="text-[10px] text-slate-500 leading-tight mt-0.5">
                      {fmt.desc}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Live Converted Coordinates Table */}
            <div className="space-y-1.5 pt-1 text-xs">
              <div className="flex items-center justify-between gap-2 bg-[#090C10] border border-slate-800 rounded-md px-3 py-2">
                <span className="text-slate-400 shrink-0">Cel ({geodeticFormat})</span>
                <span className="font-mono tabular-nums text-emerald-300 truncate">
                  {formattedTargetCoord}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 bg-[#090C10] border border-slate-800 rounded-md px-3 py-2">
                <span className="text-slate-400 shrink-0">Operator ({geodeticFormat})</span>
                <span className="font-mono tabular-nums text-slate-200 truncate">
                  {formattedUserCoord}
                </span>
              </div>
            </div>
          </div>

          {/* AI Engine Selector */}
          <div className="rounded-lg border border-slate-800 bg-[#0D1117] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {aiModelPreference === 'offline' ? (
                  <WifiOff className="w-4 h-4 text-amber-400" />
                ) : (
                  <Cpu className="w-4 h-4 text-emerald-400" />
                )}
                <h3 className="text-xs font-semibold text-slate-100 uppercase tracking-wider">
                  Silnik analizy AI
                </h3>
              </div>
              <span className="text-[11px] font-mono text-emerald-300">
                {activeModelMeta.tag}
              </span>
            </div>

            <div className="space-y-1.5">
              {AI_MODEL_OPTIONS.map((opt) => {
                const selected = aiModelPreference === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onAiModelPreferenceChange(opt.id)}
                    className={`w-full text-left p-2.5 rounded-lg border transition-colors ${
                      selected
                        ? opt.id === 'offline'
                          ? 'bg-amber-950/30 border-amber-500/70'
                          : 'bg-emerald-950/30 border-emerald-500/70'
                        : 'bg-[#090C10] border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-xs font-semibold ${
                          selected ? 'text-slate-100' : 'text-slate-300'
                        }`}
                      >
                        {opt.label}
                      </span>
                      <span className="text-[10px] font-mono text-slate-400 shrink-0">
                        {opt.tag}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1 leading-snug">
                      {opt.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
