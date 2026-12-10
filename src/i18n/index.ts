import type { UIStrings } from "./types";
import { DEFAULT_LOCALE, resolveLocale, type Locale } from "./locales";

export { tplStr } from "./format";
export {
  DEFAULT_LOCALE,
  LOCALES,
  LOCALE_LABELS,
  getContentLocale,
  getLocaleParam,
  getStaticLocalePaths,
  isLocale,
  resolveLocale,
  splitLocaleFromId,
  type Locale,
} from "./locales";

const modules = import.meta.glob<{ default: UIStrings }>("./lang/*.ts", {
  eager: true,
});

const translations: Record<string, UIStrings> = {};
for (const [path, mod] of Object.entries(modules)) {
  const locale = path.slice("./lang/".length, -".ts".length);
  translations[locale] = mod.default;
}

/**
 * Returns UI strings for the given locale, falling back to DEFAULT_LOCALE.
 */
export function useTranslations(locale?: string): UIStrings {
  const resolved = resolveLocale(locale);
  return translations[resolved] ?? translations[DEFAULT_LOCALE];
}

/**
 * Resolves the active locale (falling back to `fallbackLocale` or DEFAULT_LOCALE)
 * alongside its translation dictionary.
 */
export function getI18n(
  astroLocale?: string,
  fallbackLocale?: string
): { locale: Locale; t: UIStrings } {
  const locale = resolveLocale(astroLocale ?? fallbackLocale);
  return { locale, t: useTranslations(locale) };
}
