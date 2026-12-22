/**
 * Custom Shiki transformer that adds file name labels to code blocks.
 *
 * Looks for the `file="filename"` meta attribute in code blocks and creates
 * a styled badge showing the filename.
 */
export const transformerFileName = () => ({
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

    node.children.push({
      type: "element",
      tagName: "span",
      properties: {
        class: ["code-file-badge"],
        title: file,
      },
      children: [
        {
          type: "element",
          tagName: "svg",
          properties: {
            viewBox: "0 0 24 24",
            width: 14,
            height: 14,
            fill: "none",
            stroke: "currentColor",
            strokeWidth: 1.9,
            strokeLinecap: "round",
            strokeLinejoin: "round",
            ariaHidden: "true",
            class: ["code-file-icon"],
          },
          children: [
            {
              type: "element",
              tagName: "path",
              properties: { d: "M14 3v4a1 1 0 0 0 1 1h4" },
              children: [],
            },
            {
              type: "element",
              tagName: "path",
              properties: {
                d: "M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2z",
              },
              children: [],
            },
          ],
        },
        {
          type: "element",
          tagName: "span",
          properties: { class: ["code-file-name"] },
          children: [{ type: "text", value: file }],
        },
      ],
    });
  },
});
