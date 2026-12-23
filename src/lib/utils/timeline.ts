// Where a timeline puts its dates. Client-safe and pure.

/** Width and height of a date's button, in pixels. */
export const DATE_BUTTON = { width: 50, height: 44 };
const STEP = DATE_BUTTON.width + 3;

export type DatePlace = {
  /** The day itself. */
  x: number;
  /** The middle of its button: right under the day, or as near to it as the other buttons allow. */
  buttonX: number;
  row: number;
};

/**
 * Places dates on a line `width` pixels long, oldest first, with the first and last day at its ends.
 * Buttons never overlap. When one row can't hold them all, every other one goes in a second row.
 */
export function placeDates(times: readonly number[], width: number): DatePlace[] {
  const first = times[0];
  const span = times[times.length - 1] - first;
  const start = DATE_BUTTON.width / 2;
  const room = width - DATE_BUTTON.width;
  const days = times.map((time) => start + (span > 0 ? (time - first) / span : 0.5) * room);
  const rows = (times.length - 1) * STEP > room ? 2 : 1;

  const places = days.map((x, i) => ({ x, buttonX: x, row: i % rows }));
  for (let row = 0; row < rows; row++) {
    const inRow = places.filter((place) => place.row === row);
    const spread = keepApart(inRow.map(({ x }) => x), start, start + room);
    inRow.forEach((place, i) => (place.buttonX = spread[i]));
  }
  return places;
}

/** Moves points as little as they need to be STEP apart between `min` and `max`. Keeps their order. */
function keepApart(points: readonly number[], min: number, max: number): number[] {
  const last = points.length - 1;
  // Moving only to the right, and only to the left. Halfway between, a crowd stays centred on its days.
  const right = [...points];
  for (let i = 1; i <= last; i++) right[i] = Math.max(right[i], right[i - 1] + STEP);
  const left = [...points];
  for (let i = last - 1; i >= 0; i--) left[i] = Math.min(left[i], left[i + 1] - STEP);
  return points.map((_, i) => {
    const middle = (left[i] + right[i]) / 2;
    return Math.min(Math.max(middle, min + i * STEP), max - (last - i) * STEP);
  });
}
