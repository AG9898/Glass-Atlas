// Works out how much room SVG elements take, for Mermaid. jsdom has no layout, so getBBox() and
// getComputedTextLength() don't exist there. Shapes are read from their attributes. Text is estimated
// from its length, a little wide so that labels fit whatever font the page uses.

export type Box = { x: number; y: number; width: number; height: number };

const LETTER_WIDTH = 0.58; // of the font size
const LINE_HEIGHT = 1.1;
const CENTRED_LABELS = '[id*="-flowchart-"] .label'; // by Mermaid's CSS, not an attribute
const NOT_DRAWN = new Set(['defs', 'marker', 'style', 'title', 'desc', 'clippath', 'lineargradient']);

const numbers = (value: string | null) => (value?.match(/-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/gi) ?? []).map(Number);
const number = (element: Element, name: string) => numbers(element.getAttribute(name))[0] ?? 0;

function fromPoints(points: [number, number][]): Box | null {
  if (points.length === 0) return null;
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

const corners = ({ x, y, width, height }: Box): [number, number][] => [
  [x, y],
  [x + width, y + height],
];

function fontSize(element: Element | null): number {
  for (let at = element; at; at = at.parentElement) {
    const written = at.getAttribute('font-size') ?? /font-size:\s*([\d.]+)px/.exec(at.getAttribute('style') ?? '')?.[1];
    if (written) return parseFloat(written) || 16;
  }
  return 16;
}

export function textWidth(element: Element): number {
  return (element.textContent ?? '').trim().length * fontSize(element) * LETTER_WIDTH;
}

function textBox(element: Element): Box | null {
  const lines = [...element.children].filter(({ tagName }) => tagName.toLowerCase() === 'tspan');
  const rows = lines.length > 0 ? lines : [element];
  const width = Math.max(...rows.map(textWidth));
  if (width === 0) return null;

  const size = fontSize(element);
  const start = element.hasAttribute('x') ? number(element, 'x') : number(rows[0], 'x');
  const anchor = element.closest(CENTRED_LABELS)
    ? 'middle'
    : (element.getAttribute('text-anchor') ??
      rows[0].getAttribute('text-anchor') ??
      element.getAttribute('style'));
  const x = anchor?.includes('middle') ? start - width / 2 : anchor?.includes('end') ? start - width : start;
  // Mermaid sets its own labels in em from zero, and other text on a baseline
  const y = rows[0].getAttribute('y')?.endsWith('em') ? 0 : number(element, 'y') - size;
  return { x, y, width, height: rows.length * size * LINE_HEIGHT };
}

/** The points a path goes through, with its control points: never smaller than the path itself. */
function pathPoints(path: string): [number, number][] {
  const points: [number, number][] = [];
  let x = 0;
  let y = 0;
  for (const [, command, rest] of path.matchAll(/([a-z])([^a-z]*(?:e-?\d+[^a-z]*)*)/gi)) {
    const kind = command.toUpperCase();
    const relative = command !== kind;
    const values = numbers(rest);
    const size = { H: 1, V: 1, A: 7, C: 6, S: 4, Q: 4 }[kind] ?? 2;
    for (let i = 0; i + size <= values.length; i += size) {
      const step = values.slice(i, i + size);
      const [fromX, fromY] = relative ? [x, y] : [0, 0];
      if (kind === 'H') x = fromX + step[0];
      else if (kind === 'V') y = fromY + step[0];
      else {
        // An arc's first five values are not points
        for (let j = kind === 'A' ? 5 : 0; j < size; j += 2) {
          points.push([(x = fromX + step[j]), (y = fromY + step[j + 1])]);
        }
      }
      points.push([x, y]);
    }
  }
  return points;
}

function shapeBox(element: Element): Box | null {
  const at = (name: string) => number(element, name);
  switch (element.tagName.toLowerCase()) {
    case 'text':
    case 'tspan':
      return textBox(element);
    case 'rect':
    case 'image':
    case 'foreignobject': {
      const box = { x: at('x'), y: at('y'), width: at('width'), height: at('height') };
      return box.width || box.height ? box : null;
    }
    case 'circle':
    case 'ellipse': {
      const rx = at('r') || at('rx');
      const ry = at('r') || at('ry');
      return { x: at('cx') - rx, y: at('cy') - ry, width: 2 * rx, height: 2 * ry };
    }
    case 'line':
      return fromPoints([
        [at('x1'), at('y1')],
        [at('x2'), at('y2')],
      ]);
    case 'polygon':
    case 'polyline': {
      const values = numbers(element.getAttribute('points'));
      return fromPoints(values.flatMap((x, i) => (i % 2 === 0 ? [[x, values[i + 1] ?? 0]] : [])));
    }
    case 'path':
      return fromPoints(pathPoints(element.getAttribute('d') ?? ''));
    default:
      return groupBox(element);
  }
}

function groupBox(group: Element): Box | null {
  return fromPoints(
    [...group.children].flatMap((child) => {
      if (NOT_DRAWN.has(child.tagName.toLowerCase())) return [];
      const box = shapeBox(child);
      if (!box) return [];
      const move = /translate\(([^)]*)\)/.exec(child.getAttribute('transform') ?? '');
      const [dx = 0, dy = 0] = numbers(move?.[1] ?? null);
      return corners({ ...box, x: box.x + dx, y: box.y + dy });
    }),
  );
}

/** The element's box in its own coordinates, like getBBox(). Turned elements are read as unturned. */
export function svgBox(element: Element): Box {
  return shapeBox(element) ?? { x: 0, y: 0, width: 0, height: 0 };
}
