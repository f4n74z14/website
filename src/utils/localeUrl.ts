import { getRelativeLocaleUrl } from "astro:i18n";
import { DEFAULT_LOCALE, LOCALES, type Locale } from "@/i18n/locales";
import { getLogicalPath } from "./withBase";

/**
 * Strips the Astro base and active non-default locale prefix from a pathname.
 */
export function getLocaleLogicalPath(pathname: string, locale: Locale): string {
  return getLogicalPath(pathname, locale, DEFAULT_LOCALE);
}

/**
 * Computes the equivalent URL in `targetLocale` for a given pathname.
 */
export function switchLocalePath(
  pathname: string,
  currentLocale: Locale,
  targetLocale: Locale
): string {
  const clean = getLocaleLogicalPath(pathname, currentLocale).replace(
    /^\/+/,
    ""
  );
  return getRelativeLocaleUrl(targetLocale, clean);
}

/**
 * Builds an alternate-locale href map with a localized fallback when a translation is missing.
 */
export function buildLocaleAlternates(
  hasTranslation: (locale: Locale) => boolean,
  pathFor: (locale: Locale) => string,
  fallbackPath = ""
): Partial<Record<Locale, string>> {
  const alternates: Partial<Record<Locale, string>> = {};
  for (const loc of LOCALES) {
    alternates[loc] = getRelativeLocaleUrl(
      loc,
      hasTranslation(loc) ? pathFor(loc) : fallbackPath
    );
  }
  return alternates;
}
