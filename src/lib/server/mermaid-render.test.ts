import { describe, expect, it } from 'vitest';
import { renderMermaidToSvg } from './mermaid-render';

async function draw(source: string): Promise<string> {
  const result = await renderMermaidToSvg(source);
  if (!result.ok) throw new Error(result.error);
  return result.svg;
}

describe('renderMermaidToSvg', () => {
  it('gives each box room for its words and the drawing room for each box', async () => {
    const svg = await draw('flowchart LR\n  A[Hi] --> B[A much longer label than that]');
    const widths = [...svg.matchAll(/<rect class="basic label-container"[^>]* width="([\d.]+)"/g)].map(
      ([, width]) => Number(width),
    );
    expect(widths).toHaveLength(2);
    expect(widths[1]).toBeGreaterThan(widths[0] + 150);

    const [, drawing] = /viewBox="\S+ \S+ ([\d.]+)/.exec(svg) ?? [];
    expect(Number(drawing)).toBeGreaterThan(widths[0] + widths[1]);
    expect(svg).not.toContain('NaN');
    expect(svg).not.toContain('foreignObject');
  });

  it('gives every colour a dark version, the author\'s own too, and leaves labels alone', async () => {
    const svg = await draw('flowchart LR\n  A["color: red"]\n  style A fill:#f96');
    expect(svg).toContain('fill:light-dark(#f96, hsl(from #f96 h s calc(100 - l * 0.93)))');
    expect(svg).toMatch(/>color:<[\s\S]*> red</);
    expect(svg).not.toMatch(/(?:fill|stroke|color): ?(?:#|hsl|white|black)/);
  });

  it('does not leave a browser behind', async () => {
    await draw('flowchart LR\n  A --> B');
    expect(typeof window).toBe('undefined');
    expect(typeof document).toBe('undefined');
  });
});
