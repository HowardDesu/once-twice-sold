import { useEffect, useSyncExternalStore } from 'react';
import {
  HERO_ANIMATION_MANIFEST_URL,
  HeroAnimationSlotId,
  isValidLottieJson,
  LottieAnimationData,
  parseHeroAnimationManifest,
} from '../shared/heroAnimations';

const animationCache = new Map<HeroAnimationSlotId, LottieAnimationData>();
const listeners = new Set<() => void>();
let preloadStarted = false;
let cachedLoadedIds: HeroAnimationSlotId[] = [];

function notifyListeners(): void {
  cachedLoadedIds = Array.from(animationCache.keys()).sort();
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function preloadHeroAnimations(): void {
  if (preloadStarted || typeof window === 'undefined' || typeof fetch !== 'function') {
    return;
  }
  preloadStarted = true;

  void (async () => {
    try {
      const manifestRes = await fetch(HERO_ANIMATION_MANIFEST_URL, { cache: 'no-cache' });
      if (!manifestRes.ok) return;

      const rawManifest: unknown = await manifestRes.json();
      const mapped = parseHeroAnimationManifest(rawManifest);
      const entries = Object.entries(mapped) as Array<[HeroAnimationSlotId, string]>;
      if (entries.length === 0) return;

      await Promise.allSettled(
        entries.map(async ([slotId, url]) => {
          try {
            const res = await fetch(url);
            if (!res.ok) return;
            const json: unknown = await res.json();
            if (!isValidLottieJson(json)) return;
            animationCache.set(slotId, json);
            notifyListeners();
          } catch {
            // Ignore per-asset fetch or parse errors so SVG fallback stays active.
          }
        })
      );
    } catch {
      // Ignore offline, missing manifest, or parse errors so SVG fallback stays active.
    }
  })();
}

export function getHeroAnimationData(slotId: HeroAnimationSlotId): LottieAnimationData | null {
  return animationCache.get(slotId) ?? null;
}

export function getLoadedHeroAnimationIds(): HeroAnimationSlotId[] {
  return cachedLoadedIds;
}

export function useHeroAnimationData(slotId: HeroAnimationSlotId): LottieAnimationData | null {
  useEffect(() => {
    preloadHeroAnimations();
  }, []);

  return useSyncExternalStore(
    subscribe,
    () => getHeroAnimationData(slotId),
    () => null
  );
}

export function useLoadedHeroAnimationIds(): HeroAnimationSlotId[] {
  useEffect(() => {
    preloadHeroAnimations();
  }, []);

  return useSyncExternalStore(
    subscribe,
    getLoadedHeroAnimationIds,
    () => EMPTY_IDS
  );
}

const EMPTY_IDS: HeroAnimationSlotId[] = [];
