import test from "node:test";
import assert from "node:assert/strict";
import {
  rehypeFootnoteKeepTogether,
  type HastNode,
} from "./rehypeFootnoteKeepTogether";

function makeSup(num: string): HastNode {
  return {
    type: "element",
    tagName: "sup",
    properties: {},
    children: [
      {
        type: "element",
        tagName: "a",
        properties: {
          href: `#user-content-fn-${num}`,
          id: `user-content-fnref-${num}`,
          dataFootnoteRef: true,
        },
        children: [{ type: "text", value: num }],
      },
    ],
  };
}

test("groups trailing plain word, footnote ref, and trailing punctuation", () => {
  const tree: HastNode = {
    type: "root",
    children: [
      {
        type: "element",
        tagName: "p",
        properties: {},
        children: [
          { type: "text", value: "поддаваться на манипуляции и абьюз" },
          makeSup("2"),
          { type: "text", value: ". Конечно, были попытки" },
        ],
      },
    ],
  };

  rehypeFootnoteKeepTogether()(tree);

  const p = tree.children![0];
  assert.equal(p.children!.length, 3);
  assert.deepEqual(p.children![0], {
    type: "text",
    value: "поддаваться на манипуляции и ",
  });
  assert.deepEqual(p.children![1], {
    type: "element",
    tagName: "span",
    properties: { className: ["footnote-ref-group"] },
    children: [
      { type: "text", value: "абьюз" },
      makeSup("2"),
      { type: "text", value: "." },
    ],
  });
  assert.deepEqual(p.children![2], {
    type: "text",
    value: " Конечно, были попытки",
  });
});

test("splits multi-word formatted phrase so only the final word is bound to footnote", () => {
  const tree: HastNode = {
    type: "root",
    children: [
      {
        type: "element",
        tagName: "p",
        properties: {},
        children: [
          { type: "text", value: "I was playing " },
          {
            type: "element",
            tagName: "em",
            properties: {},
            children: [{ type: "text", value: "Umineko When They Cry" }],
          },
          makeSup("1"),
          { type: "text", value: ", and wondered" },
        ],
      },
    ],
  };

  rehypeFootnoteKeepTogether()(tree);

  const p = tree.children![0];
  assert.deepEqual(p.children![1], {
    type: "element",
    tagName: "em",
    properties: {},
    children: [{ type: "text", value: "Umineko When They " }],
  });
  assert.deepEqual(p.children![2], {
    type: "element",
    tagName: "span",
    properties: { className: ["footnote-ref-group"] },
    children: [
      {
        type: "element",
        tagName: "em",
        properties: {},
        children: [{ type: "text", value: "Cry" }],
      },
      makeSup("1"),
      { type: "text", value: "," },
    ],
  });
  assert.deepEqual(p.children![3], { type: "text", value: " and wondered" });
});

test("groups short single-word atomic inline element and multiple consecutive footnotes", () => {
  const tree: HastNode = {
    type: "root",
    children: [
      {
        type: "element",
        tagName: "p",
        properties: {},
        children: [
          {
            type: "element",
            tagName: "code",
            properties: {},
            children: [{ type: "text", value: "WIP" }],
          },
          makeSup("1"),
          makeSup("2"),
          { type: "text", value: ")" },
        ],
      },
    ],
  };

  rehypeFootnoteKeepTogether()(tree);

  const p = tree.children![0];
  assert.equal(p.children!.length, 1);
  assert.equal(p.children![0].tagName, "span");
  assert.equal(p.children![0].children?.length, 4);
});

test("keeps footnote isolated if preceded by trailing whitespace and no punctuation follows", () => {
  const tree: HastNode = {
    type: "root",
    children: [
      {
        type: "element",
        tagName: "p",
        properties: {},
        children: [
          { type: "text", value: "word " },
          makeSup("1"),
          { type: "text", value: " next" },
        ],
      },
    ],
  };

  rehypeFootnoteKeepTogether()(tree);

  const p = tree.children![0];
  assert.equal(p.children!.length, 3);
  assert.equal(p.children![1].tagName, "sup");
});

test("matches rehype-raw valueless dataFootnoteRef empty-string property in MDX", () => {
  const tree: HastNode = {
    type: "root",
    children: [
      {
        type: "element",
        tagName: "p",
        properties: {},
        children: [
          { type: "text", value: "и абьюз" },
          {
            type: "element",
            tagName: "sup",
            properties: {},
            children: [
              {
                type: "element",
                tagName: "a",
                properties: {
                  href: "#user-content-fn-2",
                  dataFootnoteRef: "",
                },
                children: [{ type: "text", value: "2" }],
              },
            ],
          },
          { type: "text", value: "." },
        ],
      },
    ],
  };

  rehypeFootnoteKeepTogether()(tree);

  const p = tree.children![0];
  assert.equal(p.children!.length, 2);
  assert.equal(p.children![1].tagName, "span");
  assert.deepEqual(p.children![1].properties, {
    className: ["footnote-ref-group"],
  });
});
