import { useEffect, useState } from 'react';
import { formatSeconds } from '../shared/timers';
import { ActiveTimer } from '../shared/types';

export interface CountdownState {
  remainingMs: number;
  progress: number; // 1 -> 0
  formatted: string;
  urgent: boolean;
  paused: boolean;
}

export function useCountdown(timer: ActiveTimer | null): CountdownState | null {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!timer || timer.paused) return;
    setNow(Date.now());
    const id = window.setInterval(() => {
      setNow(Date.now());
    }, 100);
    return () => window.clearInterval(id);
  }, [timer?.id, timer?.endsAt, timer?.paused]);

  if (!timer) return null;
  const paused = Boolean(timer.paused);
  const remainingMs = paused
    ? Math.max(0, timer.pausedRemainingMs ?? 0)
    : Math.max(0, timer.endsAt - now);
  const progress = timer.durationMs > 0 ? Math.min(1, remainingMs / timer.durationMs) : 0;
  return {
    remainingMs,
    progress,
    formatted: formatSeconds(remainingMs),
    urgent: !paused && timer.kind !== 'BEAT' && remainingMs <= 3000,
    paused,
  };
}
