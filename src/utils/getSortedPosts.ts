import type { CollectionEntry } from "astro:content";
import { getContentLocale, type Locale } from "@/i18n/locales";
import { postFilter } from "./postFilter";

/**
 * Returns posts that are eligible to be shown to users, sorted by “last updated”
 * descending (uses `modDatetime` when present, otherwise `pubDatetime`).
 *
 * Note: filtering respects drafts and scheduled posts via `postFilter()`.
 */
const getSortTimestamp = (post: CollectionEntry<"posts">) =>
  Math.floor((post.data.modDatetime ?? post.data.pubDatetime).getTime() / 1000);

export function getSortedPosts(posts: CollectionEntry<"posts">[]) {
  return posts
    .filter(postFilter)
    .map(post => ({ post, timestamp: getSortTimestamp(post) }))
    .sort((a, b) => b.timestamp - a.timestamp)
    .map(({ post }) => post);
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
