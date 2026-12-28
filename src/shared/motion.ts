import confetti from 'canvas-confetti';
import type { Transition, Variants } from 'motion/react';

export const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

export const SPRINGS = {
  snappy: { type: 'spring', stiffness: 460, damping: 32, mass: 0.8 } satisfies Transition,
  card: { type: 'spring', stiffness: 320, damping: 26, mass: 0.9 } satisfies Transition,
  gentle: { type: 'spring', stiffness: 220, damping: 24, mass: 1 } satisfies Transition,
  gavel: { type: 'spring', stiffness: 580, damping: 22, mass: 0.75 } satisfies Transition,
} as const;

export const CARD_ENTER: Variants = {
  hidden: { opacity: 0, y: 28, scale: 0.9, rotate: -3 },
  visible: { opacity: 1, y: 0, scale: 1, rotate: 0, transition: SPRINGS.card },
  exit: { opacity: 0, y: -14, scale: 0.94, transition: { duration: 0.16, ease: EASE_OUT_EXPO } },
};

export const MODAL_POP: Variants = {
  hidden: { opacity: 0, scale: 0.92, y: 18 },
  visible: { opacity: 1, scale: 1, y: 0, transition: SPRINGS.snappy },
  exit: { opacity: 0, scale: 0.95, y: 10, transition: { duration: 0.16, ease: EASE_OUT_EXPO } },
};

export const LIST_ITEM_SPRING: Variants = {
  hidden: { opacity: 0, y: 12, scale: 0.97 },
  visible: { opacity: 1, y: 0, scale: 1, transition: SPRINGS.snappy },
  exit: { opacity: 0, x: -16, scale: 0.95, transition: { duration: 0.15 } },
};

export const BANNER_SLIDE: Variants = {
  hidden: { opacity: 0, y: -10, scale: 0.98 },
  visible: { opacity: 1, y: 0, scale: 1, transition: SPRINGS.snappy },
  exit: { opacity: 0, y: 8, scale: 0.98, transition: { duration: 0.14 } },
};

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return true;
  }
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

const DEFAULT_CONFETTI_COLORS = ['#DC2626', '#D97706', '#059669', '#2563EB', '#7C3AED', '#FACC15'];

function canLaunchConfetti(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (prefersReducedMotion()) return false;
  return typeof confetti === 'function';
}

export function fireSaleConfetti(accentColor?: string): void {
  if (!canLaunchConfetti()) return;
  try {
    const colors = accentColor
      ? [accentColor, '#FACC15', '#FFFDF7', '#1F2937']
      : DEFAULT_CONFETTI_COLORS;
    void confetti({
      particleCount: 42,
      spread: 62,
      startVelocity: 30,
      origin: { y: 0.58 },
      colors,
      ticks: 140,
      disableForReducedMotion: true,
    });
  } catch {
    // Ignore canvas errors in headless/restricted environments
  }
}

export function fireGameOverConfetti(colors?: string[]): void {
  if (!canLaunchConfetti()) return;
  try {
    const palette = colors && colors.length > 0 ? colors : DEFAULT_CONFETTI_COLORS;
    void confetti({
      particleCount: 70,
      angle: 60,
      spread: 58,
      origin: { x: 0.12, y: 0.65 },
      colors: palette,
      ticks: 220,
      disableForReducedMotion: true,
    });
    void confetti({
      particleCount: 70,
      angle: 120,
      spread: 58,
      origin: { x: 0.88, y: 0.65 },
      colors: palette,
      ticks: 220,
      disableForReducedMotion: true,
    });
    window.setTimeout(() => {
      if (!canLaunchConfetti()) return;
      try {
        void confetti({
          particleCount: 55,
          spread: 85,
          origin: { x: 0.5, y: 0.45 },
          colors: palette,
          ticks: 200,
          disableForReducedMotion: true,
        });
      } catch {
        // Ignore delayed canvas errors
      }
    }, 320);
  } catch {
    // Ignore canvas errors in headless/restricted environments
  }
}
