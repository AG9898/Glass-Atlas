import { canUseSpatialMotion, type MotionPreferenceWindow } from './preferences';

export type WaveGridPaletteKey =
  | 'bg'
  | 'surface1'
  | 'surface2'
  | 'line1'
  | 'line2'
  | 'line3'
  | 'accent'
  | 'accentSecondary';

export type WaveGridPalette = Record<WaveGridPaletteKey, string>;

export type WaveGridPaletteDocument = {
  documentElement: object;
};

export type WaveGridStyleDeclaration = Pick<CSSStyleDeclaration, 'getPropertyValue'>;

export type WaveGridStyleReader = (
  element: WaveGridPaletteDocument['documentElement'],
) => WaveGridStyleDeclaration;

export const WAVE_GRID_PALETTE_TOKENS = {
  bg: '--color-bg',
  surface1: '--color-surface-1',
  surface2: '--color-surface-2',
  line1: '--color-line-1',
  line2: '--color-line-2',
  line3: '--color-line-3',
  accent: '--color-accent-500',
  accentSecondary: '--color-accent2-500',
} as const satisfies Record<WaveGridPaletteKey, string>;

export const WAVE_GRID_PALETTE_FALLBACKS = {
  bg: '#FFFFFF',
  surface1: '#F2F2F3',
  surface2: '#F2F2F3',
  line1: '#CECECF',
  line2: '#CECECF',
  line3: '#1B1C1F',
  accent: '#1B1C1F',
  accentSecondary: '#1B1C1F',
} as const satisfies WaveGridPalette;

export type WaveGridVariant = 'overlay' | 'compact';

export type WaveGridConfig = {
  columns: number;
  rows: number;
  width: number;
  depth: number;
  horizontalSubdivisions: number;
  verticalSubdivisions: number;
  amplitude: number;
  accentAmplitude: number;
  waveFrequencyX: number;
  waveFrequencyZ: number;
  waveSpeed: number;
  camera: {
    fov: number;
    near: number;
    far: number;
    x: number;
    y: number;
    z: number;
  };
};

/** Full-viewport config used by the route transition overlay and initial load screen. */
export const WAVE_GRID_OVERLAY_CONFIG = {
  columns: 18,
  rows: 9,
  width: 18,
  depth: 8.4,
  horizontalSubdivisions: 28,
  verticalSubdivisions: 14,
  amplitude: 0.34,
  accentAmplitude: 0.46,
  waveFrequencyX: 0.58,
  waveFrequencyZ: 0.78,
  waveSpeed: 0.00038,
  camera: {
    fov: 42,
    near: 0.1,
    far: 60,
    x: 0,
    y: 5.1,
    z: 9.2,
  },
} as const satisfies WaveGridConfig;

/** Small, dense config for the inline spinner (e.g. next to chat's "Searching notes…" state). */
export const WAVE_GRID_COMPACT_CONFIG = {
  columns: 8,
  rows: 5,
  width: 6,
  depth: 3.2,
  horizontalSubdivisions: 16,
  verticalSubdivisions: 10,
  amplitude: 0.26,
  accentAmplitude: 0.36,
  waveFrequencyX: 0.9,
  waveFrequencyZ: 1.1,
  waveSpeed: 0.00068,
  camera: {
    fov: 46,
    near: 0.1,
    far: 30,
    x: 0,
    y: 2.5,
    z: 4.4,
  },
} as const satisfies WaveGridConfig;

export function getWaveGridConfig(variant: WaveGridVariant): WaveGridConfig {
  return variant === 'compact' ? WAVE_GRID_COMPACT_CONFIG : WAVE_GRID_OVERLAY_CONFIG;
}

function getDefaultDocument(): WaveGridPaletteDocument | undefined {
  return typeof document === 'undefined' ? undefined : document;
}

// three.js can't parse light-dark() or color-mix(), which the tokens use, so
// let the browser work the colour out and read it back as one plain rgb() pixel.
function readTokenAsRgb(root: Element, token: string): string {
  const context = document.createElement('canvas').getContext('2d');
  if (!context) return '';

  const probe = document.createElement('span');
  probe.style.color = `var(${token})`;
  root.append(probe);
  context.fillStyle = getComputedStyle(probe).color;
  probe.remove();

  context.fillRect(0, 0, 1, 1);
  const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
  return `rgb(${red}, ${green}, ${blue})`;
}

function getDefaultStyleReader(): WaveGridStyleReader | undefined {
  if (typeof getComputedStyle === 'undefined') return undefined;

  return (element) => ({ getPropertyValue: (token) => readTokenAsRgb(element as Element, token) });
}

export function resolveWaveGridPalette(
  targetDocument = getDefaultDocument(),
  readComputedStyle = getDefaultStyleReader(),
): WaveGridPalette {
  let styles: WaveGridStyleDeclaration | undefined;

  if (targetDocument && readComputedStyle) {
    try {
      styles = readComputedStyle(targetDocument.documentElement);
    } catch {
      styles = undefined;
    }
  }

  const readToken = (key: WaveGridPaletteKey) => {
    if (!styles) return WAVE_GRID_PALETTE_FALLBACKS[key];

    const value = styles.getPropertyValue(WAVE_GRID_PALETTE_TOKENS[key]).trim();
    return value || WAVE_GRID_PALETTE_FALLBACKS[key];
  };

  return {
    bg: readToken('bg'),
    surface1: readToken('surface1'),
    surface2: readToken('surface2'),
    line1: readToken('line1'),
    line2: readToken('line2'),
    line3: readToken('line3'),
    accent: readToken('accent'),
    accentSecondary: readToken('accentSecondary'),
  };
}

export function shouldUseWaveGridMotion(targetWindow?: MotionPreferenceWindow): boolean {
  return canUseSpatialMotion(targetWindow);
}
