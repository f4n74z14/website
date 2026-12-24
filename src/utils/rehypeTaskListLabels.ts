import type { Locale } from "../i18n/locales";
import {
  resolveContentFileLocale,
  type HastNode,
  type VFileLike,
} from "./rehypeFootnoteLabel";

const DEFAULT_FALLBACK_LABELS: Record<Locale, string> = {
  ru: "Пункт списка задач",
  en: "Task list item",
};

const SKIPPED_TEXT_TAGS = new Set(["ul", "ol", "input", "svg"]);

function hasClass(node: HastNode, className: string): boolean {
  const cls = node.properties?.className;
  if (Array.isArray(cls)) return cls.includes(className);
  if (typeof cls === "string") return cls.split(/\s+/).includes(className);
  return false;
}

function isCheckboxInput(node: HastNode): boolean {
  return (
    node.type === "element" &&
    node.tagName === "input" &&
    String(node.properties?.type ?? "").toLowerCase() === "checkbox"
  );
}

function hasExplicitLabel(props: Record<string, unknown>): boolean {
  const keys = [
    "ariaLabel",
    "aria-label",
    "ariaLabelledBy",
    "aria-labelledby",
    "title",
  ];
  return keys.some(key => {
    const val = props[key];
    return typeof val === "string" && val.trim().length > 0;
  });
}

function isAriaHidden(props?: Record<string, unknown>): boolean {
  if (!props) return false;
  return (
    props.ariaHidden === true ||
    props.ariaHidden === "true" ||
    props["aria-hidden"] === true ||
    props["aria-hidden"] === "true"
  );
}

function extractTaskLabelText(node: HastNode): string {
  if (node.type === "text") return node.value ?? "";
  if (node.type !== "element") return "";
  if (node.tagName && SKIPPED_TEXT_TAGS.has(node.tagName)) return "";
  if (isAriaHidden(node.properties)) return "";
  if (node.tagName === "img") {
    const alt = node.properties?.alt;
    return typeof alt === "string" ? alt : "";
  }
  return (node.children ?? []).map(extractTaskLabelText).join("");
}

function findTaskCheckbox(item: HastNode): HastNode | undefined {
  for (const child of item.children ?? []) {
    if (isCheckboxInput(child)) return child;
    if (child.type === "element" && child.tagName === "p") {
      const nested = child.children?.find(isCheckboxInput);
      if (nested) return nested;
    }
  }
  return undefined;
}

export function rehypeTaskListLabels(
  fallbackByLocale: Record<Locale, string> = DEFAULT_FALLBACK_LABELS
) {
  return (tree: HastNode, file?: VFileLike) => {
    const locale = resolveContentFileLocale(file);
    const fallback =
      fallbackByLocale[locale] ?? DEFAULT_FALLBACK_LABELS[locale];

    const visit = (node: HastNode) => {
      if (
        node.type === "element" &&
        node.tagName === "li" &&
        hasClass(node, "task-list-item")
      ) {
        const checkbox = findTaskCheckbox(node);
        if (checkbox) {
          const props = { ...(checkbox.properties ?? {}) };
          if (!hasExplicitLabel(props)) {
            const rawText = extractTaskLabelText(node)
              .replace(/\s+/g, " ")
              .trim();
            props.ariaLabel = rawText || fallback;
            checkbox.properties = props;
          }
        }
      }

      node.children?.forEach(visit);
    };

    visit(tree);
  };
}
