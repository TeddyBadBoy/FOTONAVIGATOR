/**
 * Persistent localStorage storage for user-saved custom OSINT targets.
 */

import { TargetLocation } from '../types';

const SAVED_TARGETS_STORAGE_KEY = 'osint_navigator_saved_targets_v1';
const MAX_SAVED_TARGETS = 16;

export function getSavedTargets(): TargetLocation[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(SAVED_TARGETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is TargetLocation =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.name === 'string' &&
        typeof item.lat === 'number' &&
        typeof item.lng === 'number'
    );
  } catch (err) {
    console.warn('[SavedTargets] Failed to read saved targets:', err);
    return [];
  }
}

export function saveCustomTarget(target: Omit<TargetLocation, 'id' | 'isCustomSaved'>): TargetLocation[] {
  const existing = getSavedTargets();

  // Keep storage lean: if image is a massive data URI, avoid overflowing localStorage
  const safeImage =
    target.referenceImageUrl && target.referenceImageUrl.length > 180_000
      ? ''
      : target.referenceImageUrl;

  const newTarget: TargetLocation = {
    ...target,
    id: `saved_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    referenceImageUrl: safeImage,
    isCustomSaved: true,
  };

  // Deduplicate by near-identical coordinates + name
  const filtered = existing.filter(
    (t) =>
      !(
        t.name.toLowerCase() === newTarget.name.toLowerCase() &&
        Math.abs(t.lat - newTarget.lat) < 0.0001 &&
        Math.abs(t.lng - newTarget.lng) < 0.0001
      )
  );

  const updated = [newTarget, ...filtered].slice(0, MAX_SAVED_TARGETS);

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(SAVED_TARGETS_STORAGE_KEY, JSON.stringify(updated));
    }
  } catch (err) {
    console.warn('[SavedTargets] Storage quota exceeded, retrying without inline image:', err);
    try {
      const lean = updated.map((t) => ({ ...t, referenceImageUrl: '' }));
      window.localStorage.setItem(SAVED_TARGETS_STORAGE_KEY, JSON.stringify(lean));
      return lean;
    } catch {
      return existing;
    }
  }

  return updated;
}

export function deleteSavedTarget(id: string): TargetLocation[] {
  const existing = getSavedTargets();
  const updated = existing.filter((t) => t.id !== id);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(SAVED_TARGETS_STORAGE_KEY, JSON.stringify(updated));
    }
  } catch (err) {
    console.warn('[SavedTargets] Failed to delete target:', err);
  }
  return updated;
}
