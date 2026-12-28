export type SeasonId =
  | "new-year"
  | "valentine"
  | "spring"
  | "easter"
  | "halloween"
  | "spark";

const SEASON_IDS: readonly SeasonId[] = [
  "new-year",
  "valentine",
  "spring",
  "easter",
  "halloween",
  "spark",
];

const SPARK_TOKEN = 0x2b200bf1;

function hashMonthDay(month: number, day: number): number {
  const key = `${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

export function isSeasonId(
  value: string | null | undefined
): value is SeasonId {
  return value != null && (SEASON_IDS as readonly string[]).includes(value);
}

/**
 * Meeus Julian algorithm converted to the Gregorian calendar for Orthodox Easter (Пасха).
 * Valid for years 1900–2099 (13-day Julian→Gregorian offset).
 */
export function getOrthodoxEaster(year: number): {
  month: number;
  day: number;
} {
  const a = year % 4;
  const b = year % 7;
  const c = year % 19;
  const d = (19 * c + 15) % 30;
  const e = (2 * a + 4 * b - d + 34) % 7;
  const julianMonth = Math.floor((d + e + 114) / 31);
  const julianDay = ((d + e + 114) % 31) + 1;

  const gregorianOffset = Math.floor(year / 100) - Math.floor(year / 400) - 2;
  const dt = new Date(
    Date.UTC(year, julianMonth - 1, julianDay + gregorianOffset)
  );
  return { month: dt.getUTCMonth() + 1, day: dt.getUTCDate() };
}

/**
 * Anonymous Gregorian algorithm for Western Easter.
 */
export function getWesternEaster(year: number): {
  month: number;
  day: number;
} {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { month, day };
}

function dayDiffFromMonthDay(
  year: number,
  month: number,
  day: number,
  target: { month: number; day: number }
): number {
  const currentMs = Date.UTC(year, month - 1, day);
  const targetMs = Date.UTC(year, target.month - 1, target.day);
  return Math.round((currentMs - targetMs) / 86_400_000);
}

export function resolveSeason(
  date: Date,
  locale: string,
  override?: string | null
): SeasonId | null {
  if (override === "none") return null;
  if (isSeasonId(override)) return override;

  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();

  if (hashMonthDay(month, day) === SPARK_TOKEN) return "spark";

  if ((month === 12 && day >= 20) || (month === 1 && day <= 10)) {
    return "new-year";
  }
  if (month === 2 && day >= 13 && day <= 15) {
    return "valentine";
  }
  if (month === 3 && day >= 7 && day <= 9) {
    return "spring";
  }
  if ((month === 10 && day >= 26) || (month === 11 && day === 1)) {
    return "halloween";
  }

  const easter = locale.toLowerCase().startsWith("en")
    ? getWesternEaster(year)
    : getOrthodoxEaster(year);
  const delta = dayDiffFromMonthDay(year, month, day, easter);
  if (delta >= -1 && delta <= 3) return "easter";

  return null;
}

const SEASONAL_PARTICLE_COUNTS: Record<
  SeasonId,
  { desktop: number; mobile: number }
> = {
  "new-year": { desktop: 24, mobile: 14 },
  valentine: { desktop: 18, mobile: 11 },
  spring: { desktop: 20, mobile: 12 },
  easter: { desktop: 18, mobile: 11 },
  halloween: { desktop: 18, mobile: 11 },
  spark: { desktop: 24, mobile: 14 },
};

/**
 * Returns the CSS-composited ambient particle count for the active season and
 * viewport class.
 */
export function getSeasonalParticleCount(
  season: SeasonId,
  isMobile: boolean
): number {
  const counts = SEASONAL_PARTICLE_COUNTS[season];
  return isMobile ? counts.mobile : counts.desktop;
}
