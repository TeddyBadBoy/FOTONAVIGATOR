import React, { useState } from 'react';
import {
  Eye,
  Car,
  Footprints,
  ExternalLink,
  Globe,
  Compass,
  Copy,
  Check,
  Navigation,
  Satellite,
  Download,
  Layers,
  Map as MapIcon,
  View,
} from 'lucide-react';
import { Coordinates, TargetLocation } from '../types';
import { escapeXml } from '../utils/geo';
import { StreetViewTargetRecon } from './StreetViewTargetRecon';
import { TacticalGoogleMap, type TacticalMapTypeId } from './TacticalGoogleMap';
import { TacticalStreetView } from './TacticalStreetView';

interface StreetViewAccessProps {
  target: TargetLocation;
  userPosition?: Coordinates | null;
}

const HAS_GOOGLE_MAPS_KEY = Boolean(
  (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || ''
);

export const StreetViewAccess: React.FC<StreetViewAccessProps> = ({ target, userPosition }) => {
  const [copied, setCopied] = useState(false);
  const [activeReconTab, setActiveReconTab] = useState<
    'embedded_map' | 'streetview_360' | 'streetview_recon'
  >(HAS_GOOGLE_MAPS_KEY ? 'embedded_map' : 'streetview_recon');
  const [mapType, setMapType] = useState<TacticalMapTypeId>('hybrid');

  const streetViewUrl = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${target.lat},${target.lng}&heading=0&pitch=0&fov=80`;
  const satelliteMapsUrl = `https://www.google.com/maps/@${target.lat},${target.lng},100m/data=!3m1!1e3`;
  const googleEarthUrl = `https://earth.google.com/web/search/${target.lat},${target.lng}`;
  const osmandGeoUrl = `geo:${target.lat},${target.lng}?z=19&q=${target.lat},${target.lng}(${encodeURIComponent(
    target.name
  )})`;
  const openStreetMapUrl = `https://www.openstreetmap.org/?mlat=${target.lat}&mlon=${target.lng}#map=19/${target.lat}/${target.lng}`;
  const googleLensUrl =
    target.referenceImageUrl && target.referenceImageUrl.startsWith('http')
      ? `https://lens.google.com/uploadbyurl?url=${encodeURIComponent(target.referenceImageUrl)}`
      : `https://lens.google.com/`;

  const drivingDirectionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${target.lat},${target.lng}&travelmode=driving`;
  const walkingDirectionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${target.lat},${target.lng}&travelmode=walking`;
  const fallbackEmbedUrl = `https://maps.google.com/maps?q=${target.lat},${target.lng}&hl=pl&z=18&t=${
    mapType === 'roadmap' || mapType === 'terrain' ? 'm' : 'k'
  }&output=embed`;

  const copyCoordinates = async () => {
    try {
      await navigator.clipboard.writeText(`${target.lat.toFixed(6)}, ${target.lng.toFixed(6)}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failure in restricted iframes
    }
  };

  const downloadGpx = () => {
    const safeName = escapeXml(target.codeName || target.name);
    const safeDesc = escapeXml(target.description || 'OSINT Recon Target Point');
    const gpxContent = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="OSINT Navigator" xmlns="http://www.topografix.com/GPX/1/1">
  <wpt lat="${target.lat}" lon="${target.lng}">
    <name>${safeName}</name>
    <desc>${safeDesc}</desc>
    <sym>Target</sym>
  </wpt>
</gpx>`;
    const blob = new Blob([gpxContent], { type: 'application/gpx+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(target.codeName || 'target').replace(/[^a-zA-Z0-9_-]/g, '_')}_${target.lat.toFixed(
      4
    )}_${target.lng.toFixed(4)}.gpx`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <section
      id="street-view-section"
      className="bg-[#11161D] border border-slate-800 rounded-xl p-4 sm:p-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-4 border-b border-slate-800">
        <div className="flex items-center gap-2.5">
          <Navigation className="w-4 h-4 text-emerald-400 shrink-0" />
          <h2 className="font-display text-base sm:text-lg font-semibold text-slate-100 tracking-wide">
            2. Rozpoznanie mapowe i dojazd
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={downloadGpx}
            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#161D26] hover:bg-slate-800 border border-slate-700 text-xs font-medium text-emerald-300 flex items-center gap-1.5 transition-colors"
            title="Pobierz punkt GPX dla OsmAnd / Garmin"
          >
            <Download className="w-3.5 h-3.5" />
            <span>GPX</span>
          </button>
          <button
            type="button"
            onClick={copyCoordinates}
            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#161D26] hover:bg-slate-800 border border-slate-700 text-xs font-mono tabular-nums text-slate-200 flex items-center gap-1.5 transition-colors"
            title="Kopiuj współrzędne celu"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-slate-400" />
            )}
            <span>
              {copied ? 'Skopiowano' : `${target.lat.toFixed(5)}, ${target.lng.toFixed(5)}`}
            </span>
          </button>
        </div>
      </div>

      {/* Primary Transit Actions */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mb-3">
        <a
          id="btn-street-view"
          href={streetViewUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[44px] py-2.5 px-3 bg-emerald-950/50 hover:bg-emerald-950/80 border border-emerald-500/50 rounded-lg text-emerald-200 flex items-center justify-center gap-2 text-xs font-semibold transition-colors"
        >
          <Eye className="w-4 h-4 text-emerald-400" />
          <span>Street View celu</span>
          <ExternalLink className="w-3 h-3 opacity-60" />
        </a>

        <a
          id="btn-drive-route"
          href={drivingDirectionsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[44px] py-2.5 px-3 bg-[#161D26] hover:bg-slate-800 border border-slate-700 rounded-lg text-slate-200 flex items-center justify-center gap-2 text-xs font-semibold transition-colors"
        >
          <Car className="w-4 h-4 text-emerald-400" />
          <span>Trasa autem</span>
          <ExternalLink className="w-3 h-3 opacity-60" />
        </a>

        <a
          id="btn-walk-route"
          href={walkingDirectionsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[44px] py-2.5 px-3 bg-[#161D26] hover:bg-slate-800 border border-slate-700 rounded-lg text-slate-200 flex items-center justify-center gap-2 text-xs font-semibold transition-colors"
        >
          <Footprints className="w-4 h-4 text-emerald-400" />
          <span>Trasa piesza</span>
          <ExternalLink className="w-3 h-3 opacity-60" />
        </a>
      </div>

      {/* External Reconnaissance Layers */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pb-4 mb-4 border-b border-slate-800">
        <a
          href={satelliteMapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[40px] px-2.5 py-2 bg-[#0D1117] hover:bg-[#161D26] border border-slate-800 hover:border-slate-700 rounded-lg text-xs text-slate-300 flex items-center justify-center gap-1.5 transition-colors"
        >
          <Satellite className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>Satelita HD</span>
        </a>

        <a
          href={googleEarthUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[40px] px-2.5 py-2 bg-[#0D1117] hover:bg-[#161D26] border border-slate-800 hover:border-slate-700 rounded-lg text-xs text-slate-300 flex items-center justify-center gap-1.5 transition-colors"
        >
          <Globe className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>Earth 3D</span>
        </a>

        <a
          href={openStreetMapUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[40px] px-2.5 py-2 bg-[#0D1117] hover:bg-[#161D26] border border-slate-800 hover:border-slate-700 rounded-lg text-xs text-slate-300 flex items-center justify-center gap-1.5 transition-colors"
        >
          <MapIcon className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span>OpenStreetMap</span>
        </a>

        <a
          href={googleLensUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[40px] px-2.5 py-2 bg-[#0D1117] hover:bg-[#161D26] border border-slate-800 hover:border-slate-700 rounded-lg text-xs text-slate-300 flex items-center justify-center gap-1.5 transition-colors"
        >
          <Eye className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span>Google Lens</span>
        </a>

        <a
          href={osmandGeoUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="col-span-2 sm:col-span-1 min-h-[40px] px-2.5 py-2 bg-[#0D1117] hover:bg-[#161D26] border border-slate-800 hover:border-slate-700 rounded-lg text-xs text-slate-300 flex items-center justify-center gap-1.5 transition-colors"
        >
          <Compass className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>OsmAnd / Geo</span>
        </a>
      </div>

      {/* View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="inline-flex flex-wrap items-center gap-1 bg-[#0D1117] p-1 rounded-lg border border-slate-800 text-xs">
          <button
            type="button"
            onClick={() => setActiveReconTab('embedded_map')}
            className={`px-3 py-1.5 rounded-md font-semibold transition-colors flex items-center gap-1.5 ${
              activeReconTab === 'embedded_map'
                ? 'bg-emerald-600 text-slate-950'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Mapa Google</span>
          </button>

          {HAS_GOOGLE_MAPS_KEY && (
            <button
              type="button"
              onClick={() => setActiveReconTab('streetview_360')}
              className={`px-3 py-1.5 rounded-md font-semibold transition-colors flex items-center gap-1.5 ${
                activeReconTab === 'streetview_360'
                  ? 'bg-emerald-600 text-slate-950'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <View className="w-3.5 h-3.5" />
              <span>Street View 360°</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setActiveReconTab('streetview_recon')}
            className={`px-3 py-1.5 rounded-md font-semibold transition-colors flex items-center gap-1.5 ${
              activeReconTab === 'streetview_recon'
                ? 'bg-emerald-600 text-slate-950'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Oznaczenie w kadrze</span>
          </button>
        </div>

        {activeReconTab === 'embedded_map' && (
          <div className="inline-flex items-center gap-1 bg-[#0D1117] p-1 rounded-lg border border-slate-800 text-xs">
            {(
              [
                { id: 'hybrid', label: 'Hybryda' },
                { id: 'satellite', label: 'Satelita' },
                { id: 'roadmap', label: 'Plan' },
                { id: 'terrain', label: 'Teren' },
              ] as Array<{ id: TacticalMapTypeId; label: string }>
            ).map((layer) => (
              <button
                key={layer.id}
                type="button"
                onClick={() => setMapType(layer.id)}
                className={`px-2.5 py-1 rounded font-medium transition-colors ${
                  mapType === layer.id
                    ? 'bg-slate-800 text-emerald-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {layer.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {activeReconTab === 'streetview_recon' ? (
        <StreetViewTargetRecon target={target} />
      ) : activeReconTab === 'streetview_360' && HAS_GOOGLE_MAPS_KEY ? (
        <TacticalStreetView target={target} />
      ) : HAS_GOOGLE_MAPS_KEY ? (
        <TacticalGoogleMap target={target} userPosition={userPosition} mapType={mapType} />
      ) : (
        <div className="rounded-lg overflow-hidden border border-slate-800 bg-[#090C10] h-80 sm:h-96 w-full relative">
          <div
            title={`${target.name} · ${target.lat.toFixed(5)}, ${target.lng.toFixed(5)}`}
            className="absolute top-2.5 left-2.5 z-10 max-w-[calc(100%-20px)] truncate bg-[#090C10]/90 px-3 py-1.5 rounded-md text-xs text-slate-100 border border-slate-700 font-mono tabular-nums"
          >
            {target.name} · {target.lat.toFixed(5)}, {target.lng.toFixed(5)}
            {target.accuracyMeters !== undefined ? ` · ±${target.accuracyMeters.toFixed(2)} m` : ''}
          </div>
          <iframe
            key={`${target.lat}_${target.lng}_${mapType}`}
            title="Podgląd mapy celu"
            src={fallbackEmbedUrl}
            className={`w-full h-full border-0 ${
              mapType === 'roadmap' ? 'grayscale invert contrast-115 opacity-90' : ''
            }`}
            loading="lazy"
            allowFullScreen
          />
        </div>
      )}
    </section>
  );
};
