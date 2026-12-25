import { buildTocTree, type TocItem } from "./buildTocTree";

type HastNode = {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
};

type AstroFile = {
  data: {
    astro?: {
      headings?: Array<{ depth: number; slug: string; text: string }>;
    };
  };
};

type TocTarget = {
  parent: HastNode;
  index: number;
  text: string;
  id: string | undefined;
};

const TOC_HEADING = /^(table[ -]of[ -])?contents?$|^toc$/i;
const HEADING_TAG = /^h([1-6])$/;

const textOf = (node: HastNode): string =>
  node.type === "text"
    ? (node.value ?? "")
    : (node.children ?? []).map(textOf).join("");

const list = (items: TocItem[]): HastNode => ({
  type: "element",
  tagName: "ul",
  properties: {},
  children: items.map(item => ({
    type: "element",
    tagName: "li",
    properties: {},
    children: [
      {
        type: "element",
        tagName: "a",
        properties: { href: `#${item.slug}` },
        children: [{ type: "text", value: item.text }],
      },
      ...(item.children.length ? [list(item.children)] : []),
    ],
  })),
});

/**
 * Deprecated: posts get a layout TOC (`features.toc`); support for an
 * author-written TOC heading ends in v8.
 */
export const rehypeInlineToc =
  ({ maxDepth = 6 }: { maxDepth?: number } = {}) =>
  (tree: HastNode, file: AstroFile): void => {
    let target: TocTarget | undefined;
    const headings: Array<{ depth: number; slug: string; text: string }> = [];

    const walk = (parent: HastNode): void => {
      parent.children?.forEach((node, index) => {
        const level =
          node.type === "element" && node.tagName
            ? HEADING_TAG.exec(node.tagName)?.[1]
            : undefined;
        if (!level) {
          walk(node);
          return;
        }

        const text = textOf(node).trim();
        const id =
          typeof node.properties?.id === "string"
            ? node.properties.id
            : undefined;
        if (!target && TOC_HEADING.test(text)) {
          target = { parent, index, text, id };
        } else if (target && id) {
          headings.push({
            depth: Number(level),
            slug: id,
            text,
          });
        }
      });
    };
    walk(tree);

    if (!target) return;
    const items = buildTocTree(headings, maxDepth);

    const collected = file.data.astro?.headings;
    if (collected) {
      file.data.astro!.headings = collected.filter(h => h.slug !== target!.id);
    }

    target.parent.children?.splice(target.index, 1, {
      type: "element",
      tagName: "details",
      properties: { className: ["toc-inline"], dataPagefindIgnore: true },
      children: [
        {
          type: "element",
          tagName: "summary",
          properties: {},
          children: [{ type: "text", value: target.text }],
        },
        {
          type: "element",
          tagName: "nav",
          properties: { ariaLabel: target.text, dataTocNav: true },
          children: items.length ? [list(items)] : [],
        },
      ],
    });
  };
