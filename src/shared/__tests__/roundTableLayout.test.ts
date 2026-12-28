import { describe, expect, it } from 'vitest';
import { BEE_ACCESSORY_PALETTE, computeRoundTableSeats } from '../roundTableLayout';

const DEFAULT_CX = 50;
const DEFAULT_CY = 53;
const CANVAS_W = 1200;
const CANVAS_H = 324;

describe('roundTableLayout', () => {
  it('returns an empty array for zero or negative player counts', () => {
    expect(computeRoundTableSeats(0)).toEqual([]);
    expect(computeRoundTableSeats(-1)).toEqual([]);
    expect(computeRoundTableSeats(-5)).toEqual([]);
  });

  it('positions 3 to 10 seats clockwise from 12 o’clock without clipping or overlap', () => {
    for (let n = 3; n <= 10; n++) {
      const seats = computeRoundTableSeats(n);
      expect(seats).toHaveLength(n);

      // Sequential seatIndex 0..N-1
      expect(seats.map((s) => s.seatIndex)).toEqual(Array.from({ length: n }, (_, i) => i));

      // Seat 0 starts at 12 o'clock
      expect(seats[0].xPct).toBeCloseTo(DEFAULT_CX, 1);
      expect(seats[0].yPct).toBeLessThan(DEFAULT_CX);

      // Bounds check (no edge clipping) & bubbleAlign rules
      for (const seat of seats) {
        expect(seat.xPct).toBeGreaterThanOrEqual(4);
        expect(seat.xPct).toBeLessThanOrEqual(96);
        expect(seat.yPct).toBeGreaterThanOrEqual(8);
        expect(seat.yPct).toBeLessThanOrEqual(94);

        const expectedAlign = seat.xPct < 18 ? 'left' : seat.xPct > 82 ? 'right' : 'center';
        expect(seat.bubbleAlign).toBe(expectedAlign);
        expect(seat.half).toBe(seat.yPct <= DEFAULT_CY ? 'top' : 'bottom');
      }

      // Angles progress strictly clockwise around the ellipse center
      const angles = seats.map((s) => Math.atan2(s.yPct - DEFAULT_CY, s.xPct - DEFAULT_CX));
      let totalSweep = 0;
      for (let i = 0; i < n; i++) {
        const a0 = angles[i];
        const a1 = angles[(i + 1) % n];
        const step = (a1 - a0 + 2 * Math.PI) % (2 * Math.PI);
        expect(step, `non-clockwise step for N=${n} at seat ${i}`).toBeGreaterThan(0);
        expect(step, `reversed/oversized step for N=${n} at seat ${i}`).toBeLessThan(Math.PI);
        totalSweep += step;
      }
      expect(totalSweep).toBeCloseTo(2 * Math.PI, 4);

      // Minimum Euclidean distance between adjacent seats on a 1200x324 canvas
      let minDist = Infinity;
      for (let i = 0; i < n; i++) {
        const a = seats[i];
        const b = seats[(i + 1) % n];
        const dx = ((b.xPct - a.xPct) / 100) * CANVAS_W;
        const dy = ((b.yPct - a.yPct) / 100) * CANVAS_H;
        const dist = Math.hypot(dx, dy);
        if (dist < minDist) minDist = dist;
      }
      expect(minDist, `adjacent seats too close for N=${n}`).toBeGreaterThan(115);
    }
  });

  it('defines 10 unique bee accessories with valid hex colors', () => {
    expect(BEE_ACCESSORY_PALETTE).toHaveLength(10);

    const accessories = new Set(BEE_ACCESSORY_PALETTE.map((entry) => entry.accessory));
    expect(accessories.size).toBe(10);

    for (const entry of BEE_ACCESSORY_PALETTE) {
      expect(entry.accessory.trim().length).toBeGreaterThan(0);
      expect(entry.color).toMatch(/^#[0-9a-fA-F]{6}$/);
    }
  });
});
