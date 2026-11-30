import type { CollectionEntry } from "astro:content";
import { postFilter } from "./postFilter";
import { slugifyStr } from "./slugify";

type Tag = {
  tag: string;
  tagName: string;
};

/**
 * Builds a de-duplicated, sorted tag list from posts.
 *
 * - Drafts and scheduled posts are excluded via `postFilter()`
 * - `tag` is the slug used in URLs; `tagName` is the original label for display
 * - Uniqueness is based on the slug (so differently-cased labels collapse)
 */
export function getUniqueTags(posts: CollectionEntry<"posts">[]): Tag[] {
  const unique = new Map<string, Tag>();
  for (const post of posts) {
    if (!postFilter(post)) continue;
    for (const tagName of post.data.tags) {
      const tag = slugifyStr(tagName);
      if (!unique.has(tag)) unique.set(tag, { tag, tagName });
    }
  }
  return [...unique.values()].sort((a, b) => a.tag.localeCompare(b.tag));
}
