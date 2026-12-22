export const CATEGORIES = [
  'engineering',
  'architecture',
  'devops',
  'databases',
  'frontend',
  'backend',
  'testing',
  'process',
  'leadership',
  'career',
  'tooling',
  'security',
] as const;

export type Category = (typeof CATEGORIES)[number];

/** A category as it is written on the page. */
export function categoryLabel(category: string): string {
  return category === 'devops' ? 'DevOps' : category.charAt(0).toUpperCase() + category.slice(1);
}
