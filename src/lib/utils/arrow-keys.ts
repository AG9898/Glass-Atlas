const STEPS: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/** `onkeydown` for a button in a `role="group"`: the arrow keys go to the next one and press it. */
export function moveWithArrows(event: KeyboardEvent & { currentTarget: HTMLButtonElement }): void {
  const step = STEPS[event.key];
  if (!step) return;
  event.preventDefault();
  const group = event.currentTarget.closest('[role="group"]');
  const buttons = [...(group?.querySelectorAll('button') ?? [])].filter((b) => b.offsetWidth);
  const at = buttons.indexOf(event.currentTarget);
  const next = buttons[(at + step + buttons.length) % buttons.length];
  next?.focus();
  next?.click();
}
