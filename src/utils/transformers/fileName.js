/**
 * CustomShiki transformer that adds file name labels to code blocks.
 *
 * This transformer looks for the `file="filename"` meta attribute in code blocks
 * and creates a styled label showing the filename. It supports two different
 * styling options and can optionally hide the green dot indicator.
 *
 * @param {Object} options - Configuration options for the transformer
 * @param {string} [options.style="v2"] - The styling variant to use
 *   - `"v1"`: Tab-style with rounded top corners, positioned at top-left
 *   - `"v2"`: Badge-style with border, positioned at top-left with offset
 * @param {boolean} [options.hideDot=false] - Whether to hide the green dot indicator
 */
export const transformerFileName = ({
  style = "v2",
  hideDot = false,
} = {}) => ({
  pre(node) {
    const raw = this.options.meta?.__raw?.split(" ");

    if (!raw) return;

    const metaMap = new Map();

    for (const item of raw) {
      const [key, value] = item.split("=");
      if (!key || !value) continue;
      metaMap.set(key, value.replace(/["'`]/g, ""));
    }

    const file = metaMap.get("file");

    if (!file) return;

    node.properties["data-file"] = file;

    // Place filename inside the integrated code block header bar
    node.children.push({
      type: "element",
      tagName: "span",
      properties: {
        class: [
          "code-file-badge absolute inset-s-0 top-0 inline-flex min-h-11 items-center gap-2 px-5 py-1.5 text-xs font-semibold text-[#d8dee9] font-app select-none",
          hideDot
            ? ""
            : "before:inline-block before:size-2 before:shrink-0 before:rounded-full before:bg-nord-14",
        ].filter(Boolean),
      },
      children: [
        {
          type: "text",
          value: file,
        },
      ],
    });
  },
});
