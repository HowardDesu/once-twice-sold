export type BubbleAlign = 'center' | 'left' | 'right';

export interface RoundTableSeatPosition {
  seatIndex: number;
  xPct: number;
  yPct: number;
  angleRad: number;
  half: 'top' | 'bottom';
  bubbleAlign: BubbleAlign;
}

export type BeeAccessoryKind =
  | 'beret'
  | 'bowtie'
  | 'monocle'
  | 'scarf'
  | 'cap'
  | 'glasses'
  | 'ribbon'
  | 'tophat'
  | 'bandana'
  | 'flower';

export interface BeeAccessoryEntry {
  accessory: BeeAccessoryKind;
  color: string;
}

/**
 * 10 distinct high-contrast accessory + color pairings indexed by `seatIndex % 10`
 * so every seat P1..P10 is immediately distinguishable around the round table.
 */
export const BEE_ACCESSORY_PALETTE: readonly BeeAccessoryEntry[] = [
  { accessory: 'beret', color: '#e11d48' },
  { accessory: 'bowtie', color: '#2563eb' },
  { accessory: 'monocle', color: '#d97706' },
  { accessory: 'scarf', color: '#059669' },
  { accessory: 'cap', color: '#7c3aed' },
  { accessory: 'glasses', color: '#0891b2' },
  { accessory: 'ribbon', color: '#db2777' },
  { accessory: 'tophat', color: '#334155' },
  { accessory: 'bandana', color: '#ea580c' },
  { accessory: 'flower', color: '#c026d3' },
] as const;

const ARC_SAMPLES = 720;
// Reference aspect ratio of the TV oval arena (1200x324) so equal-arc-length
// spacing produces balanced visual distances around the wide ellipse without
// bunching seats at the left/right poles.
const REF_WIDTH = 1200;
const REF_HEIGHT = 324;

/**
 * Computes equal-arc-length seat positions around an ellipse starting at
 * 12 o'clock (`theta = -Math.PI / 2`) and progressing clockwise (`+theta`,
 * since screen `+y` points down).
 */
export function computeRoundTableSeats(
  count: number,
  rxPct = 42,
  ryPct = 36,
  cxPct = 50,
  cyPct = 53
): RoundTableSeatPosition[] {
  if (count <= 0) {
    return [];
  }

  const startTheta = -Math.PI / 2;
  const samples: Array<{ theta: number; xPct: number; yPct: number; arc: number }> = [
    {
      theta: startTheta,
      xPct: cxPct,
      yPct: cyPct - ryPct,
      arc: 0,
    },
  ];

  for (let i = 1; i <= ARC_SAMPLES; i += 1) {
    const theta = startTheta + (2 * Math.PI * i) / ARC_SAMPLES;
    const xPct = cxPct + rxPct * Math.cos(theta);
    const yPct = cyPct + ryPct * Math.sin(theta);
    const prev = samples[i - 1];
    const segLen = Math.hypot(
      ((xPct - prev.xPct) * REF_WIDTH) / 100,
      ((yPct - prev.yPct) * REF_HEIGHT) / 100
    );
    samples.push({ theta, xPct, yPct, arc: prev.arc + segLen });
  }

  const totalArc = samples[samples.length - 1].arc;
  const positions: RoundTableSeatPosition[] = [];
  let cursor = 0;

  for (let seatIndex = 0; seatIndex < count; seatIndex += 1) {
    const targetArc = (seatIndex / count) * totalArc;
    while (cursor < samples.length - 2 && samples[cursor + 1].arc < targetArc) {
      cursor += 1;
    }
    const a = samples[cursor];
    const b = samples[cursor + 1];
    const span = b.arc - a.arc;
    const t = span > 1e-9 ? (targetArc - a.arc) / span : 0;

    const xPct = a.xPct + (b.xPct - a.xPct) * t;
    const yPct = a.yPct + (b.yPct - a.yPct) * t;
    const angleRad = a.theta + (b.theta - a.theta) * t;
    const half: 'top' | 'bottom' = yPct <= cyPct ? 'top' : 'bottom';
    const bubbleAlign: BubbleAlign =
      xPct < 18 ? 'left' : xPct > 82 ? 'right' : 'center';

    positions.push({
      seatIndex,
      xPct,
      yPct,
      angleRad,
      half,
      bubbleAlign,
    });
  }

  return positions;
}
