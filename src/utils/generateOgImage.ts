import { createHash } from "node:crypto";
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
  hash: string;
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
  hash: string;
};

const OG_CACHE_DIR = path.resolve("./node_modules/.astro/og-cache");
const OG_CACHE_VERSION = "v2";

let cachedFonts: FontSet | undefined;
let cachedMaskot: CachedMaskot | undefined;
let cacheDirReady = false;

function sha256Hex(parts: Array<string | Uint8Array>): string {
  const hash = createHash("sha256");
  for (const part of parts) {
    hash.update(part);
  }
  return hash.digest("hex").slice(0, 24);
}

async function readCacheFile(fileName: string): Promise<Buffer | null> {
  try {
    return await fs.readFile(path.join(OG_CACHE_DIR, fileName));
  } catch {
    return null;
  }
}

async function writeCacheFile(
  fileName: string,
  data: Buffer | string
): Promise<void> {
  try {
    if (!cacheDirReady) {
      await fs.mkdir(OG_CACHE_DIR, { recursive: true });
      cacheDirReady = true;
    }
    await fs.writeFile(path.join(OG_CACHE_DIR, fileName), data);
  } catch {
    // Non-fatal cache write failure; build proceeds without cache.
  }
}

async function readOptionalFile(filePath: string): Promise<Buffer | null> {
  try {
    return await fs.readFile(filePath);
  } catch {
    return null;
  }
}

function toArrayBuffer(buf: Buffer): ArrayBuffer {
  const out = new ArrayBuffer(buf.byteLength);
  new Uint8Array(out).set(buf);
  return out;
}

async function getFonts(): Promise<FontSet> {
  if (cachedFonts) return cachedFonts;

  const regularPath = path.resolve("./src/assets/fonts/Inter-Regular.woff2");
  const boldPath = path.resolve("./src/assets/fonts/Inter-Bold.woff2");
  const monoPath = path.resolve("./src/assets/fonts/UbuntuMono-Regular.woff2");

  const [regularBuf, boldBuf, monoBuf] = await Promise.all([
    readOptionalFile(regularPath),
    readOptionalFile(boldPath),
    readOptionalFile(monoPath),
  ]);
  if (!regularBuf || !boldBuf) {
    throw new Error("Font files are missing in src/assets/fonts/");
  }

  const effectiveMono = monoBuf ?? regularBuf;
  cachedFonts = {
    regular: toArrayBuffer(regularBuf),
    bold: toArrayBuffer(boldBuf),
    mono: toArrayBuffer(effectiveMono),
    hash: sha256Hex([regularBuf, boldBuf, effectiveMono]),
  };
  return cachedFonts;
}

async function getMaskotData(): Promise<CachedMaskot> {
  if (cachedMaskot) return cachedMaskot;

  const maskotPath = path.resolve("./src/assets/images/maskot.webp");
  const maskotBuf = await readOptionalFile(maskotPath);
  if (!maskotBuf) {
    throw new Error("Mascot image is missing at src/assets/images/maskot.webp");
  }

  const sourceHash = sha256Hex([OG_CACHE_VERSION, maskotBuf]);
  const cacheFile = `maskot-${sourceHash}.json`;
  const cachedRaw = await readCacheFile(cacheFile);
  if (cachedRaw) {
    try {
      const parsed = JSON.parse(cachedRaw.toString("utf8")) as CachedMaskot;
      if (parsed.uri && parsed.width > 0 && parsed.height > 0) {
        cachedMaskot = { ...parsed, hash: sourceHash };
        return cachedMaskot;
      }
    } catch {
      // Ignore corrupt cache entry and regenerate.
    }
  }

  // Bake a silhouette-following drop-shadow once per build (Satori ignores CSS filter: drop-shadow).
  const padX = 28;
  const padTop = 24;
  const shadowOffsetY = 8;
  const blurPadBottom = 24;

  const fg = await sharp(maskotBuf)
    .trim()
    .resize({ width: 560, height: 578, fit: "inside" })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width: w, height: h } = fg.info;
  const canvasW = w + padX * 2;
  const canvasH = h + padTop;

  const shadowRaw = Buffer.allocUnsafe(fg.data.length);
  for (let i = 0; i < fg.data.length; i += 4) {
    shadowRaw[i] = 10;
    shadowRaw[i + 1] = 14;
    shadowRaw[i + 2] = 22;
    shadowRaw[i + 3] = fg.data[i + 3];
  }

  const extendedShadow = await sharp(shadowRaw, {
    raw: { width: w, height: h, channels: 4 },
  })
    .extend({
      top: padTop + shadowOffsetY,
      bottom: blurPadBottom,
      left: padX,
      right: padX,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .blur(12)
    .raw()
    .toBuffer({ resolveWithObject: true });

  const blurredShadow = await sharp(extendedShadow.data, {
    raw: {
      width: extendedShadow.info.width,
      height: extendedShadow.info.height,
      channels: 4,
    },
  })
    .extract({ left: 0, top: 0, width: canvasW, height: canvasH })
    .raw()
    .toBuffer({ resolveWithObject: true });

  for (let i = 3; i < blurredShadow.data.length; i += 4) {
    blurredShadow.data[i] = Math.round(blurredShadow.data[i] * 0.44);
  }

  const composited = await sharp(blurredShadow.data, {
    raw: { width: canvasW, height: canvasH, channels: 4 },
  })
    .composite([
      {
        input: fg.data,
        raw: { width: w, height: h, channels: 4 },
        left: padX,
        top: padTop,
      },
    ])
    .png({ compressionLevel: 6, effort: 1 })
    .toBuffer();

  cachedMaskot = {
    uri: `data:image/png;base64,${composited.toString("base64")}`,
    width: Math.round(canvasW / 2),
    height: Math.round(canvasH / 2),
    hash: sourceHash,
  };
  await writeCacheFile(cacheFile, JSON.stringify(cachedMaskot));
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
  markup: Parameters<typeof satori>[0],
  fonts: FontSet
): Promise<Buffer> {
  const svg = await satori(markup, {
    width: OG_IMAGE_WIDTH,
    height: OG_IMAGE_HEIGHT,
    embedFont: true,
    fonts: [
      { name: "Inter", data: fonts.regular, weight: 400, style: "normal" },
      { name: "Inter", data: fonts.bold, weight: 700, style: "normal" },
      { name: "Ubuntu Mono", data: fonts.mono, weight: 400, style: "normal" },
    ],
  });

  return sharp(Buffer.from(svg))
    .png({ compressionLevel: 6, effort: 1 })
    .toBuffer();
}

function pngResponse(pngBuffer: Buffer): Response {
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
  const [fonts, maskot] = await Promise.all([getFonts(), getMaskotData()]);

  const cacheKey = sha256Hex([
    OG_CACHE_VERSION,
    fonts.hash,
    maskot.hash,
    JSON.stringify({
      eyebrow: eyebrow ?? "",
      title,
      trimmedDescription,
      resolvedTitleSize,
      footerLeft: footerLeft ?? "",
      footerRight: footerRight ?? "",
      colors: [
        nordPalette[0],
        nordPalette[2],
        nordPalette[4],
        nordPalette[6],
        nordPalette[8],
        ogSurface.bgMid,
        ogSurface.card,
      ],
    }),
  ]);
  const cacheFile = `card-${cacheKey}.png`;
  const cachedPng = await readCacheFile(cacheFile);
  if (cachedPng) {
    return pngResponse(cachedPng);
  }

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

  const pngBuffer = await generateOgImage(
    markup as Parameters<typeof satori>[0],
    fonts
  );
  await writeCacheFile(cacheFile, pngBuffer);
  return pngResponse(pngBuffer);
}
