export const nordPalette = {
  // Polar Night
  0: "#2e3440",
  1: "#3b4252",
  2: "#434c5e",
  3: "#4c566a",

  // Snow Storm
  4: "#d8dee9",
  5: "#e5e9f0",
  6: "#eceff4",

  // Frost
  7: "#8fbcbb",
  8: "#88c0d0",
  9: "#81a1c1",
  10: "#5e81ac",

  // Aurora
  11: "#bf616a",
  12: "#d08770",
  13: "#ebcb8b",
  14: "#a3be8c",
  15: "#b48ead",
} as const;

export const ogSurface = {
  card: "#353c4a",
  bgMid: "#323947",
} as const;

export function nordRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
