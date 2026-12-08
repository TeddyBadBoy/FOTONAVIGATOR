import { useState, useEffect, useCallback } from 'react';
import { MissionLogEntry, MissionLogType } from '../types';
import {
  getStoredMissionLogs,
  appendMissionLog,
  clearStoredMissionLogs,
  saveMissionLogs,
} from '../utils/missionLog';

export function useMissionLog() {
  const [logs, setLogs] = useState<MissionLogEntry[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);

  // Load from local storage initially
  useEffect(() => {
    const loaded = getStoredMissionLogs();
    setLogs(loaded);
    setIsLoaded(true);

    const handleUpdate = () => {
      setLogs(getStoredMissionLogs());
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('mission-log-updated', handleUpdate);
      window.addEventListener('storage', handleUpdate);
    }

    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('mission-log-updated', handleUpdate);
        window.removeEventListener('storage', handleUpdate);
      }
    };
  }, []);

  const addLog = useCallback(
    (entry: Omit<MissionLogEntry, 'id' | 'timestamp'> & { timestamp?: number }) => {
      const created = appendMissionLog(entry);
      setLogs(getStoredMissionLogs());
      return created;
    },
    []
  );

  const removeLog = useCallback((id: string) => {
    setLogs((prev) => {
      const updated = prev.filter((item) => item.id !== id);
      saveMissionLogs(updated);
      return updated;
    });
  }, []);

  const clearLogs = useCallback(() => {
    clearStoredMissionLogs();
    setLogs([]);
  }, []);

  return {
    logs,
    isLoaded,
    addLog,
    removeLog,
    clearLogs,
  };
}
