import { onMount } from 'svelte';

/**
 * How much of the page a phone's keyboard covers, in pixels. The keyboard doesn't make the page smaller,
 * so whatever is fixed to the bottom has to move up by itself. Call it while a component is created.
 */
export function phoneKeyboard(): { readonly height: number } {
  let height = $state(0);

  onMount(() => {
    const view = window.visualViewport;
    if (!view) return;
    const measure = () => {
      // Zoomed in, only a part is visible without any keyboard, and the browser itself finds the field.
      const covered = view.scale > 1.01 ? 0 : window.innerHeight - view.height - view.offsetTop;
      height = Math.max(0, Math.round(covered));
    };
    measure();
    view.addEventListener('resize', measure);
    view.addEventListener('scroll', measure);
    return () => {
      view.removeEventListener('resize', measure);
      view.removeEventListener('scroll', measure);
    };
  });

  return {
    get height() {
      return height;
    },
  };
}
