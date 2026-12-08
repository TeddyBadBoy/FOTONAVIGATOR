export interface TargetLocation {
  id: string;
  name: string;
  codeName?: string;
  lat: number;
  lng: number;
  altitude?: number;
  altitudeUncertainty?: number;
  accuracyMeters?: number;
  stampLanguage?: string;
  stampApp?: string;
  rawStampText?: string;
  description?: string;
  hint?: string;
  referenceImageUrl: string;
  targetPointClue?: string;
  isCustomSaved?: boolean;
}

export interface Coordinates {
  lat: number;
  lng: number;
  accuracy?: number;
  altitude?: number | null;
  speed?: number | null;
  heading?: number | null;
  timestamp?: number;
}

export interface CheckpointAnalysis {
  drzewa: string[];
  korzenie: string[];
  trawniki: string[];
  chodniki: string[];
  inne: string[];
}

export interface DirectionalValidationGate {
  wykryty_kierunek: 'N' | 'S' | 'E' | 'W' | string;
  uzasadnienie: string;
  pewnosc_dopasowania_procent: number;
  sektor_katowy?: string;
  kierunek_pelna_nazwa?: string;
  kierunek_zgodny_z_referencja?: boolean;
}

export interface HeatmapPoint {
  id: string;
  x: number; // 0..1 normalized X coordinate
  y: number; // 0..1 normalized Y coordinate
  kategoria: 'drzewa' | 'korzenie' | 'trawniki' | 'chodniki' | 'inne' | 'cel' | string;
  opis: string;
  waga?: number; // 0..1 intensity / confidence
  promien?: number;
}

export interface AnchorCorrespondencePair {
  id: string;
  label: string;
  category: 'crack' | 'roof' | 'wall' | 'vegetation' | 'skyline' | 'other' | string;
  refX: number; // 0..1 on reference image
  refY: number; // 0..1 on reference image
  currX: number; // 0..1 on candidate image
  currY: number; // 0..1 on candidate image
  confidence?: number; // 0..100
}

export interface PinpointTransferResult {
  refTarget: { x: number; y: number } | null;
  currTarget: { x: number; y: number } | null;
  relativeAnchor: string;
  estimatedPrecisionCm?: number;
  transferRationale: string;
}

export type TriageStatus = 'MATCH' | 'MOŻLIWE' | 'ODRZUT';

export interface VisionVerificationResponse {
  analiza_checkpointow?: CheckpointAnalysis;
  bramka_walidacyjna?: DirectionalValidationGate;
  status_walidacji?: 'ZAAKCEPTOWANO' | 'ODRZUCONO' | string;
  punkty_heatmapy?: HeatmapPoint[];

  triageStatus?: TriageStatus;
  structuralInvariants?: string[];
  ignoredDistractors?: string[];
  anchorPairs?: AnchorCorrespondencePair[];
  pinpointTransfer?: PinpointTransferResult;
  orientationNote?: string;

  confidence: number;
  verdict: string;
  samePlace: boolean;
  hint: string;
  architecture: string;
  entrancePath: string;
  vegetation: string;
  fixedObjects: string;
  viewpoint: string;
  stableLandmarks: string;
  conflicts: string;
  targetVisible: boolean;
  target?: {
    x: number;
    y: number;
  } | null;
  rawText?: string;
  modelUsed?: string;
  error?: string;
  fallback?: boolean;
}

export interface GroundTruthEvaluationResponse {
  verdict: 'PASS' | 'FAIL';
  groundTruthPoint: { x: number; y: number } | null;
  predictedPoint: { x: number; y: number } | null;
  deviationPercent: number;
  estimatedDeviationCm: number;
  summary: string;
  decisiveFeatures: string[];
  failureReasons: string[];
  modelUsed?: string;
}

export interface AreaIntelResponse {
  brief: string;
  sources: Array<{ title: string; uri: string }>;
  modelUsed?: string;
  generatedAt?: string;
  error?: string;
}

export type MissionLogType =
  | 'target_set'
  | 'gps_checkpoint'
  | 'proximity_alert'
  | 'landmark_match'
  | 'osint_discovery'
  | 'operator_note';

export interface MissionLogEntry {
  id: string;
  timestamp: number;
  type: MissionLogType;
  title: string;
  details?: string;
  coordinates?: {
    lat: number;
    lng: number;
    accuracy?: number;
  };
  targetName?: string;
  targetDistanceMeters?: number | null;
  confidence?: number;
  samePlace?: boolean;
  photoSnippet?: string;
  metadata?: Record<string, any>;
}

export type AiModelPreference =
  | 'auto'
  | 'gemini-3.1-flash-lite'
  | 'gemini-4-hydrogen'
  | 'offline';

