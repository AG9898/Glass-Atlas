import { describe, expect, it } from 'vitest';
import { DATE_BUTTON, placeDates } from './timeline';

const DAY = 86_400_000;
const place = (days: number[], width: number) => placeDates(days.map((day) => day * DAY), width);
const half = DATE_BUTTON.width / 2;

describe('placeDates', () => {
  it('spaces days by the time between them, from one end to the other', () => {
    const places = place([0, 10, 40], 850);
    expect(places.map(({ x }) => x)).toEqual([25, 225, 825]);
    expect(places).toEqual(places.map(({ x }) => ({ x, buttonX: x, row: 0 })));
  });

  it('keeps days where they are when their buttons have to move', () => {
    const places = place([0, 200, 201, 400], 850);
    expect(places.map(({ x }) => Math.round(x))).toEqual([25, 425, 427, 825]);
    const [, a, b] = places;
    expect(b.buttonX - a.buttonX).toBeCloseTo(DATE_BUTTON.width + 3);
    expect((a.buttonX + b.buttonX) / 2).toBeCloseTo((a.x + b.x) / 2); // centred on their days
  });

  it('puts notes from one day in the middle, with their buttons on either side', () => {
    const places = place([5, 5, 5], 500);
    expect(places.map(({ x }) => x)).toEqual([250, 250, 250]);
    expect(places.map(({ buttonX }) => buttonX)).toEqual([197, 250, 303]);
  });

  it('uses a second row only when one is too short', () => {
    const rows = (width: number) => place([0, 1, 2, 3, 4, 5, 6], width).map(({ row }) => row);
    expect(rows(368)).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(rows(367)).toEqual([0, 1, 0, 1, 0, 1, 0]);
  });

  const crowds: [string, number[]][] = [
    ['one day', [0, 0, 0, 0, 0, 0, 0]],
    ['the start', [0, 1, 1, 2, 3, 3, 900]],
    ['the end', [0, 895, 896, 897, 898, 899, 900]],
    ['the middle', [0, 449, 450, 450, 451, 452, 900]],
    ['both ends', [0, 1, 2, 3, 898, 899, 900]],
    ['two days', [0, 1]],
  ];
  it.each(crowds)('keeps every button whole, on the line and in order: %s', (_name, days) => {
    for (const width of [264, 300, 367, 368, 440, 894]) {
      const places = place(days, width);
      for (const row of [0, 1]) {
        const buttons = places.filter((p) => p.row === row).map(({ buttonX }) => buttonX);
        buttons.forEach((x, i) => {
          expect(x).toBeGreaterThanOrEqual(half - 0.001);
          expect(x).toBeLessThanOrEqual(width - half + 0.001);
          if (i > 0) expect(x - buttons[i - 1]).toBeGreaterThanOrEqual(DATE_BUTTON.width + 3 - 0.001);
        });
      }
    }
  });
});
