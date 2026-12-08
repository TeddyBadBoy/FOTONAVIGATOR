import React, { useEffect, useRef, useState } from 'react';
import { useMapsLibrary, useApiLoadingStatus, APILoadingStatus } from '@vis.gl/react-google-maps';
import { Compass, AlertTriangle, RefreshCw, ExternalLink } from 'lucide-react';
import { TargetLocation } from '../types';
import { bearingToCardinal, calculateBearingDeg, calculateDistanceMeters } from '../utils/geo';

interface TacticalStreetViewProps {
  target: TargetLocation;
}

type PanoStatus = 'loading' | 'ready' | 'unavailable' | 'error';

export const TacticalStreetView: React.FC<TacticalStreetViewProps> = ({ target }) => {
  const apiStatus = useApiLoadingStatus();
  const streetViewLib = useMapsLibrary('streetView');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const panoramaRef = useRef<google.maps.StreetViewPanorama | null>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);

  const [radiusMeters, setRadiusMeters] = useState<number>(60);
  const [status, setStatus] = useState<PanoStatus>('loading');
  const [povInfo, setPovInfo] = useState<{ heading: number; pitch: number }>({
    heading: 0,
    pitch: 0,
  });
  const [panoDistanceMeters, setPanoDistanceMeters] = useState<number | null>(null);
  const [panoDate, setPanoDate] = useState<string | null>(null);

  const targetLat = target.lat;
  const targetLng = target.lng;

  useEffect(() => {
    setRadiusMeters(60);
    lastFetchedKeyRef.current = null;
  }, [targetLat, targetLng]);

  useEffect(() => {
    if (!streetViewLib || !containerRef.current) return;

    const requestKey = `${targetLat.toFixed(6)},${targetLng.toFixed(6)}:${radiusMeters}`;
    if (lastFetchedKeyRef.current === requestKey && status !== 'loading') {
      return;
    }

    let cancelled = false;
    let povListener: google.maps.MapsEventListener | null = null;
    setStatus('loading');

    const service = new streetViewLib.StreetViewService();

    service
      .getPanorama({
        location: { lat: targetLat, lng: targetLng },
        radius: radiusMeters,
        preference: streetViewLib.StreetViewPreference.NEAREST,
        source: streetViewLib.StreetViewSource.OUTDOOR,
      })
      .then(({ data }) => {
        if (cancelled || !containerRef.current) return;
        lastFetchedKeyRef.current = requestKey;

        const panoLoc = data.location?.latLng;
        const panoId = data.location?.pano;
        if (!panoId || !panoLoc) {
          setStatus('unavailable');
          return;
        }

        const panoLat = panoLoc.lat();
        const panoLng = panoLoc.lng();
        const headingToTarget = calculateBearingDeg(panoLat, panoLng, targetLat, targetLng);
        const distMeters = calculateDistanceMeters(panoLat, panoLng, targetLat, targetLng);

        setPanoDistanceMeters(distMeters);
        setPanoDate(data.imageDate || null);
        setPovInfo({ heading: Math.round(headingToTarget), pitch: 2 });

        if (!panoramaRef.current) {
          panoramaRef.current = new streetViewLib.StreetViewPanorama(containerRef.current, {
            pano: panoId,
            pov: { heading: headingToTarget, pitch: 2 },
            zoom: 1,
            addressControl: true,
            linksControl: true,
            panControl: true,
            zoomControl: true,
            fullscreenControl: true,
            enableCloseButton: false,
            motionTracking: false,
            motionTrackingControl: false,
          });
        } else {
          panoramaRef.current.setPano(panoId);
          panoramaRef.current.setPov({ heading: headingToTarget, pitch: 2 });
          panoramaRef.current.setVisible(true);
        }

        povListener = panoramaRef.current.addListener('pov_changed', () => {
          if (!panoramaRef.current) return;
          const pov = panoramaRef.current.getPov();
          setPovInfo({
            heading: Math.round(((pov.heading % 360) + 360) % 360),
            pitch: Math.round(pov.pitch),
          });
        });

        setStatus('ready');
      })
      .catch(() => {
        if (cancelled) return;
        lastFetchedKeyRef.current = requestKey;
        setStatus('unavailable');
      });

    return () => {
      cancelled = true;
      if (povListener) {
        povListener.remove();
      }
    };
  }, [streetViewLib, targetLat, targetLng, radiusMeters]);

  useEffect(() => {
    return () => {
      if (panoramaRef.current) {
        panoramaRef.current.setVisible(false);
        panoramaRef.current = null;
      }
    };
  }, []);

  const externalStreetViewUrl = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${target.lat},${target.lng}&heading=0&pitch=0&fov=80`;

  if (apiStatus === APILoadingStatus.FAILED || apiStatus === APILoadingStatus.AUTH_FAILURE) {
    return (
      <div className="rounded-lg border border-red-500/40 bg-[#090C10] h-80 sm:h-96 w-full flex flex-col items-center justify-center p-6 text-center gap-2">
        <AlertTriangle className="w-6 h-6 text-red-400" />
        <p className="text-sm font-semibold text-slate-200">
          Nie udało się załadować usługi Google Street View
        </p>
        <p className="text-xs text-slate-400 max-w-md">
          Sprawdź sieć lub ustawienia Maps JavaScript API w projekcie Google Cloud.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-lg overflow-hidden border border-slate-800 bg-[#090C10] h-80 sm:h-96 w-full relative">
      {/* Panorama Mount Container (always mounted with explicit height) */}
      <div ref={containerRef} className="w-full h-full" />

      {/* Live Heading HUD when Ready */}
      {status === 'ready' && (
        <div className="absolute top-2.5 left-2.5 z-10 bg-[#090C10]/90 backdrop-blur-sm border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100 font-mono tabular-nums flex items-center gap-2.5">
          <span className="flex items-center gap-1 text-emerald-400 font-semibold">
            <Compass className="w-3.5 h-3.5" />
            <span>
              {povInfo.heading}° ({bearingToCardinal(povInfo.heading)})
            </span>
          </span>
          {panoDistanceMeters !== null && (
            <span className="text-slate-300">· {Math.round(panoDistanceMeters)} m od celu</span>
          )}
          {panoDate && <span className="text-slate-400 hidden sm:inline">· {panoDate}</span>}
        </div>
      )}

      {/* Loading Overlay */}
      {status === 'loading' && (
        <div className="absolute inset-0 z-20 bg-[#090C10]/90 flex flex-col items-center justify-center gap-2 text-xs text-slate-300">
          <RefreshCw className="w-5 h-5 text-emerald-400 animate-spin" />
          <span>Wyszukiwanie najbliższej panoramy Street View (promień {radiusMeters} m)...</span>
        </div>
      )}

      {/* Unavailable Fallback Overlay */}
      {(status === 'unavailable' || status === 'error') && (
        <div className="absolute inset-0 z-20 bg-[#090C10]/95 flex flex-col items-center justify-center p-6 text-center gap-3">
          <AlertTriangle className="w-6 h-6 text-amber-400" />
          <div className="space-y-1 max-w-sm">
            <p className="text-sm font-semibold text-slate-100">
              Brak panoramy Street View w promieniu {radiusMeters} m
            </p>
            <p className="text-xs text-slate-400">
              Punkt może znajdować się na terenie leśnym, prywatnym lub poza drogą publiczną.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {radiusMeters < 250 && (
              <button
                type="button"
                onClick={() => {
                  lastFetchedKeyRef.current = null;
                  setRadiusMeters(radiusMeters === 60 ? 150 : 250);
                }}
                className="min-h-[38px] px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-slate-950 text-xs font-semibold transition-colors"
              >
                Szukaj szerzej ({radiusMeters === 60 ? '150 m' : '250 m'})
              </button>
            )}
            <a
              href={externalStreetViewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#161D26] hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 transition-colors"
            >
              <span>Otwórz w Google Maps</span>
              <ExternalLink className="w-3.5 h-3.5 opacity-70" />
            </a>
          </div>
        </div>
      )}
    </div>
  );
};
