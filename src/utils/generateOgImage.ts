import fs from "node:fs";
import path from "node:path";
import satori from "satori";
import sharp from "sharp";
import { nord } from "@/constants/nord";
import { computeOgTitleSize, truncateOgDescription } from "@/utils/ogHelpers";

type FontSet = {
  regular: ArrayBuffer;
  bold: ArrayBuffer;
  mono: ArrayBuffer;
};

type SatoriChild = SatoriNode | string;

type SatoriNode = {
  type: string;
  props: {
    style?: Record<string, string | number>;
    children?: SatoriChild | SatoriChild[];
  };
};

let cachedFonts: FontSet | undefined;

function readFontBuffer(fontPath: string): ArrayBuffer {
  const buf = fs.readFileSync(fontPath);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

function getFonts(): FontSet {
  if (cachedFonts) return cachedFonts;

  const regularPath = path.resolve("./public/fonts/Inter-Regular.woff2");
  const boldPath = path.resolve("./public/fonts/Inter-Bold.woff2");
  const monoPath = path.resolve("./public/fonts/UbuntuMono-Regular.woff2");

  if (!fs.existsSync(regularPath) || !fs.existsSync(boldPath)) {
    throw new Error("Font files are missing in public/fonts/");
  }

  cachedFonts = {
    regular: readFontBuffer(regularPath),
    bold: readFontBuffer(boldPath),
    mono: fs.existsSync(monoPath)
      ? readFontBuffer(monoPath)
      : readFontBuffer(regularPath),
  };
  return cachedFonts;
}

function el(
  type: string,
  style: Record<string, string | number>,
  children?: SatoriChild | SatoriChild[]
): SatoriNode {
  return {
    type,
    props: children === undefined ? { style } : { style, children },
  };
}

export async function generateOgImage(
  markup: Parameters<typeof satori>[0]
): Promise<Response> {
  const { regular, bold, mono } = getFonts();

  const svg = await satori(markup, {
    width: 1200,
    height: 630,
    embedFont: true,
    fonts: [
      { name: "Inter", data: regular, weight: 400, style: "normal" },
      { name: "Inter", data: bold, weight: 700, style: "normal" },
      { name: "Ubuntu Mono", data: mono, weight: 400, style: "normal" },
    ],
  });

  const pngBuffer = await sharp(Buffer.from(svg)).png().toBuffer();

  return new Response(new Uint8Array(pngBuffer), {
    headers: { "Content-Type": "image/png" },
  });
}

type OgCardOptions = {
  eyebrow?: string;
  title: string;
  description?: string;
  titleSize?: number;
  footerLeft?: string;
  footerRight?: string;
};

const NORD_PILLS = [
  { color: nord[0], border: "1px solid rgba(236, 239, 244, 0.14)" },
  { color: nord[3], border: "none" },
  { color: nord[10], border: "none" },
  { color: nord[8], border: "none" },
];

export async function renderOgCard({
  eyebrow,
  title,
  description,
  titleSize = 58,
  footerLeft,
  footerRight,
}: OgCardOptions): Promise<Response> {
  const trimmedDescription = truncateOgDescription(description);
  const resolvedTitleSize = computeOgTitleSize(title, titleSize);

  const eyebrowNode = eyebrow
    ? el(
        "div",
        {
          display: "flex",
          alignItems: "center",
          padding: "10px 20px",
          borderRadius: 9999,
          backgroundColor: "rgba(136, 192, 208, 0.13)",
          border: "1px solid rgba(136, 192, 208, 0.26)",
        },
        [
          el("div", {
            width: 10,
            height: 10,
            borderRadius: 9999,
            backgroundColor: nord[8],
            marginRight: 12,
          }),
          el(
            "span",
            {
              fontSize: 21,
              fontWeight: 700,
              color: nord[6],
            },
            eyebrow
          ),
        ]
      )
    : el("div", {});

  const nordPillsNode = el(
    "div",
    { display: "flex", alignItems: "center" },
    NORD_PILLS.map((pill, idx) =>
      el("div", {
        width: 14,
        height: 40,
        borderRadius: 9999,
        backgroundColor: pill.color,
        border: pill.border,
        marginLeft: idx === 0 ? 0 : 7,
      })
    )
  );

  const bodyChildren: SatoriNode[] = [
    el(
      "div",
      {
        fontSize: resolvedTitleSize,
        fontWeight: 700,
        lineHeight: 1.14,
        letterSpacing: "-0.02em",
        color: nord[6],
        maxWidth: 960,
      },
      title
    ),
  ];

  if (trimmedDescription) {
    bodyChildren.push(
      el(
        "div",
        {
          marginTop: 20,
          fontSize: 26,
          lineHeight: 1.42,
          color: nord[4],
          maxWidth: 920,
        },
        trimmedDescription
      )
    );
  }

  const footerChildren: SatoriNode[] = [];
  if (footerLeft) {
    footerChildren.push(
      el("span", { fontSize: 22, color: nord[4] }, footerLeft)
    );
  }
  if (footerRight) {
    footerChildren.push(
      el(
        "span",
        { fontFamily: "Ubuntu Mono", fontSize: 23, color: nord[8] },
        footerRight
      )
    );
  }

  const markup = el(
    "div",
    {
      width: "100%",
      height: "100%",
      display: "flex",
      padding: 40,
      boxSizing: "border-box",
      backgroundColor: nord[0],
      backgroundImage:
        "radial-gradient(circle at 86% 14%, rgba(94, 129, 172, 0.28) 0%, rgba(46, 52, 64, 0) 56%)",
      fontFamily: "Inter",
      color: nord[6],
    },
    el(
      "div",
      {
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: "48px 54px",
        boxSizing: "border-box",
        borderRadius: 36,
        backgroundColor: "#353c4a",
        backgroundImage:
          "radial-gradient(circle at 92% 10%, rgba(136, 192, 208, 0.1) 0%, rgba(53, 60, 74, 0) 48%)",
        border: "1.5px solid rgba(76, 86, 106, 0.6)",
      },
      [
        el(
          "div",
          {
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            width: "100%",
          },
          [eyebrowNode, nordPillsNode]
        ),
        el(
          "div",
          {
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            flex: 1,
            padding: "20px 0",
          },
          bodyChildren
        ),
        el(
          "div",
          {
            display: "flex",
            justifyContent:
              footerLeft && footerRight
                ? "space-between"
                : footerRight
                  ? "flex-end"
                  : "flex-start",
            alignItems: "center",
            width: "100%",
            paddingTop: 22,
            borderTop: "1.5px solid rgba(76, 86, 106, 0.52)",
          },
          footerChildren
        ),
      ]
    )
  );

  return generateOgImage(markup as Parameters<typeof satori>[0]);
}
