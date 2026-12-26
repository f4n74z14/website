import {
  asClampedScale,
  clampNormalizedProgress,
  type ClampedScale,
  type NormalizedProgress,
} from "./branded";

export type BoxRect = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export type LightboxTransform = {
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
  const safeW = naturalW > 0 ? naturalW : sourceW;
  const safeH = naturalH > 0 ? naturalH : sourceH;
  if (viewportW <= 0 || viewportH <= 0 || safeW <= 0 || safeH <= 0) {
    return { left: viewportW / 2, top: viewportH / 2, width: 0, height: 0 };
  }

  const maxW = viewportW * maxWidthRatio;
  const maxH = viewportH * maxHeightRatio;
  const fitScale = Math.min(maxW / safeW, maxH / safeH);
  const width = Math.round(safeW * fitScale);
  const height = Math.round(safeH * fitScale);

  return {
    left: (viewportW - width) / 2,
    top: (viewportH - height) / 2,
    width,
    height,
  };
}

export function computeFlipTransform(
  sourceRect: BoxRect,
  targetRect: BoxRect
): LightboxTransform {
  if (targetRect.width <= 0 || targetRect.height <= 0) {
    return { scale: 1, x: 0, y: 0 };
  }

  const sourceCx = sourceRect.left + sourceRect.width / 2;
  const sourceCy = sourceRect.top + sourceRect.height / 2;
  const targetCx = targetRect.left + targetRect.width / 2;
  const targetCy = targetRect.top + targetRect.height / 2;

  const scale = Math.min(
    sourceRect.width / targetRect.width,
    sourceRect.height / targetRect.height
  );

  return {
    scale: Number.isFinite(scale) && scale > 0 ? scale : 1,
    x: sourceCx - targetCx,
    y: sourceCy - targetCy,
  };
}

export function clampPan(
  scale: number,
  x: number,
  y: number,
  baseW: number,
  baseH: number,
  viewportW: number,
  viewportH: number
): { x: number; y: number } {
  const maxX = Math.max(0, (baseW * scale - viewportW) / 2);
  const maxY = Math.max(0, (baseH * scale - viewportH) / 2);

  return {
    x: clamp(x, -maxX, maxX) || 0,
    y: clamp(y, -maxY, maxY) || 0,
  };
}

export function zoomAroundPoint(
  current: LightboxTransform,
  nextScaleRaw: number,
  clientX: number,
  clientY: number,
  baseW: number,
  baseH: number,
  viewportW: number,
  viewportH: number,
  minScale = LIGHTBOX_MIN_SCALE,
  maxScale = LIGHTBOX_MAX_SCALE
): LightboxTransform {
  const scale = clamp(nextScaleRaw, minScale, maxScale);
  if (scale <= minScale + 0.001 || current.scale <= 0) {
    return { scale: minScale, x: 0, y: 0 };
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
  return { scale, x: clamped.x, y: clamped.y };
}

export function computeSwipeDismissState(offsetY: number): {
  scale: ClampedScale;
  backdropOpacity: NormalizedProgress;
} {
  const dist = Math.abs(offsetY);
  const progress = clampNormalizedProgress(dist / 320);
  return {
    scale: asClampedScale(1 - progress * 0.14),
    backdropOpacity: clampNormalizedProgress(1 - progress * 0.58),
  };
}

export function shouldDismissSwipe(
  offsetY: number,
  velocityY: number
): boolean {
  return (
    Math.abs(offsetY) >= LIGHTBOX_SWIPE_DISMISS_PX ||
    Math.abs(velocityY) >= LIGHTBOX_SWIPE_VELOCITY_THRESHOLD
  );
}

export function isRectInViewport(
  rect: BoxRect,
  viewportW: number,
  viewportH: number
): boolean {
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
  return `${Math.round(scale * 100)}%`;
}
