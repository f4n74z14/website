import fs from "node:fs/promises";
import path from "node:path";
import satori from "satori";
import sharp from "sharp";
import { nordPalette, nordRgba, ogSurface } from "@/constants/nord";
import {
  OG_IMAGE_HEIGHT,
  OG_IMAGE_WIDTH,
  computeOgTitleSize,
  truncateOgDescription,
} from "@/utils/ogHelpers";

type FontSet = {
  regular: ArrayBuffer;
  bold: ArrayBuffer;
  mono: ArrayBuffer;
};

type SatoriChild = SatoriNode | string;

type SatoriNode = {
  type: string;
  props: {
    src?: string;
    width?: number;
    height?: number;
    alt?: string;
    style?: Record<string, string | number>;
    children?: SatoriChild | SatoriChild[];
  };
};

type CachedMaskot = {
  uri: string;
  width: number;
  height: number;
};

let cachedFonts: FontSet | undefined;
let cachedMaskot: CachedMaskot | undefined;

async function readFontBuffer(fontPath: string): Promise<ArrayBuffer> {
  const buf = await fs.readFile(fontPath);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function getFonts(): Promise<FontSet> {
  if (cachedFonts) return cachedFonts;

  const regularPath = path.resolve("./src/assets/fonts/Inter-Regular.woff2");
  const boldPath = path.resolve("./src/assets/fonts/Inter-Bold.woff2");
  const monoPath = path.resolve("./src/assets/fonts/UbuntuMono-Regular.woff2");

  const [hasRegular, hasBold, hasMono] = await Promise.all([
    fileExists(regularPath),
    fileExists(boldPath),
    fileExists(monoPath),
  ]);
  if (!hasRegular || !hasBold) {
    throw new Error("Font files are missing in src/assets/fonts/");
  }

  const [regular, bold] = await Promise.all([
    readFontBuffer(regularPath),
    readFontBuffer(boldPath),
  ]);
  const mono = hasMono ? await readFontBuffer(monoPath) : regular;
  cachedFonts = { regular, bold, mono };
  return cachedFonts;
}

async function getMaskotData(): Promise<CachedMaskot> {
  if (cachedMaskot) return cachedMaskot;

  const maskotPath = path.resolve("./src/assets/images/maskot.webp");
  if (!(await fileExists(maskotPath))) {
    throw new Error("Mascot image is missing at src/assets/images/maskot.webp");
  }

  // Bake a silhouette-following drop-shadow once per build (Satori ignores CSS filter: drop-shadow).
  const padX = 28;
  const padTop = 24;
  const shadowOffsetY = 8;
  const blurPadBottom = 24;

  const fg = await sharp(maskotPath)
    .trim()
    .resize({ width: 560, height: 578, fit: "inside" })
    .ensureAlpha()
    .png()
    .toBuffer({ resolveWithObject: true });

  const { width: w, height: h } = fg.info;
  const canvasW = w + padX * 2;
  const canvasH = h + padTop;

  const alphaMask = await sharp(fg.data).extractChannel("alpha").toBuffer();

  const extendedShadow = await sharp({
    create: {
      width: w,
      height: h,
      channels: 3,
      background: { r: 10, g: 14, b: 22 },
    },
  })
    .joinChannel(alphaMask)
    .png()
    .extend({
      top: padTop + shadowOffsetY,
      bottom: blurPadBottom,
      left: padX,
      right: padX,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .blur(12)
    .png()
    .toBuffer();

  const blurredShadow = await sharp(extendedShadow)
    .extract({ left: 0, top: 0, width: canvasW, height: canvasH })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  for (let i = 3; i < blurredShadow.data.length; i += 4) {
    blurredShadow.data[i] = Math.round(blurredShadow.data[i] * 0.44);
  }

  const softShadow = await sharp(blurredShadow.data, {
    raw: { width: canvasW, height: canvasH, channels: 4 },
  })
    .png()
    .toBuffer();

  const composited = await sharp({
    create: {
      width: canvasW,
      height: canvasH,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([
      { input: softShadow, left: 0, top: 0 },
      { input: fg.data, left: padX, top: padTop },
    ])
    .png()
    .toBuffer();

  cachedMaskot = {
    uri: `data:image/png;base64,${composited.toString("base64")}`,
    width: Math.round(canvasW / 2),
    height: Math.round(canvasH / 2),
  };
  return cachedMaskot;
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

async function generateOgImage(
  markup: Parameters<typeof satori>[0]
): Promise<Response> {
  const { regular, bold, mono } = await getFonts();

  const svg = await satori(markup, {
    width: OG_IMAGE_WIDTH,
    height: OG_IMAGE_HEIGHT,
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
  const maskot = await getMaskotData();

  const eyebrowNode = eyebrow
    ? el(
        "div",
        {
          display: "flex",
          alignItems: "center",
          padding: "10px 22px",
          borderRadius: 9999,
          backgroundColor: nordRgba(nordPalette[8], 0.14),
          border: `1px solid ${nordRgba(nordPalette[8], 0.34)}`,
        },
        [
          el("div", {
            width: 10,
            height: 10,
            borderRadius: 9999,
            backgroundColor: nordPalette[8],
            marginRight: 12,
          }),
          el(
            "span",
            {
              fontSize: 22,
              fontWeight: 700,
              letterSpacing: "0.01em",
              color: nordPalette[6],
            },
            eyebrow
          ),
        ]
      )
    : el("div", {});

  const textChildren: SatoriNode[] = [
    el(
      "div",
      {
        fontSize: resolvedTitleSize,
        fontWeight: 700,
        lineHeight: 1.12,
        letterSpacing: "-0.025em",
        color: nordPalette[6],
      },
      title
    ),
  ];

  if (trimmedDescription) {
    textChildren.push(
      el(
        "div",
        {
          marginTop: 22,
          fontSize: 27,
          lineHeight: 1.4,
          color: nordPalette[4],
        },
        trimmedDescription
      )
    );
  }

  const maskotNode: SatoriNode = {
    type: "img",
    props: {
      src: maskot.uri,
      width: maskot.width,
      height: maskot.height,
      alt: "",
      style: {
        width: maskot.width,
        height: maskot.height,
        objectFit: "contain",
      },
    },
  };

  const footerChildren: SatoriNode[] = [];
  if (footerLeft) {
    footerChildren.push(
      el("span", { fontSize: 23, color: nordPalette[4] }, footerLeft)
    );
  }
  if (footerRight) {
    footerChildren.push(
      el(
        "span",
        { fontFamily: "Ubuntu Mono", fontSize: 24, color: nordPalette[8] },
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
      padding: 36,
      boxSizing: "border-box",
      backgroundColor: nordPalette[0],
      backgroundImage: `linear-gradient(135deg, ${nordPalette[0]} 0%, ${ogSurface.bgMid} 60%, ${nordPalette[0]} 100%)`,
      fontFamily: "Inter",
      color: nordPalette[6],
    },
    el(
      "div",
      {
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: "46px 52px 40px",
        boxSizing: "border-box",
        borderRadius: 36,
        backgroundColor: ogSurface.card,
        backgroundImage: `linear-gradient(145deg, ${nordRgba(nordPalette[2], 0.36)} 0%, ${nordRgba(ogSurface.card, 0)} 48%, ${nordRgba(nordPalette[8], 0.08)} 100%)`,
        border: `1.5px solid ${nordRgba(nordPalette[8], 0.16)}`,
      },
      [
        el(
          "div",
          {
            display: "flex",
            justifyContent: "flex-start",
            alignItems: "center",
            width: "100%",
          },
          [eyebrowNode]
        ),
        el(
          "div",
          {
            display: "flex",
            flexDirection: "row",
            alignItems: "flex-end",
            justifyContent: "space-between",
            flex: 1,
            width: "100%",
            paddingTop: 12,
          },
          [
            el(
              "div",
              {
                display: "flex",
                flexDirection: "column",
                justifyContent: "center",
                flex: 1,
                height: "100%",
                paddingRight: 28,
                paddingBottom: 22,
              },
              textChildren
            ),
            el(
              "div",
              {
                display: "flex",
                alignItems: "flex-end",
                justifyContent: "flex-end",
                flexShrink: 0,
                width: maskot.width,
              },
              [maskotNode]
            ),
          ]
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
            borderTop: `1.5px solid ${nordRgba(nordPalette[8], 0.22)}`,
          },
          footerChildren
        ),
      ]
    )
  );

  return generateOgImage(markup as Parameters<typeof satori>[0]);
}
