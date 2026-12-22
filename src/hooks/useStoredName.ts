import { useCallback, useState } from 'react';

export const PLAYER_NAME_STORAGE_KEY = 'modern-art-player-name';

const MAX_PLAYER_NAME_LENGTH = 20;

function normalizePlayerName(name: string): string {
  return name.trim().slice(0, MAX_PLAYER_NAME_LENGTH);
}

export function readStoredPlayerName(): string {
  if (typeof window === 'undefined') return '';
  try {
    const raw = window.localStorage.getItem(PLAYER_NAME_STORAGE_KEY);
    return raw ? normalizePlayerName(raw) : '';
  } catch {
    return '';
  }
}

export function writeStoredPlayerName(name: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PLAYER_NAME_STORAGE_KEY, normalizePlayerName(name));
  } catch {
    // Ignore storage quota / privacy mode errors.
  }
}

export interface UseStoredNameResult {
  name: string;
  setName: (next: string) => void;
  saveName: (next?: string) => string;
}

export function useStoredName(): UseStoredNameResult {
  const [name, setNameState] = useState<string>(() => readStoredPlayerName());

  const setName = useCallback((next: string) => {
    setNameState(next);
  }, []);

  const saveName = useCallback(
    (next?: string) => {
      const normalized = normalizePlayerName(next ?? name);
      setNameState(normalized);
      writeStoredPlayerName(normalized);
      return normalized;
    },
    [name],
  );

  return { name, setName, saveName };
}
