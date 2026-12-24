import { parseCssDurationMs } from "./motion";

const SVG_NS = "http://www.w3.org/2000/svg";

export const EASE_DRAWER = "cubic-bezier(0.2, 0.8, 0.2, 1)";

export function readCssMotionVar(
  name: string,
  fallback: string,
  el: Element = document.documentElement
): string {
  const value = getComputedStyle(el).getPropertyValue(name).trim();
  return value || fallback;
}

export function readCssDurationMs(
  name: string,
  fallbackMs: number,
  el: Element = document.documentElement
): number {
  return parseCssDurationMs(
    getComputedStyle(el).getPropertyValue(name),
    fallbackMs
  );
}

export type SvgIconOptions = {
  size?: number;
  strokeWidth?: number;
  className?: string;
};

export function createSvgIcon(
  paths: readonly string[],
  { size = 18, strokeWidth = 2, className }: SvgIconOptions = {}
): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", String(strokeWidth));
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  if (className) svg.setAttribute("class", className);

  for (const d of paths) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    svg.appendChild(path);
  }
  return svg;
}

export function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

let lastHapticTimeMs = -Infinity;

export function triggerHapticTick(durationMs = 8): boolean {
  if (
    prefersReducedMotion() ||
    typeof navigator === "undefined" ||
    typeof navigator.vibrate !== "function"
  ) {
    return false;
  }
  const now = performance.now();
  if (now - lastHapticTimeMs < 45) return false;
  lastHapticTimeMs = now;
  try {
    return Boolean(navigator.vibrate(durationMs));
  } catch {
    return false;
  }
}

export function readDatasetJson<T extends Record<string, unknown>>(
  el: HTMLElement,
  attr: string,
  fallback: T
): T {
  const raw = el.dataset[attr];
  if (!raw) return fallback;
  try {
    return { ...fallback, ...(JSON.parse(raw) as Partial<T>) };
  } catch {
    return fallback;
  }
}

export function safeStorageGet(storage: Storage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

export function safeStorageSet(
  storage: Storage,
  key: string,
  value: string
): void {
  try {
    storage.setItem(key, value);
  } catch {
    // Storage may be unavailable in restricted contexts.
  }
}

export function safeStorageRemove(storage: Storage, key: string): void {
  try {
    storage.removeItem(key);
  } catch {
    // Storage may be unavailable in restricted contexts.
  }
}
