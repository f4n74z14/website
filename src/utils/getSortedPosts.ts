import type { CollectionEntry } from "astro:content";
import { getContentLocale, type Locale } from "@/i18n/locales";
import { postFilter } from "./postFilter";

/**
 * Returns posts that are eligible to be shown to users, sorted by “last updated”
 * descending (uses `modDatetime` when present, otherwise `pubDatetime`).
 *
 * Note: filtering respects drafts and scheduled posts via `postFilter()`.
 */
export function getSortedPosts(posts: CollectionEntry<"posts">[]) {
  return posts
    .filter(postFilter)
    .sort(
      (a, b) =>
        Math.floor(
          new Date(b.data.modDatetime ?? b.data.pubDatetime).getTime() / 1000
        ) -
        Math.floor(
          new Date(a.data.modDatetime ?? a.data.pubDatetime).getTime() / 1000
        )
    );
}

/**
 * Filters posts to `locale` and returns eligible entries sorted newest-first.
 */
export function getLocalePosts(
  posts: CollectionEntry<"posts">[],
  locale: Locale
) {
  return getSortedPosts(
    posts.filter(post => getContentLocale(post) === locale)
  );
}
