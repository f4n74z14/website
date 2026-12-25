export type ParallaxAssetKey = "maskot" | "tough-choice";

export type ParallaxAssetMeta = {
  key: ParallaxAssetKey | null;
  isTransparent: boolean;
  isAnimated: boolean;
};

export type ParallaxRenderMode = "plain" | "parallax";

const MASKOT_FILE_RE = /^maskot(?:[.-][^/]*)?\.webp$/i;
const TOUGH_CHOICE_FILE_RE = /^tough-choice(?:[.-][^/]*)?\.webp$/i;
const ANIMATED_ASSET_RE = /^(?:pingu(?:[.-][^/]*)?\.avif|.*\.gif)$/i;
const MAX_DISPLAY_WIDTH = 1280;

function extractFileName(
  src: string | { src?: string } | null | undefined
): string {
  const raw = typeof src === "string" ? src : (src?.src ?? "");
  const clean = raw.split(/[?#]/)[0];
  const idx = clean.lastIndexOf("/");
  return idx >= 0 ? clean.slice(idx + 1) : clean;
}

export function resolveParallaxAsset(
  src: string | { src?: string } | null | undefined
): ParallaxAssetMeta {
  const name = extractFileName(src);
  if (ANIMATED_ASSET_RE.test(name)) {
    return { key: null, isTransparent: false, isAnimated: true };
  }
  if (MASKOT_FILE_RE.test(name)) {
    return { key: "maskot", isTransparent: true, isAnimated: false };
  }
  if (TOUGH_CHOICE_FILE_RE.test(name)) {
    return { key: "tough-choice", isTransparent: false, isAnimated: false };
  }
  return { key: null, isTransparent: false, isAnimated: false };
}

export function resolveParallaxRenderMode(opts: {
  isSkeletonPreview: boolean;
  parallax?: boolean;
  isAnimated: boolean;
}): ParallaxRenderMode {
  if (opts.parallax === false || opts.isSkeletonPreview || opts.isAnimated) {
    return "plain";
  }
  return "parallax";
}

function parsePositiveInt(val: number | string | null | undefined): number | null {
  if (typeof val === "number") {
    return Number.isFinite(val) && val > 0 ? Math.round(val) : null;
  }
  if (typeof val === "string" && val.trim() !== "") {
    const n = Number(val);
    return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
  }
  return null;
}

export function resolveParallaxDimensions(opts: {
  attrW?: number | string | null;
  attrH?: number | string | null;
  naturalW?: number | null;
  naturalH?: number | null;
}): { width?: number; height?: number } {
  const aw = parsePositiveInt(opts.attrW);
  const ah = parsePositiveInt(opts.attrH);
  const nw = parsePositiveInt(opts.naturalW);
  const nh = parsePositiveInt(opts.naturalH);

  if (aw && ah) {
    return { width: aw, height: ah };
  }
  if (aw && nw && nh) {
    return { width: aw, height: Math.max(1, Math.round((aw * nh) / nw)) };
  }
  if (ah && nw && nh) {
    return { width: Math.max(1, Math.round((ah * nw) / nh)), height: ah };
  }
  if (nw && nh) {
    if (nw > MAX_DISPLAY_WIDTH) {
      return {
        width: MAX_DISPLAY_WIDTH,
        height: Math.max(1, Math.round((MAX_DISPLAY_WIDTH * nh) / nw)),
      };
    }
    return { width: nw, height: nh };
  }
  return {};
}
