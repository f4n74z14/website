import type { Locale } from "../i18n/locales";
import {
  resolveContentFileLocale,
  type HastNode,
  type VFileLike,
} from "./rehypeFootnoteLabel";

const HEADING_TAGS = new Set(["h2", "h3", "h4", "h5", "h6"]);

function extractText(node: HastNode): string {
  if (node.type === "text") return node.value ?? "";
  return (node.children ?? []).map(extractText).join("");
}

function hasHeadingLink(node: HastNode): boolean {
  return (node.children ?? []).some(child => {
    const cls = child.properties?.className;
    if (Array.isArray(cls)) return cls.includes("heading-link");
    if (typeof cls === "string")
      return cls.split(/\s+/).includes("heading-link");
    return false;
  });
}

export function rehypeHeadingLinks(labelsByLocale: Record<Locale, string>) {
  return (tree: HastNode, file?: VFileLike) => {
    const locale = resolveContentFileLocale(file);
    const template = labelsByLocale[locale];
    if (!template) return;

    const visit = (node: HastNode) => {
      if (
        node.type === "element" &&
        node.tagName &&
        HEADING_TAGS.has(node.tagName)
      ) {
        const id = node.properties?.id;
        if (
          typeof id === "string" &&
          id &&
          id !== "footnote-label" &&
          !hasHeadingLink(node)
        ) {
          const existingClass = node.properties?.className;
          const classes = Array.isArray(existingClass)
            ? [...existingClass]
            : typeof existingClass === "string"
              ? existingClass.split(/\s+/).filter(Boolean)
              : [];
          if (!classes.includes("group")) classes.push("group");
          node.properties = { ...node.properties, className: classes };

          const title = extractText(node).trim();
          const linkNode: HastNode = {
            type: "element",
            tagName: "a",
            properties: {
              className: ["heading-link"],
              href: `#${encodeURIComponent(id)}`,
              ariaLabel: template.replace("{{title}}", () => title),
            },
            children: [
              {
                type: "element",
                tagName: "span",
                properties: { ariaHidden: "true" },
                children: [{ type: "text", value: "#" }],
              },
            ],
          };
          node.children = [...(node.children ?? []), linkNode];
        }
        return;
      }

      node.children?.forEach(visit);
    };

    visit(tree);
  };
}
