export function computeOgTitleSize(title: string, baseSize = 58): number {
  const length = title.trim().length;
  if (length <= 32) return baseSize;
  if (length <= 54) return Math.max(44, baseSize - 8);
  return Math.max(38, baseSize - 14);
}

export function truncateOgDescription(
  description?: string,
  maxLength = 135
): string {
  if (!description) return "";
  const normalized = description.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) return normalized;
  const sliced = normalized.slice(0, maxLength - 1);
  const lastSpace = sliced.lastIndexOf(" ");
  const boundary = lastSpace > maxLength * 0.6 ? lastSpace : sliced.length;
  return `${sliced.slice(0, boundary).trimEnd()}…`;
}
