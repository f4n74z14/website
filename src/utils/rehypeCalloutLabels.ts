import type { Locale } from "../i18n/locales";
import {
  resolveContentFileLocale,
  type HastNode,
  type VFileLike,
} from "./rehypeFootnoteLabel";

export function hasClass(node: HastNode, className: string): boolean {
  const cls = node.properties?.className;
  if (Array.isArray(cls)) return cls.includes(className);
  if (typeof cls === "string") return cls.split(/\s+/).includes(className);
  return false;
}

function findTitleText(node: HastNode): HastNode | undefined {
  if (node.type === "element" && hasClass(node, "callout-title-text")) {
    return node;
  }
  for (const child of node.children ?? []) {
    const found = findTitleText(child);
    if (found) return found;
  }
  return undefined;
}

export function rehypeCalloutLabels(
  labelsByLocale: Record<Locale, Record<string, string>>
) {
  return (tree: HastNode, file?: VFileLike) => {
    const locale = resolveContentFileLocale(file);
    const labels = labelsByLocale[locale];
    if (!labels) return;

    const visit = (node: HastNode) => {
      if (node.type === "element" && node.properties?.["data-callout"]) {
        const type = String(node.properties["data-callout"]).toLowerCase();
        const localized = labels[type];
        if (localized) {
          const titleNode = findTitleText(node);
          const onlyChild =
            titleNode?.children?.length === 1
              ? titleNode.children[0]
              : undefined;
          // Only rewrite built-in default titles; leave custom author titles untouched.
          if (
            titleNode &&
            onlyChild?.type === "text" &&
            onlyChild.value?.trim().toLowerCase() === type
          ) {
            onlyChild.value = localized;
          }
        }
      }

      node.children?.forEach(visit);
    };

    visit(tree);
  };
}
