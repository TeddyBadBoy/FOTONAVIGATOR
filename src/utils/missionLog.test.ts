import {
  getStoredMissionLogs,
  saveMissionLogs,
  appendMissionLog,
  clearStoredMissionLogs,
  exportLogsToText,
  exportLogsToGPX,
  MISSION_LOG_STORAGE_KEY,
} from './missionLog';
import { MissionLogEntry } from '../types';

// Mock localStorage for node environment
const store: Record<string, string> = {};
const mockLocalStorage = {
  getItem: (key: string) => store[key] || null,
  setItem: (key: string, val: string) => {
    store[key] = val;
  },
  removeItem: (key: string) => {
    delete store[key];
  },
  clear: () => {
    for (const k in store) delete store[k];
  },
};

(global as any).localStorage = mockLocalStorage;
(global as any).window = {
  localStorage: mockLocalStorage,
  dispatchEvent: () => true,
};
(global as any).CustomEvent = class {
  constructor(public type: string, public detail: any) {}
};

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

console.log('Testing Mission Log Utility...');

// 1. Initial empty read
clearStoredMissionLogs();
const initial = getStoredMissionLogs();
assert(initial.length === 0, 'Initial logs should be empty');
console.log('  ✓ PASS: 1. Empty storage read');

// 2. Append GPS Checkpoint
const entry1 = appendMissionLog({
  type: 'gps_checkpoint',
  title: 'Punkt Kontrolny Alpha',
  details: 'Odczyt GPS wysokiej dokładności',
  coordinates: { lat: 52.185114, lng: 21.070855, accuracy: 4 },
  targetDistanceMeters: 45,
});

assert(entry1.id.startsWith('log_'), 'Entry should have generated id');
const logsAfter1 = getStoredMissionLogs();
assert(logsAfter1.length === 1, 'Should have 1 entry');
assert(logsAfter1[0].title === 'Punkt Kontrolny Alpha', 'Title should match');
console.log('  ✓ PASS: 2. Append GPS Checkpoint');

// 3. Append Landmark Match
const entry2 = appendMissionLog({
  type: 'landmark_match',
  title: 'Dopasowanie Wzorca AI: 96%',
  details: 'Wykryto spójność fasady, roślinności i geometrii',
  confidence: 96,
  samePlace: true,
  coordinates: { lat: 52.18512, lng: 21.07086 },
  targetDistanceMeters: 3.5,
});

const logsAfter2 = getStoredMissionLogs();
assert(logsAfter2.length === 2, 'Should have 2 entries');
assert(logsAfter2[0].id === entry2.id, 'Newest entry should be first');
console.log('  ✓ PASS: 3. Append Landmark Match');

// 4. Export to text & GPX
const textExport = exportLogsToText(logsAfter2);
assert(textExport.includes('OSINT NAVIGATOR · MISSION LOG EXPORT'), 'Text export should contain header');
assert(textExport.includes('Punkt Kontrolny Alpha'), 'Text export should contain entry title');
assert(textExport.includes('96%'), 'Text export should contain confidence');
console.log('  ✓ PASS: 4. Export logs to Plain Text');

const gpxExport = exportLogsToGPX(logsAfter2);
assert(gpxExport.includes('<gpx version="1.1"'), 'GPX should contain header');
assert(gpxExport.includes('lat="52.185114" lon="21.070855"'), 'GPX should contain waypoint coordinates');
console.log('  ✓ PASS: 5. Export logs to GPX XML format');

// 5. Clear logs
clearStoredMissionLogs();
const logsAfterClear = getStoredMissionLogs();
assert(logsAfterClear.length === 0, 'Should be empty after clear');
console.log('  ✓ PASS: 6. Clear stored mission logs');

console.log('ALL MISSION LOG TESTS PASSED SUCCESSFULLY!');
