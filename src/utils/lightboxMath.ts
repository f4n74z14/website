import {
  asClampedScale,
  asPixels,
  clampNormalizedProgress,
  type ClampedScale,
  type NormalizedProgress,
  type Pixels,
} from "./branded";
import {
  ensures,
  isFiniteNumber,
  isNonNegativeFinite,
  isPositiveFinite,
  requires,
} from "./contract";

export type BoxRect = {
  left: Pixels;
  top: Pixels;
  width: Pixels;
  height: Pixels;
};

export type RectInput = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export type LightboxTransform = {
  scale: ClampedScale;
  x: Pixels;
  y: Pixels;
};

export type TransformInput = {
  scale: number;
  x: number;
  y: number;
};

export const LIGHTBOX_MIN_SCALE: ClampedScale = asClampedScale(1);
export const LIGHTBOX_MAX_SCALE: ClampedScale = asClampedScale(4);
export const LIGHTBOX_DOUBLE_TAP_SCALE: ClampedScale = asClampedScale(2.5);
const LIGHTBOX_SWIPE_DISMISS_PX = 90;
const LIGHTBOX_SWIPE_VELOCITY_THRESHOLD = 0.45;

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

function isValidRect(rect: RectInput): boolean {
  return (
    isFiniteNumber(rect.left) &&
    isFiniteNumber(rect.top) &&
    isNonNegativeFinite(rect.width) &&
    isNonNegativeFinite(rect.height)
  );
}

export function computeLightboxTargetRect(
  viewportW: number,
  viewportH: number,
  sourceW: number,
  sourceH: number,
  naturalW = 0,
  naturalH = 0,
  maxWidthRatio = 0.92,
  maxHeightRatio = 0.86
): BoxRect {
  requires(
    isFiniteNumber(viewportW) &&
      isFiniteNumber(viewportH) &&
      isFiniteNumber(sourceW) &&
      isFiniteNumber(sourceH) &&
      isFiniteNumber(naturalW) &&
      isFiniteNumber(naturalH),
    "computeLightboxTargetRect requires finite dimensions"
  );
  requires(
    isPositiveFinite(maxWidthRatio) &&
      maxWidthRatio <= 1 &&
      isPositiveFinite(maxHeightRatio) &&
      maxHeightRatio <= 1,
    "computeLightboxTargetRect max ratios must stay within (0, 1]"
  );

  const safeW = naturalW > 0 ? naturalW : sourceW;
  const safeH = naturalH > 0 ? naturalH : sourceH;
  if (viewportW <= 0 || viewportH <= 0 || safeW <= 0 || safeH <= 0) {
    return {
      left: asPixels(viewportW / 2),
      top: asPixels(viewportH / 2),
      width: asPixels(0),
      height: asPixels(0),
    };
  }

  const maxW = viewportW * maxWidthRatio;
  const maxH = viewportH * maxHeightRatio;
  const fitScale = Math.min(maxW / safeW, maxH / safeH);
  const width = Math.round(safeW * fitScale);
  const height = Math.round(safeH * fitScale);
  const rect: BoxRect = {
    left: asPixels((viewportW - width) / 2),
    top: asPixels((viewportH - height) / 2),
    width: asPixels(width),
    height: asPixels(height),
  };

  ensures(
    rect.width >= 0 &&
      rect.height >= 0 &&
      rect.width <= maxW + 1 &&
      rect.height <= maxH + 1,
    "computeLightboxTargetRect must fit fitted dimensions within viewport bounds"
  );
  return rect;
}

export function computeFlipTransform(
  sourceRect: RectInput,
  targetRect: RectInput
): LightboxTransform {
  requires(
    isValidRect(sourceRect) && isValidRect(targetRect),
    "computeFlipTransform requires finite non-negative rects"
  );
  if (targetRect.width <= 0 || targetRect.height <= 0) {
    return { scale: asClampedScale(1), x: asPixels(0), y: asPixels(0) };
  }

  const sourceCx = sourceRect.left + sourceRect.width / 2;
  const sourceCy = sourceRect.top + sourceRect.height / 2;
  const targetCx = targetRect.left + targetRect.width / 2;
  const targetCy = targetRect.top + targetRect.height / 2;

  const rawScale =
    sourceRect.width > 0 && sourceRect.height > 0
      ? Math.min(
          sourceRect.width / targetRect.width,
          sourceRect.height / targetRect.height
        )
      : 1;
  const transform: LightboxTransform = {
    scale: asClampedScale(isPositiveFinite(rawScale) ? rawScale : 1),
    x: asPixels(sourceCx - targetCx),
    y: asPixels(sourceCy - targetCy),
  };
  ensures(
    isPositiveFinite(transform.scale),
    "computeFlipTransform must produce positive scale"
  );
  return transform;
}

export function clampPan(
  scale: number,
  x: number,
  y: number,
  baseW: number,
  baseH: number,
  viewportW: number,
  viewportH: number
): { x: Pixels; y: Pixels } {
  requires(
    isPositiveFinite(scale) &&
      isFiniteNumber(x) &&
      isFiniteNumber(y) &&
      isNonNegativeFinite(baseW) &&
      isNonNegativeFinite(baseH) &&
      isNonNegativeFinite(viewportW) &&
      isNonNegativeFinite(viewportH),
    "clampPan requires positive scale and finite non-negative dimensions"
  );
  const maxX = Math.max(0, (baseW * scale - viewportW) / 2);
  const maxY = Math.max(0, (baseH * scale - viewportH) / 2);
  const out = {
    x: asPixels(clamp(x, -maxX, maxX) || 0),
    y: asPixels(clamp(y, -maxY, maxY) || 0),
  };
  ensures(
    Math.abs(out.x) <= maxX + 1e-9 && Math.abs(out.y) <= maxY + 1e-9,
    "clampPan must constrain offset within half-overflow bounds"
  );
  return out;
}

export function zoomAroundPoint(
  current: TransformInput,
  nextScaleRaw: number,
  clientX: number,
  clientY: number,
  baseW: number,
  baseH: number,
  viewportW: number,
  viewportH: number,
  minScale: number = LIGHTBOX_MIN_SCALE,
  maxScale: number = LIGHTBOX_MAX_SCALE
): LightboxTransform {
  requires(
    isPositiveFinite(minScale) &&
      isPositiveFinite(maxScale) &&
      minScale <= maxScale,
    "zoomAroundPoint requires valid positive [minScale, maxScale] bounds"
  );
  requires(
    isFiniteNumber(current.scale) &&
      isFiniteNumber(current.x) &&
      isFiniteNumber(current.y) &&
      isFiniteNumber(nextScaleRaw) &&
      isFiniteNumber(clientX) &&
      isFiniteNumber(clientY),
    "zoomAroundPoint requires finite transform and focal coordinates"
  );
  const scale = clamp(nextScaleRaw, minScale, maxScale);
  if (scale <= minScale + 0.001 || current.scale <= 0) {
    return {
      scale: asClampedScale(minScale, minScale, maxScale),
      x: asPixels(0),
      y: asPixels(0),
    };
  }

  const cx = viewportW / 2;
  const cy = viewportH / 2;
  const localX = (clientX - cx - current.x) / current.scale;
  const localY = (clientY - cy - current.y) / current.scale;
  const rawX = clientX - cx - localX * scale;
  const rawY = clientY - cy - localY * scale;

  const clamped = clampPan(
    scale,
    rawX,
    rawY,
    baseW,
    baseH,
    viewportW,
    viewportH
  );
  const result: LightboxTransform = {
    scale: asClampedScale(scale, minScale, maxScale),
    x: clamped.x,
    y: clamped.y,
  };
  ensures(
    result.scale >= minScale && result.scale <= maxScale,
    "zoomAroundPoint scale must remain clamped within [minScale, maxScale]"
  );
  return result;
}

export function computeSwipeDismissState(offsetY: number): {
  scale: ClampedScale;
  backdropOpacity: NormalizedProgress;
} {
  requires(
    isFiniteNumber(offsetY),
    `computeSwipeDismissState requires finite offsetY, got ${offsetY}`
  );
  const dist = Math.abs(offsetY);
  const progress = clampNormalizedProgress(dist / 320);
  const state = {
    scale: asClampedScale(1 - progress * 0.14, 0.86, 1),
    backdropOpacity: clampNormalizedProgress(1 - progress * 0.58),
  };
  ensures(
    state.backdropOpacity >= 0.42 - 1e-9 && state.backdropOpacity <= 1,
    "computeSwipeDismissState backdropOpacity must remain within [0.42, 1]"
  );
  return state;
}

export function shouldDismissSwipe(
  offsetY: number,
  velocityY: number
): boolean {
  requires(
    isFiniteNumber(offsetY) && isFiniteNumber(velocityY),
    "shouldDismissSwipe requires finite offsetY and velocityY"
  );
  return (
    Math.abs(offsetY) >= LIGHTBOX_SWIPE_DISMISS_PX ||
    Math.abs(velocityY) >= LIGHTBOX_SWIPE_VELOCITY_THRESHOLD
  );
}

export function isRectInViewport(
  rect: RectInput,
  viewportW: number,
  viewportH: number
): boolean {
  requires(
    isValidRect(rect) && isFiniteNumber(viewportW) && isFiniteNumber(viewportH),
    "isRectInViewport requires finite rect and viewport bounds"
  );
  return (
    rect.width > 0 &&
    rect.height > 0 &&
    rect.left + rect.width > 0 &&
    rect.left < viewportW &&
    rect.top + rect.height > 0 &&
    rect.top < viewportH
  );
}

export function formatZoomPercent(scale: number): string {
  requires(
    isPositiveFinite(scale),
    `formatZoomPercent requires positive finite scale, got ${scale}`
  );
  return `${Math.round(scale * 100)}%`;
}

/**
 * Scales CSS pixel lengths (e.g. box-shadow and drop-shadow offsets/blur) by
 * `1 / scale` so shadows keep matching rendered screen size under `scale()`.
 */
export function scaleCssPxLengths(value: string, scale: number): string {
  requires(
    isPositiveFinite(scale),
    `scaleCssPxLengths requires positive finite scale, got ${scale}`
  );
  if (!value || value === "none") return value;
  const invScale = 1 / Math.max(scale, 0.05);
  if (Math.abs(invScale - 1) < 1e-4) return value;
  return value.replace(/(-?(?:\d+(?:\.\d+)?|\.\d+))px\b/g, (_, num: string) => {
    const px = Number.parseFloat(num);
    if (px === 0) return "0px";
    return `${Number((px * invScale).toFixed(3))}px`;
  });
}
