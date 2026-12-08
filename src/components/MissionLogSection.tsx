import React, { useState } from 'react';
import {
  ScrollText,
  MapPin,
  Crosshair,
  Sparkles,
  Globe,
  FileText,
  Download,
  Copy,
  Trash2,
  Plus,
  ExternalLink,
  Clock,
  Flag,
  Check,
} from 'lucide-react';
import { Coordinates, TargetLocation, MissionLogType } from '../types';
import { useMissionLog } from '../hooks/useMissionLog';
import { formatLogTime, exportLogsToText, exportLogsToGPX } from '../utils/missionLog';
import { calculateDistanceMeters, formatDistance } from '../utils/geo';

interface MissionLogSectionProps {
  target: TargetLocation;
  userPosition: Coordinates | null;
}

export const MissionLogSection: React.FC<MissionLogSectionProps> = ({ target, userPosition }) => {
  const { logs, addLog, removeLog, clearLogs } = useMissionLog();
  const [activeFilter, setActiveFilter] = useState<'all' | MissionLogType | 'gps_and_prox'>('all');
  const [newNoteText, setNewNoteText] = useState('');
  const [showNoteInput, setShowNoteInput] = useState(false);
  const [copiedStatus, setCopiedStatus] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const liveDistance = userPosition
    ? calculateDistanceMeters(userPosition.lat, userPosition.lng, target.lat, target.lng)
    : null;

  const filteredLogs = logs.filter((entry) => {
    if (activeFilter === 'all') return true;
    if (activeFilter === 'gps_and_prox') {
      return entry.type === 'gps_checkpoint' || entry.type === 'proximity_alert';
    }
    return entry.type === activeFilter;
  });

  const handleAddGpsCheckpoint = () => {
    if (!userPosition) {
      addLog({
        type: 'gps_checkpoint',
        title: 'Punkt kontrolny (oczekiwanie na GPS)',
        details: `Zapisano punkt kontrolny dla celu: ${target.name}. Brak aktywnego odczytu GPS.`,
        targetName: target.name,
      });
      return;
    }

    const dist = calculateDistanceMeters(
      userPosition.lat,
      userPosition.lng,
      target.lat,
      target.lng
    );

    addLog({
      type: 'gps_checkpoint',
      title: `Punkt kontrolny GPS [${userPosition.lat.toFixed(5)}, ${userPosition.lng.toFixed(5)}]`,
      details: `Dystans do ${target.name}: ${formatDistance(dist)}. Dokładność: ±${Math.round(
        userPosition.accuracy || 0
      )} m.`,
      coordinates: {
        lat: userPosition.lat,
        lng: userPosition.lng,
        accuracy: userPosition.accuracy || undefined,
      },
      targetName: target.name,
      targetDistanceMeters: dist,
    });
  };

  const handleAddNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNoteText.trim()) return;

    addLog({
      type: 'operator_note',
      title: 'Notatka terenowa',
      details: newNoteText.trim(),
      coordinates: userPosition
        ? {
            lat: userPosition.lat,
            lng: userPosition.lng,
            accuracy: userPosition.accuracy || undefined,
          }
        : undefined,
      targetName: target.name,
      targetDistanceMeters: liveDistance,
    });

    setNewNoteText('');
    setShowNoteInput(false);
  };

  const handleCopyTextReport = async () => {
    try {
      const text = exportLogsToText(logs);
      await navigator.clipboard.writeText(text);
      setCopiedStatus('Skopiowano raport tekstowy do schowka.');
      setTimeout(() => setCopiedStatus(null), 2800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleDownloadJSON = () => {
    const blob = new Blob([JSON.stringify(logs, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mission-log-${(target.codeName || 'target').replace(/[^a-zA-Z0-9_-]/g, '_')}-${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleDownloadGPX = () => {
    const gpxContent = exportLogsToGPX(logs);
    const blob = new Blob([gpxContent], { type: 'application/gpx+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mission-track-${(target.codeName || 'track').replace(/[^a-zA-Z0-9_-]/g, '_')}-${Date.now()}.gpx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const getTypeMeta = (type: MissionLogType, confidence?: number) => {
    switch (type) {
      case 'landmark_match':
        return {
          icon: <Sparkles className="w-3.5 h-3.5 text-emerald-400" />,
          label: `Weryfikacja AI${confidence !== undefined ? ` ${confidence}%` : ''}`,
          color: 'text-emerald-400',
        };
      case 'gps_checkpoint':
        return {
          icon: <MapPin className="w-3.5 h-3.5 text-cyan-400" />,
          label: 'Checkpoint GPS',
          color: 'text-cyan-400',
        };
      case 'proximity_alert':
        return {
          icon: <Flag className="w-3.5 h-3.5 text-amber-400" />,
          label: 'Strefa celu',
          color: 'text-amber-400',
        };
      case 'osint_discovery':
        return {
          icon: <Globe className="w-3.5 h-3.5 text-purple-400" />,
          label: 'Wywiad OSINT',
          color: 'text-purple-400',
        };
      case 'target_set':
        return {
          icon: <Crosshair className="w-3.5 h-3.5 text-sky-400" />,
          label: 'Cel misji',
          color: 'text-sky-400',
        };
      case 'operator_note':
        return {
          icon: <FileText className="w-3.5 h-3.5 text-slate-400" />,
          label: 'Notatka',
          color: 'text-slate-400',
        };
    }
  };

  const filterTabs: Array<{ id: 'all' | MissionLogType | 'gps_and_prox'; label: string; count: number }> = [
    { id: 'all', label: 'Wszystkie', count: logs.length },
    {
      id: 'landmark_match',
      label: 'Weryfikacje AI',
      count: logs.filter((l) => l.type === 'landmark_match').length,
    },
    {
      id: 'gps_and_prox',
      label: 'GPS i strefy',
      count: logs.filter((l) => l.type === 'gps_checkpoint' || l.type === 'proximity_alert').length,
    },
    {
      id: 'osint_discovery',
      label: 'OSINT',
      count: logs.filter((l) => l.type === 'osint_discovery').length,
    },
    {
      id: 'operator_note',
      label: 'Notatki',
      count: logs.filter((l) => l.type === 'operator_note').length,
    },
  ];

  return (
    <section
      id="mission-log-section"
      className="bg-[#11161D] border border-slate-800 rounded-xl p-4 sm:p-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-4 border-b border-slate-800">
        <div className="flex items-center gap-2.5">
          <ScrollText className="w-4 h-4 text-emerald-400 shrink-0" />
          <h2 className="font-display text-base sm:text-lg font-semibold text-slate-100 tracking-wide">
            5. Dziennik misji
          </h2>
        </div>
        <div className="text-xs text-slate-400 font-mono tabular-nums">
          {logs.length} {logs.length === 1 ? 'zdarzenie' : 'zdarzeń'} · pamięć lokalna
        </div>
      </div>

      {/* Action Toolbar */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <button
          type="button"
          onClick={handleAddGpsCheckpoint}
          className="min-h-[42px] px-3.5 py-2 bg-emerald-950/50 hover:bg-emerald-950/80 border border-emerald-500/50 rounded-lg text-xs text-emerald-200 font-semibold flex items-center gap-1.5 transition-colors"
        >
          <MapPin className="w-3.5 h-3.5 text-emerald-400" />
          <span>Zapisz checkpoint GPS</span>
        </button>

        <button
          type="button"
          onClick={() => setShowNoteInput(!showNoteInput)}
          className="min-h-[42px] px-3.5 py-2 bg-[#161D26] hover:bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-200 font-semibold flex items-center gap-1.5 transition-colors"
        >
          <Plus className="w-3.5 h-3.5 text-emerald-400" />
          <span>Dodaj notatkę</span>
        </button>

        <div className="flex-1" />

        {logs.length > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={handleCopyTextReport}
              className="min-h-[38px] px-3 py-1.5 bg-[#161D26] hover:bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-300 hover:text-white flex items-center gap-1.5 transition-colors"
            >
              <Copy className="w-3.5 h-3.5 text-emerald-400" />
              <span>TXT</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadGPX}
              className="min-h-[38px] px-3 py-1.5 bg-[#161D26] hover:bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-300 hover:text-white flex items-center gap-1.5 transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-cyan-400" />
              <span>GPX</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadJSON}
              className="min-h-[38px] px-3 py-1.5 bg-[#161D26] hover:bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-300 hover:text-white flex items-center gap-1.5 transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-purple-400" />
              <span>JSON</span>
            </button>

            {confirmClear ? (
              <div className="flex items-center gap-1.5 bg-red-950/60 px-2 py-1 rounded-lg border border-red-500/50 text-xs">
                <span className="text-red-200">Wyczyścić?</span>
                <button
                  type="button"
                  onClick={() => {
                    clearLogs();
                    setConfirmClear(false);
                  }}
                  className="px-2 py-0.5 bg-red-600 hover:bg-red-500 text-white font-semibold rounded"
                >
                  Tak
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="px-2 py-0.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded"
                >
                  Nie
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="min-h-[38px] px-3 py-1.5 bg-red-950/30 hover:bg-red-950/60 border border-red-500/30 rounded-lg text-xs text-red-300 flex items-center gap-1.5 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Wyczyść</span>
              </button>
            )}
          </div>
        )}
      </div>

      {copiedStatus && (
        <div className="mb-3 p-2.5 bg-emerald-950/50 border border-emerald-500/40 rounded-lg text-xs text-emerald-200 flex items-center gap-2">
          <Check className="w-4 h-4 text-emerald-400" />
          <span>{copiedStatus}</span>
        </div>
      )}

      {showNoteInput && (
        <form
          onSubmit={handleAddNote}
          className="mb-4 p-3.5 bg-[#0D1117] border border-slate-700 rounded-lg space-y-2.5"
        >
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="operator-note-textarea" className="font-semibold text-slate-200">
              Nowa notatka operacyjna
            </label>
            <button
              type="button"
              onClick={() => setShowNoteInput(false)}
              className="text-slate-400 hover:text-slate-200"
            >
              Anuluj
            </button>
          </div>
          <textarea
            id="operator-note-textarea"
            value={newNoteText}
            onChange={(e) => setNewNoteText(e.target.value)}
            placeholder="np. Brama od strony północnej zamknięta, obejście ścieżką wzdłuż ogrodzenia..."
            rows={2}
            className="w-full bg-[#161D26] border border-slate-700 focus:border-emerald-500 rounded-lg p-2.5 text-xs sm:text-sm text-slate-100 outline-none"
            autoFocus
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-slate-400 font-mono tabular-nums">
              {userPosition
                ? `GPS: ${userPosition.lat.toFixed(5)}, ${userPosition.lng.toFixed(5)}`
                : 'Brak aktywnego GPS (zapis bez współrzędnych)'}
            </span>
            <button
              type="submit"
              disabled={!newNoteText.trim()}
              className="min-h-[38px] px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-slate-950 font-semibold text-xs rounded-lg flex items-center gap-1.5"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Zapisz notatkę</span>
            </button>
          </div>
        </form>
      )}

      {/* Filter Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto pb-3 mb-3 border-b border-slate-800 text-xs">
        {filterTabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveFilter(tab.id)}
            className={`px-3 py-1.5 rounded-lg font-medium whitespace-nowrap transition-colors ${
              activeFilter === tab.id
                ? 'bg-emerald-600 text-slate-950'
                : 'bg-[#0D1117] text-slate-400 hover:text-slate-100 border border-slate-800'
            }`}
          >
            {tab.label} ({tab.count})
          </button>
        ))}
      </div>

      {/* Feed */}
      {filteredLogs.length === 0 ? (
        <div className="p-8 text-center border border-dashed border-slate-800 rounded-lg bg-[#0D1117]">
          <ScrollText className="w-7 h-7 text-slate-600 mx-auto mb-2" />
          <p className="text-sm text-slate-300 font-medium mb-1">
            Brak zdarzeń w wybranej kategorii
          </p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Zdarzenia zapisują się automatycznie podczas wyboru celu, weryfikacji 5M, zbliżeń GPS
            oraz po ręcznym zapisaniu punktu kontrolnego.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
          {filteredLogs.map((log) => {
            const meta = getTypeMeta(log.type, log.confidence);
            return (
              <div
                key={log.id}
                className="p-3.5 bg-[#0D1117] border border-slate-800 hover:border-slate-700 rounded-lg transition-colors text-xs group"
              >
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`inline-flex items-center gap-1 font-semibold ${meta.color}`}>
                      {meta.icon}
                      <span>{meta.label}</span>
                    </span>
                    <span className="text-slate-600">·</span>
                    <span className="font-semibold text-slate-100">{log.title}</span>
                  </div>

                  <div className="flex items-center gap-2 text-slate-500 shrink-0 font-mono tabular-nums">
                    <span className="flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      <span>{formatLogTime(log.timestamp)}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => removeLog(log.id)}
                      className="opacity-60 group-hover:opacity-100 hover:text-red-400 transition-opacity p-0.5"
                      title="Usuń wpis"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {log.details && (
                  <p className="text-slate-300 text-xs leading-relaxed mb-2">{log.details}</p>
                )}

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400 font-mono tabular-nums">
                  {log.coordinates && (
                    <a
                      href={`https://www.google.com/maps?q=${log.coordinates.lat},${log.coordinates.lng}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-cyan-400 hover:underline"
                    >
                      <span>
                        {log.coordinates.lat.toFixed(5)}, {log.coordinates.lng.toFixed(5)}
                      </span>
                      <ExternalLink className="w-3 h-3 opacity-70" />
                    </a>
                  )}

                  {log.targetDistanceMeters !== undefined && log.targetDistanceMeters !== null && (
                    <span className="text-emerald-400">
                      Dystans: {formatDistance(log.targetDistanceMeters)}
                    </span>
                  )}

                  {log.targetName && <span className="font-sans text-slate-500">Cel: {log.targetName}</span>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
