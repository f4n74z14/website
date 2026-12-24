import assert from "node:assert/strict";
import test from "node:test";
import type { HastNode } from "./rehypeFootnoteLabel";
import { rehypeTaskListLabels } from "./rehypeTaskListLabels";

const makeCheckbox = (extraProps: Record<string, unknown> = {}): HastNode => ({
  type: "element",
  tagName: "input",
  properties: {
    type: "checkbox",
    checked: true,
    disabled: true,
    ...extraProps,
  },
  children: [],
});

const makeTaskItem = (
  children: HastNode[],
  className: string[] | string = ["task-list-item"]
): HastNode => ({
  type: "element",
  tagName: "li",
  properties: { className },
  children,
});

test("rehypeTaskListLabels labels inline, formatted, and linked task items", () => {
  const checkbox = makeCheckbox();
  const tree: HastNode = {
    type: "root",
    children: [
      {
        type: "element",
        tagName: "ul",
        properties: { className: ["contains-task-list"] },
        children: [
          makeTaskItem([
            checkbox,
            { type: "text", value: " Task with " },
            {
              type: "element",
              tagName: "strong",
              children: [{ type: "text", value: "bold" }],
            },
            { type: "text", value: ", " },
            {
              type: "element",
              tagName: "code",
              children: [{ type: "text", value: "inlineCode()" }],
            },
            { type: "text", value: ", and " },
            {
              type: "element",
              tagName: "a",
              properties: { href: "#demo" },
              children: [{ type: "text", value: "section link" }],
            },
          ]),
        ],
      },
    ],
  };

  rehypeTaskListLabels()(tree, { path: "/repo/src/content/posts/demo.mdx" });
  assert.equal(
    checkbox.properties?.ariaLabel,
    "Task with bold, inlineCode(), and section link"
  );
});

test("rehypeTaskListLabels excludes nested lists from parent label and labels nested checkboxes", () => {
  const parentCheckbox = makeCheckbox();
  const nestedChecked = makeCheckbox();
  const nestedUnchecked = makeCheckbox({ checked: false });

  const tree: HastNode = {
    type: "root",
    children: [
      {
        type: "element",
        tagName: "ul",
        properties: { className: ["contains-task-list"] },
        children: [
          makeTaskItem([
            parentCheckbox,
            { type: "text", value: " Parent task with nested checklist:\n" },
            {
              type: "element",
              tagName: "ul",
              properties: { className: ["contains-task-list"] },
              children: [
                makeTaskItem([
                  nestedChecked,
                  { type: "text", value: " Nested checked item" },
                ]),
                makeTaskItem([
                  nestedUnchecked,
                  { type: "text", value: " Nested unchecked item" },
                ]),
              ],
            },
          ]),
        ],
      },
    ],
  };

  rehypeTaskListLabels()(tree, { path: "/repo/src/content/posts/en/demo.mdx" });
  assert.equal(
    parentCheckbox.properties?.ariaLabel,
    "Parent task with nested checklist:"
  );
  assert.equal(nestedChecked.properties?.ariaLabel, "Nested checked item");
  assert.equal(nestedUnchecked.properties?.ariaLabel, "Nested unchecked item");
});

test("rehypeTaskListLabels supports loose paragraph-wrapped task items and preserves existing labels", () => {
  const looseCheckbox = makeCheckbox({ checked: false });
  const preLabeledCheckbox = makeCheckbox({ "aria-label": "Custom label" });

  const tree: HastNode = {
    type: "root",
    children: [
      {
        type: "element",
        tagName: "ul",
        properties: { className: ["contains-task-list"] },
        children: [
          makeTaskItem([
            {
              type: "element",
              tagName: "p",
              children: [
                looseCheckbox,
                { type: "text", value: " Loose task\n  item " },
              ],
            },
          ]),
          makeTaskItem(
            [preLabeledCheckbox, { type: "text", value: " Ignored text" }],
            "task-list-item"
          ),
        ],
      },
    ],
  };

  rehypeTaskListLabels()(tree, { path: "/repo/src/content/posts/demo.mdx" });
  assert.equal(looseCheckbox.properties?.ariaLabel, "Loose task item");
  assert.equal(preLabeledCheckbox.properties?.["aria-label"], "Custom label");
  assert.equal(preLabeledCheckbox.properties?.ariaLabel, undefined);
});

test("rehypeTaskListLabels falls back to localized label when task item text is empty", () => {
  const ruCheckbox = makeCheckbox();
  const enCheckbox = makeCheckbox();

  const ruTree: HastNode = {
    type: "root",
    children: [makeTaskItem([ruCheckbox, { type: "text", value: "   " }])],
  };
  const enTree: HastNode = {
    type: "root",
    children: [makeTaskItem([enCheckbox])],
  };

  rehypeTaskListLabels()(ruTree, { path: "/repo/src/content/posts/demo.mdx" });
  rehypeTaskListLabels()(enTree, {
    path: "/repo/src/content/posts/en/demo.mdx",
  });

  assert.equal(ruCheckbox.properties?.ariaLabel, "Пункт списка задач");
  assert.equal(enCheckbox.properties?.ariaLabel, "Task list item");
});
