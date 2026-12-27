import type { MouseEvent } from "react";

/**
 * Clicking a button finishes any typing but doesn't focus the button; otherwise
 * the next Enter or space would press it again instead of reaching the canvas.
 */
export function keepFocusOnCanvas(e: MouseEvent) {
  e.preventDefault();
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}
