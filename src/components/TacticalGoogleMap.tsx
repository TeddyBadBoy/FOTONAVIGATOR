import React, { useCallback, useEffect, useState } from 'react';
import {
  Map as GoogleMap,
  AdvancedMarker,
  InfoWindow,
  Circle,
  Polyline,
  ColorScheme,
  useMap,
  useApiLoadingStatus,
  APILoadingStatus,
  useAdvancedMarkerRef,
  type MapMouseEvent,
} from '@vis.gl/react-google-maps';
import { Crosshair, Copy, Check, AlertTriangle, Navigation2 } from 'lucide-react';
import { Coordinates, TargetLocation } from '../types';
import { bearingToCardinal, calculateBearingDeg, calculateDistanceMeters } from '../utils/geo';

export type TacticalMapTypeId = 'hybrid' | 'satellite' | 'roadmap' | 'terrain';

interface TacticalGoogleMapProps {
  target: TargetLocation;
  userPosition?: Coordinates | null;
  mapType: TacticalMapTypeId;
  instanceId?: string;
  heightClass?: string;
}

function MapCameraSync({
  mapId,
  targetLat,
  targetLng,
  recenterTick,
}: {
  mapId: string;
  targetLat: number;
  targetLng: number;
  recenterTick: number;
}) {
  const map = useMap(mapId);

  useEffect(() => {
    if (!map) return;
    map.panTo({ lat: targetLat, lng: targetLng });
    if ((map.getZoom() ?? 18) < 17) {
      map.setZoom(18);
    }
  }, [map, targetLat, targetLng, recenterTick]);

  return null;
}

export const TacticalGoogleMap: React.FC<TacticalGoogleMapProps> = ({
  target,
  userPosition,
  mapType,
  instanceId = 'osint-tactical-map',
  heightClass = 'h-80 sm:h-96',
}) => {
  const apiStatus = useApiLoadingStatus();
  const [targetMarkerRef, targetMarker] = useAdvancedMarkerRef();
  const [showTargetInfo, setShowTargetInfo] = useState(false);
  const [recenterTick, setRecenterTick] = useState(0);
  const [inspectedPoint, setInspectedPoint] = useState<{ lat: number; lng: number } | null>(null);
  const [copiedInspected, setCopiedInspected] = useState(false);

  useEffect(() => {
    setShowTargetInfo(false);
    setInspectedPoint(null);
  }, [target.id, target.lat, target.lng]);

  const handleMapClick = useCallback((ev: MapMouseEvent) => {
    const clicked = ev.detail.latLng;
    if (clicked && Number.isFinite(clicked.lat) && Number.isFinite(clicked.lng)) {
      setInspectedPoint({ lat: clicked.lat, lng: clicked.lng });
      setCopiedInspected(false);
    }
  }, []);

  const copyInspectedPoint = async () => {
    if (!inspectedPoint) return;
    try {
      await navigator.clipboard.writeText(
        `${inspectedPoint.lat.toFixed(6)}, ${inspectedPoint.lng.toFixed(6)}`
      );
      setCopiedInspected(true);
      setTimeout(() => setCopiedInspected(false), 1800);
    } catch {
      // Ignore clipboard failure in restricted iframes
    }
  };

  const targetCenter = { lat: target.lat, lng: target.lng };
  const userLatLng =
    userPosition && Number.isFinite(userPosition.lat) && Number.isFinite(userPosition.lng)
      ? { lat: userPosition.lat, lng: userPosition.lng }
      : null;

  const distanceToUser = userLatLng
    ? calculateDistanceMeters(userLatLng.lat, userLatLng.lng, target.lat, target.lng)
    : null;
  const bearingToTarget = userLatLng
    ? calculateBearingDeg(userLatLng.lat, userLatLng.lng, target.lat, target.lng)
    : null;

  if (apiStatus === APILoadingStatus.FAILED || apiStatus === APILoadingStatus.AUTH_FAILURE) {
    return (
      <div className={`rounded-lg border border-red-500/40 bg-[#090C10] ${heightClass} w-full flex flex-col items-center justify-center p-6 text-center gap-2`}>
        <AlertTriangle className="w-6 h-6 text-red-400" />
        <p className="text-sm font-semibold text-slate-200">
          Nie udało się załadować Google Maps JavaScript API
        </p>
        <p className="text-xs text-slate-400 max-w-md">
          Sprawdź połączenie sieciowe oraz konfigurację klucza API i uprawnień dla Maps JavaScript API w projekcie Google Cloud.
        </p>
      </div>
    );
  }

  return (
    <div className={`rounded-lg overflow-hidden border border-slate-800 bg-[#090C10] ${heightClass} w-full relative`}>
      {/* Top-Left Target HUD */}
      <div
        title={`${target.name} · ${target.lat.toFixed(6)}, ${target.lng.toFixed(6)}`}
        className="absolute top-2.5 left-2.5 z-10 max-w-[calc(100%-130px)] truncate bg-[#090C10]/90 backdrop-blur-sm px-3 py-1.5 rounded-md text-xs text-slate-100 border border-slate-700 font-mono tabular-nums"
      >
        {target.name} · {target.lat.toFixed(5)}, {target.lng.toFixed(5)}
        {target.accuracyMeters !== undefined ? ` · ±${target.accuracyMeters.toFixed(2)} m` : ''}
      </div>

      {/* Top-Right Recenter Button */}
      <button
        type="button"
        onClick={() => setRecenterTick((n) => n + 1)}
        className="absolute top-2.5 right-2.5 z-10 min-h-[32px] px-2.5 py-1 rounded-md bg-[#090C10]/90 hover:bg-slate-800 border border-slate-700 text-xs font-medium text-emerald-300 flex items-center gap-1.5 transition-colors backdrop-blur-sm"
        title="Wyśrodkuj mapę na punkcie docelowym"
      >
        <Crosshair className="w-3.5 h-3.5" />
        <span>Cel</span>
      </button>

      <GoogleMap
        id={instanceId}
        mapId="DEMO_MAP_ID"
        defaultCenter={targetCenter}
        defaultZoom={19}
        mapTypeId={mapType}
        colorScheme={ColorScheme.DARK}
        gestureHandling="greedy"
        streetViewControl={true}
        mapTypeControl={false}
        fullscreenControl={true}
        zoomControl={true}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        onClick={handleMapClick}
        style={{ width: '100%', height: '100%' }}
      >
        <MapCameraSync
          mapId={instanceId}
          targetLat={target.lat}
          targetLng={target.lng}
          recenterTick={recenterTick}
        />

        {/* Last 5 Meters Perimeter Ring */}
        <Circle
          center={targetCenter}
          radius={5}
          strokeColor="#10B981"
          strokeOpacity={0.85}
          strokeWeight={1.5}
          fillColor="#10B981"
          fillOpacity={0.1}
          clickable={false}
        />

        {/* Stamped / EXIF GPS Accuracy Uncertainty Ring */}
        {target.accuracyMeters !== undefined && target.accuracyMeters > 0 && (
          <Circle
            center={targetCenter}
            radius={target.accuracyMeters}
            strokeColor="#F59E0B"
            strokeOpacity={0.9}
            strokeWeight={2}
            fillColor="#F59E0B"
            fillOpacity={0.14}
            clickable={false}
          />
        )}

        {/* Bearing Vector Line from Operator GPS to Target */}
        {userLatLng && (
          <Polyline
            path={[userLatLng, targetCenter]}
            geodesic={true}
            strokeColor="#06B6D4"
            strokeOpacity={0.85}
            strokeWeight={2.5}
          />
        )}

        {/* Target Advanced Marker */}
        <AdvancedMarker
          ref={targetMarkerRef}
          position={targetCenter}
          title={target.name}
          onClick={() => setShowTargetInfo((prev) => !prev)}
        >
          <div className="relative flex items-center justify-center">
            <div className="w-8 h-8 rounded-full border-2 border-white bg-[#090C10]/75 flex items-center justify-center shadow-lg">
              <div className="w-5 h-5 rounded-full border-2 border-red-500 flex items-center justify-center">
                <div className="w-2 h-2 rounded-full bg-red-500" />
              </div>
            </div>
          </div>
        </AdvancedMarker>

        {showTargetInfo && targetMarker && (
          <InfoWindow
            anchor={targetMarker}
            onCloseClick={() => setShowTargetInfo(false)}
          >
            <div className="text-slate-900 text-xs max-w-[230px] space-y-1 p-0.5">
              <p className="font-bold text-slate-950">{target.name}</p>
              <p className="font-mono text-[11px] text-slate-700">
                {target.lat.toFixed(6)}, {target.lng.toFixed(6)}
              </p>
              {target.accuracyMeters !== undefined && (
                <p className="text-[11px] text-amber-700 font-medium">
                  Promień błędu GPS: ±{target.accuracyMeters.toFixed(2)} m
                </p>
              )}
              {target.altitude !== undefined && (
                <p className="text-[11px] text-slate-600">
                  Wysokość: {target.altitude.toFixed(1)} m n.p.m.
                </p>
              )}
              {distanceToUser !== null && bearingToTarget !== null && (
                <p className="text-[11px] text-emerald-700 font-semibold">
                  Od operatora: {Math.round(distanceToUser)} m · {Math.round(bearingToTarget)}° ({bearingToCardinal(bearingToTarget)})
                </p>
              )}
            </div>
          </InfoWindow>
        )}

        {/* Live Operator GPS Advanced Marker */}
        {userLatLng && (
          <AdvancedMarker position={userLatLng} title="Twoja pozycja GPS">
            <div className="w-4 h-4 rounded-full bg-cyan-400 border-2 border-white shadow-md" />
          </AdvancedMarker>
        )}

        {/* Clicked Inspection Pin */}
        {inspectedPoint && (
          <AdvancedMarker position={inspectedPoint} title="Punkt pomiarowy">
            <div className="w-3.5 h-3.5 rounded-full bg-amber-400 border-2 border-slate-950 shadow" />
          </AdvancedMarker>
        )}
      </GoogleMap>

      {/* Bottom Legend / Clicked Coordinate Bar */}
      <div className="absolute bottom-2.5 left-2.5 z-10 flex flex-wrap items-center gap-2 max-w-[calc(100%-64px)]">
        <div className="bg-[#090C10]/90 backdrop-blur-sm border border-slate-700 rounded-md px-2.5 py-1 text-[11px] text-slate-300 flex items-center gap-3">
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full border border-emerald-400 bg-emerald-400/20 inline-block" />
            <span>Strefa 5m</span>
          </span>
          {target.accuracyMeters !== undefined && (
            <span className="flex items-center gap-1 text-amber-300">
              <span className="w-2.5 h-2.5 rounded-full border border-amber-400 bg-amber-400/20 inline-block" />
              <span>±{target.accuracyMeters.toFixed(1)}m GPS</span>
            </span>
          )}
          {distanceToUser !== null && bearingToTarget !== null && (
            <span className="flex items-center gap-1 text-cyan-300 font-mono tabular-nums">
              <Navigation2 className="w-3 h-3" />
              <span>
                {distanceToUser < 1000
                  ? `${Math.round(distanceToUser)} m`
                  : `${(distanceToUser / 1000).toFixed(2)} km`}{' '}
                ({Math.round(bearingToTarget)}°)
              </span>
            </span>
          )}
        </div>

        {inspectedPoint && (
          <button
            type="button"
            onClick={copyInspectedPoint}
            className="bg-[#090C10]/95 hover:bg-slate-800 border border-amber-500/60 rounded-md px-2.5 py-1 text-[11px] font-mono tabular-nums text-amber-200 flex items-center gap-1.5 transition-colors"
            title="Kliknij, aby skopiować współrzędne zaznaczonego punktu"
          >
            {copiedInspected ? (
              <Check className="w-3 h-3 text-emerald-400" />
            ) : (
              <Copy className="w-3 h-3 text-amber-400" />
            )}
            <span>
              {copiedInspected
                ? 'Skopiowano punkt'
                : `${inspectedPoint.lat.toFixed(5)}, ${inspectedPoint.lng.toFixed(5)} (${Math.round(
                    calculateDistanceMeters(
                      inspectedPoint.lat,
                      inspectedPoint.lng,
                      target.lat,
                      target.lng
                    )
                  )} m od celu)`}
            </span>
          </button>
        )}
      </div>
    </div>
  );
};
