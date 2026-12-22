import kebabcase from "lodash.kebabcase";
import slugify from "slugify";

/**
 * Slugify a string using a hybrid approach:
 * - Latin strings: slugify (e.g. "E2E Testing" → "e2e-testing")
 * - Strings with non-Latin chars: lodash.kebabcase (preserves non-Latin chars)
 */
export const slugifyStr = (str: string): string => {
  if (/[^\p{ASCII}]/u.test(str)) {
    return kebabcase(str);
  }
  return slugify(str, { lower: true });
};
