export type HastNode = {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
};

const SPLITTABLE_INLINE_TAGS = new Set([
  "em",
  "strong",
  "i",
  "b",
  "span",
  "s",
  "del",
  "u",
  "mark",
  "small",
]);

const ATOMIC_INLINE_TAGS = new Set([
  "a",
  "code",
  "abbr",
  "q",
  "cite",
  "kbd",
  "var",
  "time",
]);

const SKIP_TAGS = new Set(["pre", "code", "script", "style"]);
const TRAILING_PUNCT_RE = /^[.,!?;:)\]}»”’'"…]+/;
const TRAILING_TOKEN_RE = /([^\s—–]+)$/;
const MAX_ATOMIC_GLUE_CHARS = 24;

function hasDataAttr(
  properties: Record<string, unknown> | undefined,
  camel: string,
  kebab: string
): boolean {
  if (!properties) return false;
  for (const key of [camel, kebab]) {
    if (Object.prototype.hasOwnProperty.call(properties, key)) {
      const val = properties[key];
      if (val !== undefined && val !== null && val !== false) return true;
    }
  }
  return false;
}

function isFootnoteRefSup(node: HastNode): boolean {
  if (node.type !== "element" || node.tagName !== "sup" || !node.children) {
    return false;
  }
  return node.children.some(
    child =>
      child.type === "element" &&
      child.tagName === "a" &&
      hasDataAttr(child.properties, "dataFootnoteRef", "data-footnote-ref")
  );
}

function isFootnoteRefGroup(node: HastNode): boolean {
  if (node.type !== "element" || node.tagName !== "span") return false;
  const className = node.properties?.className;
  return Array.isArray(className) && className.includes("footnote-ref-group");
}

function getTextLength(node: HastNode): number {
  if (node.type === "text") return node.value?.length ?? 0;
  return (
    node.children?.reduce((sum, child) => sum + getTextLength(child), 0) ?? 0
  );
}

type ExtractResult = {
  remain: HastNode | null;
  glued: HastNode[];
};

function splitInlineNode(node: HastNode): ExtractResult {
  const children = node.children ?? [];
  const lastIndex = children.length - 1;
  const sub = extractTrailingUnit(children[lastIndex]);
  if (sub.glued.length === 0) return { remain: node, glued: [] };

  const remainChildren = children.slice(0, lastIndex);
  if (sub.remain) remainChildren.push(sub.remain);
  if (remainChildren.length === 0) return { remain: null, glued: [node] };

  const clonedProps = { ...(node.properties ?? {}) };
  delete clonedProps.id;
  return {
    remain: { ...node, children: remainChildren },
    glued: [{ ...node, properties: clonedProps, children: sub.glued }],
  };
}

function extractTrailingUnit(node: HastNode): ExtractResult {
  if (node.type === "text" && typeof node.value === "string") {
    const match = TRAILING_TOKEN_RE.exec(node.value);
    if (!match) return { remain: node, glued: [] };

    const token = match[1];
    const prefix = node.value.slice(0, node.value.length - token.length);
    return {
      remain: prefix ? { type: "text", value: prefix } : null,
      glued: [{ type: "text", value: token }],
    };
  }

  if (node.type !== "element" || !node.children?.length) {
    return { remain: node, glued: [] };
  }

  const tag = node.tagName ?? "";
  if (SPLITTABLE_INLINE_TAGS.has(tag)) return splitInlineNode(node);

  if (ATOMIC_INLINE_TAGS.has(tag)) {
    const len = getTextLength(node);
    if (len > 0 && len <= MAX_ATOMIC_GLUE_CHARS) {
      return { remain: null, glued: [node] };
    }
  }

  return { remain: node, glued: [] };
}

function consumeTrailingPunct(
  children: HastNode[],
  index: number
): { punctNode: HastNode | null; nextIndex: number } {
  const node = children[index];
  if (!node || node.type !== "text" || typeof node.value !== "string") {
    return { punctNode: null, nextIndex: index };
  }

  const punctMatch = TRAILING_PUNCT_RE.exec(node.value);
  if (!punctMatch) return { punctNode: null, nextIndex: index };

  const punctNode: HastNode = { type: "text", value: punctMatch[0] };
  const rest = node.value.slice(punctMatch[0].length);
  if (rest) {
    children[index] = { ...node, value: rest };
    return { punctNode, nextIndex: index };
  }
  return { punctNode, nextIndex: index + 1 };
}

function popPrevGluedUnit(out: HastNode[]): HastNode[] {
  if (out.length === 0) return [];
  const extracted = extractTrailingUnit(out[out.length - 1]);
  if (extracted.glued.length === 0) return [];

  if (extracted.remain) out[out.length - 1] = extracted.remain;
  else out.pop();
  return extracted.glued;
}

function transformChildren(children: HastNode[]): HastNode[] {
  const out: HastNode[] = [];
  let i = 0;

  while (i < children.length) {
    const current = children[i];
    if (!isFootnoteRefSup(current)) {
      out.push(current);
      i += 1;
      continue;
    }

    const sups: HastNode[] = [];
    while (i < children.length && isFootnoteRefSup(children[i])) {
      sups.push(children[i]);
      i += 1;
    }

    const { punctNode, nextIndex } = consumeTrailingPunct(children, i);
    i = nextIndex;

    const glued = popPrevGluedUnit(out);
    if (glued.length === 0 && !punctNode) {
      out.push(...sups);
      continue;
    }

    const groupChildren: HastNode[] = [...glued, ...sups];
    if (punctNode) groupChildren.push(punctNode);

    out.push({
      type: "element",
      tagName: "span",
      properties: { className: ["footnote-ref-group"] },
      children: groupChildren,
    });
  }

  return out;
}

export function rehypeFootnoteKeepTogether() {
  return (tree: HastNode) => {
    const visit = (node: HastNode) => {
      if (!node.children || node.children.length === 0) return;
      if (
        node.type === "element" &&
        (SKIP_TAGS.has(node.tagName ?? "") || isFootnoteRefGroup(node))
      ) {
        return;
      }

      for (const child of node.children) {
        visit(child);
      }

      if (node.children.some(isFootnoteRefSup)) {
        node.children = transformChildren(node.children);
      }
    };

    visit(tree);
  };
}
