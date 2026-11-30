export function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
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

export function safeStorageGet(
  storage: Storage,
  key: string
): string | null {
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
