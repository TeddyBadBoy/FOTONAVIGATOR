import { MissionLogEntry } from '../types';
import { escapeXml } from './geo';

export const MISSION_LOG_STORAGE_KEY = 'osint_navigator_mission_log_v1';
const MAX_LOG_ENTRIES = 120;

/**
 * Safely load mission log entries from localStorage.
 */
export function getStoredMissionLogs(): MissionLogEntry[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return [];
    }
    const raw = localStorage.getItem(MISSION_LOG_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed;
    }
    return [];
  } catch (err) {
    console.warn('[MissionLog] Failed to read from localStorage:', err);
    return [];
  }
}

/**
 * Safely save mission log entries array to localStorage.
 */
export function saveMissionLogs(logs: MissionLogEntry[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const trimmed = logs.slice(0, MAX_LOG_ENTRIES);
    localStorage.setItem(MISSION_LOG_STORAGE_KEY, JSON.stringify(trimmed));
  } catch (err) {
    console.warn('[MissionLog] Failed to save to localStorage:', err);
  }
}

/**
 * Create a new log entry and prepend it to storage.
 */
export function appendMissionLog(
  entry: Omit<MissionLogEntry, 'id' | 'timestamp'> & { timestamp?: number }
): MissionLogEntry {
  const newEntry: MissionLogEntry = {
    ...entry,
    id: `log_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    timestamp: entry.timestamp || Date.now(),
    // Safeguard photoSnippet size for localStorage
    photoSnippet:
      entry.photoSnippet && entry.photoSnippet.length > 50000
        ? entry.photoSnippet.substring(0, 50000)
        : entry.photoSnippet,
  };

  try {
    const existing = getStoredMissionLogs();
    const updated = [newEntry, ...existing];
    saveMissionLogs(updated);

    // Dispatch a custom event so any listener components update immediately
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('mission-log-updated', { detail: { newEntry, total: updated.length } })
      );
    }
  } catch (err) {
    console.warn('[MissionLog] Error appending log:', err);
  }

  return newEntry;
}

/**
 * Clear all mission logs from localStorage.
 */
export function clearStoredMissionLogs(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      localStorage.removeItem(MISSION_LOG_STORAGE_KEY);
      window.dispatchEvent(new CustomEvent('mission-log-updated', { detail: { total: 0 } }));
    }
  } catch (err) {
    console.warn('[MissionLog] Error clearing logs:', err);
  }
}

/**
 * Format a timestamp into HH:MM:SS or DD.MM HH:MM
 */
export function formatLogTime(timestamp: number): string {
  const d = new Date(timestamp);
  const pad = (n: number) => n.toString().padStart(2, '0');
  const hours = pad(d.getHours());
  const minutes = pad(d.getMinutes());
  const seconds = pad(d.getSeconds());
  return `${hours}:${minutes}:${seconds}`;
}

/**
 * Export mission logs as formatted plain text.
 */
export function exportLogsToText(logs: MissionLogEntry[]): string {
  let out = `========================================\n`;
  out += `OSINT NAVIGATOR · MISSION LOG EXPORT\n`;
  out += `Wygenerowano: ${new Date().toLocaleString('pl-PL')}\n`;
  out += `Liczba zdarzeń: ${logs.length}\n`;
  out += `========================================\n\n`;

  logs.forEach((log, index) => {
    const time = new Date(log.timestamp).toLocaleString('pl-PL');
    out += `[#${logs.length - index}] ${time} | [${log.type.toUpperCase()}]\n`;
    out += `Tytuł: ${log.title}\n`;
    if (log.details) out += `Szczegóły: ${log.details}\n`;
    if (log.confidence !== undefined) out += `Pewność: ${log.confidence}%\n`;
    if (log.targetDistanceMeters !== undefined && log.targetDistanceMeters !== null) {
      out += `Dystans do celu: ${Math.round(log.targetDistanceMeters)} m\n`;
    }
    if (log.coordinates) {
      out += `Pozycja GPS: ${log.coordinates.lat.toFixed(6)}, ${log.coordinates.lng.toFixed(6)}`;
      if (log.coordinates.accuracy) out += ` (±${Math.round(log.coordinates.accuracy)}m)`;
      out += `\nGoogle Maps: https://www.google.com/maps?q=${log.coordinates.lat},${log.coordinates.lng}\n`;
    }
    out += `----------------------------------------\n`;
  });

  return out;
}

/**
 * Export GPS checkpoints & points as GPX standard format.
 */
export function exportLogsToGPX(logs: MissionLogEntry[]): string {
  const waypoints = logs.filter(
    (l) =>
      l.coordinates !== undefined &&
      typeof l.coordinates.lat === 'number' &&
      typeof l.coordinates.lng === 'number' &&
      Number.isFinite(l.coordinates.lat) &&
      Number.isFinite(l.coordinates.lng)
  );

  let gpx = `<?xml version="1.0" encoding="UTF-8"?>\n`;
  gpx += `<gpx version="1.1" creator="OSINT Navigator" xmlns="http://www.topografix.com/GPX/1/1">\n`;
  gpx += `  <metadata>\n    <name>OSINT Mission Log Track</name>\n    <time>${new Date().toISOString()}</time>\n  </metadata>\n`;

  waypoints.forEach((wp) => {
    const lat = wp.coordinates!.lat;
    const lng = wp.coordinates!.lng;
    const time = new Date(wp.timestamp).toISOString();
    const name = escapeXml(wp.title);
    const desc = escapeXml(wp.details || '');

    gpx += `  <wpt lat="${lat}" lon="${lng}">\n`;
    gpx += `    <name>${name}</name>\n`;
    gpx += `    <desc>${desc}</desc>\n`;
    gpx += `    <time>${time}</time>\n`;
    gpx += `    <type>${escapeXml(wp.type)}</type>\n`;
    gpx += `  </wpt>\n`;
  });

  gpx += `</gpx>`;
  return gpx;
}
