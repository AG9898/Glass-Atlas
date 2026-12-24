import { globSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Skills and scripts load the app's modules by path while they run, so neither the type check nor a
// search for unused code sees it when something they need is removed.
const loads = globSync(['.claude/skills/**/*.md', '.codex/skills/**/*.md', 'scripts/*.js']).flatMap((file) => {
  const text = readFileSync(file, 'utf8');
  // const [{ a }, { b, c }] = await Promise.all([server.ssrLoadModule('...'), ...]) or a single one
  return [...text.matchAll(/const (\[?\{[^=]*?\}\]?) = await ([\s\S]*?);\n/g)].flatMap(([, names, call]) => {
    const paths = [...call.matchAll(/ssrLoadModule\('([^']+)'\)/g)].map((m) => m[1]);
    const groups = [...names.matchAll(/\{([^}]*)\}/g)].map((m) => m[1].split(',').map((n) => n.split(':')[0].trim()).filter(Boolean));
    return paths.flatMap((path, i) => (groups[i] ?? []).map((name) => [file, path, name] as const));
  });
});

describe('what skills and scripts load from the app', () => {
  it('finds the loads', () => {
    expect(loads).toContainEqual(['.claude/skills/write-post/SKILL.md', '/src/lib/server/db/notes.ts', 'getOutlinks']);
  });

  it.each(loads)('%s: %s has %s', (_file, path, name) => {
    const source = readFileSync(path.slice(1), 'utf8');
    expect(source).toMatch(new RegExp(`export (async )?(const|function) ${name}\\b`));
  });
});
