type HastNode = {
  type: string;
  tagName?: string;
  name?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
};

/**
 * Wraps each markdown table in a focusable scrollable `div.table-wrapper`.
 * Skips tables inside MDX `<ResponsiveTable>`, which manages its own wrapper.
 */
export const rehypeTableWrapper =
  () =>
  (tree: HastNode): void => {
    const wrap = (node: HastNode): void => {
      if (!node.children) return;
      if (
        node.type === "mdxJsxFlowElement" &&
        node.name === "ResponsiveTable"
      ) {
        return;
      }

      node.children = node.children.map(child => {
        if (child.type === "element" && child.tagName === "table") {
          return {
            type: "element",
            tagName: "div",
            properties: { className: ["table-wrapper"], tabIndex: 0 },
            children: [child],
          };
        }
        wrap(child);
        return child;
      });
    };

    wrap(tree);
  };
