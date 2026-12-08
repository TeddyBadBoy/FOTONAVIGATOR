import React, { useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import { Compass, RotateCcw, Target, Navigation, Scan, ScrollText } from 'lucide-react';
import { AiModelPreference, TargetLocation, Coordinates } from './types';
import { ReferenceTargetSection } from './components/ReferenceTargetSection';
import { TacticalIntelPanel } from './components/TacticalIntelPanel';
import { StreetViewAccess } from './components/StreetViewAccess';
import { CompassHUD } from './components/CompassHUD';
import { LastFiveMetersVision } from './components/LastFiveMetersVision';
import { MissionLogSection } from './components/MissionLogSection';
import { useMissionLog } from './hooks/useMissionLog';

const GOOGLE_MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';

export default function App() {
  const [target, setTarget] = useState<TargetLocation | null>(null);
  const [referenceImage, setReferenceImage] = useState<string>('');
  const [userPosition, setUserPosition] = useState<Coordinates | null>(null);
  const [aiModelPreference, setAiModelPreference] = useState<AiModelPreference>('auto');
  const { logs } = useMissionLog();

  const handleResetMission = () => {
    setTarget(null);
    setReferenceImage('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const navItems = [
    { id: 'reference-target-section', label: 'Cel', icon: Target },
    { id: 'street-view-section', label: 'Nawigacja', icon: Navigation },
    { id: 'last-5m-section', label: 'Analiza 5M', icon: Scan },
    { id: 'mission-log-section', label: `Dziennik (${logs.length})`, icon: ScrollText },
  ];

  const appShell = (
    <div className="min-h-screen bg-[#090C10] text-slate-100 selection:bg-emerald-500 selection:text-slate-950 pb-20 md:pb-12">
      {/* 3-Zone Top Bar */}
      <header className="sticky top-0 z-40 border-b border-slate-800/90 bg-[#090C10]/95 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          {/* Zone 1: Brand Wordmark */}
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
              <Compass className="w-4 h-4" />
            </div>
            <h1 className="font-display text-base sm:text-lg font-bold tracking-wider text-slate-100">
              OSINT Navigator
            </h1>
          </div>

          {/* Zone 2: Clean Single-Line Navigation */}
          <nav className="hidden md:flex items-center gap-1" aria-label="Nawigacja sekcji">
            {navItems.map((item) => {
              const disabled = !target && item.id !== 'reference-target-section';
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => scrollToSection(item.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                    disabled
                      ? 'text-slate-600 cursor-not-allowed'
                      : 'text-slate-300 hover:text-emerald-300 hover:bg-slate-800/60'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Action */}
          <button
            type="button"
            onClick={handleResetMission}
            disabled={!target && !referenceImage}
            className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#161D26] hover:bg-slate-800 disabled:opacity-40 border border-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5 transition-colors shrink-0"
            title="Wyczyść aktualny cel i rozpocznij nową misję"
          >
            <RotateCcw className="w-3.5 h-3.5 text-slate-400" />
            <span>Nowa misja</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-3 sm:px-6 pt-5 space-y-5">
        {/* 1. Reference Target & Smart Coordinates */}
        <ReferenceTargetSection
          currentTarget={target}
          onTargetChange={setTarget}
          referenceImage={referenceImage}
          onReferenceImageChange={setReferenceImage}
          aiModelPreference={aiModelPreference}
        />

        {target && (
          <>
            {/* 2 & 3. Street View / Map Recon + Live GPS Compass / AR / Satelity */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
              <div className="xl:col-span-7">
                <StreetViewAccess target={target} userPosition={userPosition} />
              </div>
              <div className="xl:col-span-5">
                <CompassHUD
                  target={target}
                  userPosition={userPosition}
                  onPositionUpdate={setUserPosition}
                  aiModelPreference={aiModelPreference}
                  onAiModelPreferenceChange={setAiModelPreference}
                />
              </div>
            </div>

            {/* Solar Chronolocation + Grounded Area Intel */}
            <TacticalIntelPanel target={target} />

            {/* 4. Last 5 Meters Visual Verification & Split Comparator */}
            <LastFiveMetersVision
              referenceImage={referenceImage}
              target={target}
              userPosition={userPosition}
              aiModelPreference={aiModelPreference}
            />

            {/* 5. Persistent Mission Log */}
            <MissionLogSection target={target} userPosition={userPosition} />
          </>
        )}
      </main>

      {/* Footer */}
      <footer className="max-w-7xl mx-auto px-4 sm:px-6 mt-10 pt-5 border-t border-slate-900 text-center text-xs text-slate-500">
        <p>OSINT Navigator · Geolokalizacja terenowa, chronolokacja słoneczna i weryfikacja ostatnich 5 metrów.</p>
      </footer>

      {/* Mobile Bottom Jump Bar (compact, >= 44px touch targets) */}
      {target && (
        <nav
          aria-label="Szybka nawigacja mobilna"
          className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-[#0D1117]/95 backdrop-blur-md border-t border-slate-800 px-2 py-1.5"
        >
          <div className="grid grid-cols-4 gap-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => scrollToSection(item.id)}
                  className="min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-lg text-[11px] font-medium text-slate-300 active:bg-slate-800"
                >
                  <Icon className="w-4 h-4 text-emerald-400" />
                  <span className="truncate max-w-full">
                    {item.id === 'mission-log-section' ? `Log (${logs.length})` : item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );

  if (!GOOGLE_MAPS_API_KEY) {
    return appShell;
  }

  return (
    <APIProvider apiKey={GOOGLE_MAPS_API_KEY} language="pl" region="PL">
      {appShell}
    </APIProvider>
  );
}
