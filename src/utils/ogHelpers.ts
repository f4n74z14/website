export const OG_IMAGE_WIDTH = 1200;
export const OG_IMAGE_HEIGHT = 630;

// Tuned for the ~680px text column left of the mascot on 1200x630 cards.
export function computeOgTitleSize(title: string, baseSize = 58): number {
  const length = title.trim().length;
  if (length <= 24) return baseSize;
  if (length <= 42) return Math.max(44, baseSize - 8);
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

export function buildOgImageAlt(
  title: string,
  description?: string,
  maxLength = 200
): string {
  const cleanTitle = title.replace(/\s+/g, " ").trim();
  const cleanDesc = (description ?? "").replace(/\s+/g, " ").trim();
  if (!cleanDesc || cleanDesc.toLowerCase() === cleanTitle.toLowerCase()) {
    return truncateOgDescription(cleanTitle, maxLength);
  }
  return truncateOgDescription(`${cleanTitle} — ${cleanDesc}`, maxLength);
}

export function formatOgLocale(locale: string): string {
  switch (locale) {
    case "ru":
      return "ru_RU";
    case "en":
      return "en_US";
    default:
      return locale;
  }
}
