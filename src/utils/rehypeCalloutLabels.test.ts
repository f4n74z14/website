import assert from "node:assert/strict";
import test from "node:test";
import enStrings from "../i18n/lang/en";
import ruStrings from "../i18n/lang/ru";
import { rehypeCalloutLabels } from "./rehypeCalloutLabels";

const makeCallout = (type: string, titleText: string) => ({
  type: "element",
  tagName: "div",
  properties: { className: ["callout"], "data-callout": type },
  children: [
    {
      type: "element",
      tagName: "div",
      properties: { className: ["callout-title"] },
      children: [
        {
          type: "element",
          tagName: "span",
          properties: { className: ["callout-title-text"] },
          children: [{ type: "text", value: titleText }],
        },
      ],
    },
  ],
});

test("rehypeCalloutLabels translates default callout titles for ru and en files", () => {
  const plugin = rehypeCalloutLabels({
    ru: ruStrings.callouts,
    en: enStrings.callouts,
  });

  const ruTree = {
    type: "root",
    children: [makeCallout("warning", "Warning"), makeCallout("note", "NOTE")],
  };
  plugin(ruTree, { path: "/repo/src/content/posts/demo.mdx" });
  assert.equal(
    ruTree.children[0].children[0].children[0].children[0].value,
    "Предупреждение"
  );
  assert.equal(
    ruTree.children[1].children[0].children[0].children[0].value,
    "Заметка"
  );

  const enTree = {
    type: "root",
    children: [makeCallout("tip", "Tip")],
  };
  plugin(enTree, { path: "/repo/src/content/posts/en/demo.mdx" });
  assert.equal(
    enTree.children[0].children[0].children[0].children[0].value,
    "Tip"
  );
});

test("rehypeCalloutLabels leaves custom author-written callout titles untouched", () => {
  const plugin = rehypeCalloutLabels({
    ru: ruStrings.callouts,
    en: enStrings.callouts,
  });

  const tree = {
    type: "root",
    children: [makeCallout("info", "Custom collapsible title")],
  };
  plugin(tree, { path: "/repo/src/content/posts/demo.mdx" });
  assert.equal(
    tree.children[0].children[0].children[0].children[0].value,
    "Custom collapsible title"
  );
});
