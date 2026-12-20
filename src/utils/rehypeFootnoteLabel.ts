import { DEFAULT_LOCALE, isLocale, type Locale } from "../i18n/locales";

export type HastNode = {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
};

export type VFileLike = {
  path?: string;
  history?: string[];
  data?: {
    astro?: {
      frontmatter?: {
        lang?: string;
      };
    };
  };
};

export function resolveContentFileLocale(file?: VFileLike): Locale {
  const fmLang = file?.data?.astro?.frontmatter?.lang;
  if (isLocale(fmLang)) return fmLang;

  const filePath = (file?.path ?? file?.history?.[0] ?? "").replace(/\\/g, "/");
  const match = /(?:^|\/)src\/content\/(?:posts|pages)\/([^/]+)\//.exec(
    filePath
  );
  const folder = match?.[1];
  if (isLocale(folder) && folder !== DEFAULT_LOCALE) return folder;

  return DEFAULT_LOCALE;
}

const BACKREF_LABELS: Record<Locale, string> = {
  ru: "Вернуться к сноске {{n}}",
  en: "Back to reference {{n}}",
};

function isBackrefLink(node: HastNode): boolean {
  if (node.type !== "element" || node.tagName !== "a" || !node.properties) {
    return false;
  }
  return (
    Object.prototype.hasOwnProperty.call(
      node.properties,
      "dataFootnoteBackref"
    ) ||
    Object.prototype.hasOwnProperty.call(
      node.properties,
      "data-footnote-backref"
    )
  );
}

function createBackrefIcon(): HastNode {
  return {
    type: "element",
    tagName: "svg",
    properties: {
      viewBox: "0 0 24 24",
      width: 16,
      height: 16,
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 2,
      strokeLinecap: "round",
      strokeLinejoin: "round",
      ariaHidden: "true",
    },
    children: [
      {
        type: "element",
        tagName: "path",
        properties: { d: "M18 18v-6a3 3 0 0 0 -3 -3h-10l4 -4m0 8l-4 -4" },
        children: [],
      },
    ],
  };
}

export function rehypeFootnoteLabel(labels: Record<Locale, string>) {
  return (tree: HastNode, file?: VFileLike) => {
    const locale = resolveContentFileLocale(file);
    const label = labels[locale];
    const backrefTemplate = BACKREF_LABELS[locale];

    const visit = (node: HastNode) => {
      if (
        label &&
        node.type === "element" &&
        node.tagName === "h2" &&
        node.properties?.id === "footnote-label"
      ) {
        node.children = [{ type: "text", value: label }];
        return;
      }

      if (isBackrefLink(node)) {
        const href = String(node.properties?.href ?? "");
        const refNum = /-(\d+)$/.exec(href)?.[1];
        const props = { ...(node.properties ?? {}) };
        delete props["aria-label"];
        props.ariaLabel = refNum
          ? backrefTemplate.replace("{{n}}", refNum)
          : backrefTemplate.replace(/\s*\{\{n\}\}/, "");
        node.properties = props;
        node.children = [createBackrefIcon()];
        return;
      }

      node.children?.forEach(visit);
    };

    visit(tree);
  };
}
