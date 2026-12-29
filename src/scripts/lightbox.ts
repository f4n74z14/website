import {
  createSvgIcon,
  prefersReducedMotion,
  readCssDurationMs,
  readCssMotionVar,
} from "@/utils/client";
import { asPixels } from "@/utils/branded";
import { ensures, isFiniteNumber } from "@/utils/contract";
import { createLightboxFsm } from "@/utils/lightboxFsm";
import {
  LIGHTBOX_DOUBLE_TAP_SCALE,
  LIGHTBOX_MAX_SCALE,
  LIGHTBOX_MIN_SCALE,
  clampPan,
  computeFlipTransform,
  computeLightboxTargetRect,
  computeSwipeDismissState,
  formatZoomPercent,
  isRectInViewport,
  scaleCssPxLengths,
  shouldDismissSwipe,
  zoomAroundPoint,
  type BoxRect,
  type LightboxTransform,
} from "@/utils/lightboxMath";

export type LightboxStrings = {
  zoomImage: string;
  zoomImageGeneral: string;
  imagePreviewGeneral: string;
  imagePreview: string;
  closeImagePreview: string;
  zoomIn: string;
  zoomOut: string;
  resetZoom: string;
};

const DEFAULT_OPEN_MS = 350;
const DEFAULT_CLOSE_MS = 220;
const DEFAULT_ZOOM_MS = 200;
const DEFAULT_PAN_MS = 150;
const ZOOM_STEP = 0.5;
const KEY_PAN_STEP = 72;

function toTransformCss(t: LightboxTransform): string {
  return `translate3d(${t.x}px, ${t.y}px, 0) scale(${t.scale})`;
}

type LightboxTarget = HTMLElement & {
  src: string;
  currentSrc: string;
  alt: string;
  complete: boolean;
  naturalWidth: number;
  naturalHeight: number;
};

export function initLightbox(
  article: HTMLElement,
  strings: LightboxStrings
): () => void {
  let closeActive: ((immediate?: boolean) => void) | null = null;

  for (const image of article.querySelectorAll<LightboxTarget>(
    "img:not([data-parallax-poster]), img-auto-parallax"
  )) {
    if (image.closest("a")) continue;
    const alt = image.alt || image.getAttribute("alt") || "";
    image.setAttribute("role", "button");
    image.setAttribute("tabindex", "0");
    image.setAttribute("aria-haspopup", "dialog");
    image.setAttribute(
      "aria-label",
      alt
        ? strings.zoomImage.replace("{{alt}}", () => alt)
        : strings.zoomImageGeneral
    );
  }

  function open(trigger: LightboxTarget) {
    if (closeActive) return;

    const src =
      trigger.currentSrc || trigger.src || trigger.getAttribute("src") || "";
    const alt = trigger.alt || trigger.getAttribute("alt") || "";
    const sourceRect = trigger.getBoundingClientRect();
    const sourceRadius =
      parseFloat(getComputedStyle(trigger).borderRadius) || 0;
    const lastFocused = trigger;

    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("data-open", "false");
    dialog.setAttribute(
      "aria-label",
      alt
        ? strings.imagePreview.replace("{{alt}}", () => alt)
        : strings.imagePreviewGeneral
    );
    dialog.className = "lightbox-dialog";

    const backdrop = document.createElement("div");
    backdrop.className = "lightbox-backdrop";

    const image = document.createElement("img");
    image.src = src;
    image.alt = alt;
    image.draggable = false;
    image.className = "lightbox-image";
    const isTransparent = trigger.dataset.parallaxTransparent === "true";
    if (isTransparent) {
      image.dataset.transparent = "true";
    }

    function createIconButton(
      size: "small" | "extra-small",
      ariaLabel: string,
      paths: readonly string[],
      className?: string
    ): HTMLElement & { disabled: boolean } {
      const btn = document.createElement("m3e-icon-button") as HTMLElement & {
        disabled: boolean;
      };
      btn.setAttribute("variant", "standard");
      btn.setAttribute("size", size);
      if (className) btn.className = className;
      btn.setAttribute("aria-label", ariaLabel);
      btn.appendChild(createSvgIcon(paths));
      return btn;
    }

    const closeButton = createIconButton(
      "small",
      strings.closeImagePreview,
      ["M18 6 6 18M6 6l12 12"],
      "lightbox-controls lightbox-close"
    );

    const toolbar = document.createElement("div");
    toolbar.className = "lightbox-controls lightbox-toolbar";
    toolbar.setAttribute("data-md3-squeeze-group", "");

    const zoomOutBtn = createIconButton("extra-small", strings.zoomOut, [
      "M5 12h14",
    ]);

    const zoomResetBtn = document.createElement("m3e-button") as HTMLElement & {
      disabled: boolean;
    };
    zoomResetBtn.setAttribute("variant", "text");
    zoomResetBtn.setAttribute("size", "extra-small");
    zoomResetBtn.className = "lightbox-zoom-reset min-w-14";
    zoomResetBtn.setAttribute("aria-label", strings.resetZoom);

    const zoomInBtn = createIconButton("extra-small", strings.zoomIn, [
      "M12 5v14M5 12h14",
    ]);

    toolbar.append(zoomOutBtn, zoomResetBtn, zoomInBtn);
    dialog.append(backdrop, image, closeButton, toolbar);

    const fsm = createLightboxFsm();
    fsm.transition("OPEN_START");
    const zeroPx = asPixels(0);
    let targetRect: BoxRect = {
      left: zeroPx,
      top: zeroPx,
      width: zeroPx,
      height: zeroPx,
    };
    let targetRadius = 16;
    const maxTargetRadius =
      parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue(
          "--md-sys-shape-corner-large-increased"
        )
      ) || 20;
    let state: LightboxTransform = {
      scale: LIGHTBOX_MIN_SCALE,
      x: zeroPx,
      y: zeroPx,
    };
    let closeTimer = 0;
    let willChangeTimer = 0;
    let gestureRaf = 0;
    let pendingPointer: { clientX: number; clientY: number } | null = null;
    let pendingTouch: TouchEvent | null = null;

    let didDrag = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let dragOriginX = 0;
    let dragOriginY = 0;
    let lastMoveY = 0;
    let lastMoveTime = 0;
    let swipeVelocityY = 0;

    let pinchStartDist = 0;
    let pinchStartScale = 1;
    let lastTapTime = 0;
    let lastTapX = 0;
    let lastTapY = 0;

    const openDurationMs = readCssDurationMs(
      "--duration-lightbox",
      DEFAULT_OPEN_MS
    );
    const closeDurationMs = readCssDurationMs(
      "--duration-sheet-close",
      DEFAULT_CLOSE_MS
    );
    const zoomDurationMs = readCssDurationMs(
      "--duration-lightbox-zoom",
      DEFAULT_ZOOM_MS
    );
    const panDurationMs = readCssDurationMs(
      "--duration-effects-fast",
      DEFAULT_PAN_MS
    );
    const openEase = readCssMotionVar("--spring-spatial-fast");
    const closeFlyEase = readCssMotionVar("--ease-emphasized");
    const closeFallbackEase = readCssMotionVar("--spring-sheet-close");
    const zoomEase = readCssMotionVar("--spring-spatial-default");
    const effectsEase = readCssMotionVar("--spring-effects-fast");

    function computeAndApplyTargetSize() {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      targetRect = computeLightboxTargetRect(
        vw,
        vh,
        sourceRect.width,
        sourceRect.height,
        trigger.naturalWidth || image.naturalWidth,
        trigger.naturalHeight || image.naturalHeight
      );
      image.style.width = `${targetRect.width}px`;
      image.style.height = `${targetRect.height}px`;
      targetRadius =
        sourceRadius > 0 ? Math.min(maxTargetRadius, sourceRadius) : 0;
    }

    function syncControls() {
      const atMin = state.scale <= LIGHTBOX_MIN_SCALE + 0.01;
      const atMax = state.scale >= LIGHTBOX_MAX_SCALE - 0.01;
      zoomOutBtn.disabled = atMin;
      zoomResetBtn.disabled = atMin;
      zoomInBtn.disabled = atMax;
      zoomResetBtn.textContent = formatZoomPercent(state.scale);

      if (fsm.isPanning()) {
        image.setAttribute("data-zoom", "drag");
      } else if (!atMin) {
        image.setAttribute("data-zoom", "in");
      } else {
        image.removeAttribute("data-zoom");
      }
    }

    function clearWillChangeIfIdle() {
      if (
        !fsm.isClosing() &&
        !fsm.isPanning() &&
        !fsm.isSwiping() &&
        fsm.getPhase() !== "PINCHING"
      ) {
        image.style.willChange = "";
      }
    }

    function engageWillChange(idleClearMs?: number) {
      clearTimeout(willChangeTimer);
      image.style.willChange = "transform, opacity";
      if (idleClearMs !== undefined) {
        willChangeTimer = window.setTimeout(clearWillChangeIfIdle, idleClearMs);
      }
    }

    function releaseWillChange() {
      clearTimeout(willChangeTimer);
      willChangeTimer = 0;
      clearWillChangeIfIdle();
    }

    function setImageTransition(
      durationMs: number | null,
      easing: string = zoomEase
    ) {
      if (durationMs === null || prefersReducedMotion()) {
        image.style.transition = "none";
        return;
      }
      engageWillChange(durationMs + 60);
      image.style.transition = `transform ${durationMs}ms ${easing}, border-radius ${durationMs}ms ${easing}, opacity ${durationMs}ms ${effectsEase}, filter ${durationMs}ms ${effectsEase}, box-shadow ${durationMs}ms ${effectsEase}`;
    }

    function applySourceAppearance(style: CSSStyleDeclaration, scale: number) {
      image.style.filter =
        style.filter && style.filter !== "none"
          ? scaleCssPxLengths(style.filter, scale)
          : "none";
      image.style.boxShadow = isTransparent
        ? "none"
        : scaleCssPxLengths(style.boxShadow, scale);
    }

    function applyState(durationMs: number | null, easing = zoomEase) {
      setImageTransition(durationMs, easing);
      backdrop.style.transition = "";
      image.style.transform = toTransformCss(state);
      dialog.style.setProperty("--lightbox-backdrop-opacity", "1");
      image.style.borderRadius = `${targetRadius}px`;
      syncControls();
    }

    function setScaleAt(
      nextScale: number,
      clientX = window.innerWidth / 2,
      clientY = window.innerHeight / 2,
      durationMs: number | null = zoomDurationMs
    ) {
      state = zoomAroundPoint(
        state,
        nextScale,
        clientX,
        clientY,
        targetRect.width,
        targetRect.height,
        window.innerWidth,
        window.innerHeight
      );
      ensures(
        isFiniteNumber(state.scale) &&
          isFiniteNumber(state.x) &&
          isFiniteNumber(state.y),
        "Lightbox transform must remain finite"
      );
      applyState(durationMs);
    }

    function resetZoom(durationMs: number | null = zoomDurationMs) {
      state = { scale: LIGHTBOX_MIN_SCALE, x: zeroPx, y: zeroPx };
      applyState(durationMs);
    }

    function toggleZoomAt(clientX: number, clientY: number) {
      if (state.scale > LIGHTBOX_MIN_SCALE + 0.05) {
        resetZoom();
      } else {
        setScaleAt(LIGHTBOX_DOUBLE_TAP_SCALE, clientX, clientY);
      }
    }

    function trapFocus(e: KeyboardEvent) {
      const focusables = dialog.querySelectorAll<HTMLElement>(
        'm3e-button:not([disabled]), m3e-icon-button:not([disabled]), button:not(:disabled), [tabindex]:not([tabindex="-1"])'
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }

    function onKeyDown(e: KeyboardEvent) {
      if (fsm.isClosing()) return;
      switch (e.key) {
        case "Escape":
          e.preventDefault();
          close();
          break;
        case "Tab":
          trapFocus(e);
          break;
        case "+":
        case "=":
          e.preventDefault();
          setScaleAt(state.scale + ZOOM_STEP);
          break;
        case "-":
        case "_":
          e.preventDefault();
          setScaleAt(state.scale - ZOOM_STEP);
          break;
        case "0":
          e.preventDefault();
          resetZoom();
          break;
        case "ArrowLeft":
        case "ArrowRight":
        case "ArrowUp":
        case "ArrowDown": {
          if (state.scale <= LIGHTBOX_MIN_SCALE + 0.01) break;
          e.preventDefault();
          const dx =
            e.key === "ArrowLeft"
              ? KEY_PAN_STEP
              : e.key === "ArrowRight"
                ? -KEY_PAN_STEP
                : 0;
          const dy =
            e.key === "ArrowUp"
              ? KEY_PAN_STEP
              : e.key === "ArrowDown"
                ? -KEY_PAN_STEP
                : 0;
          const next = clampPan(
            state.scale,
            state.x + dx,
            state.y + dy,
            targetRect.width,
            targetRect.height,
            window.innerWidth,
            window.innerHeight
          );
          state = { scale: state.scale, x: next.x, y: next.y };
          applyState(panDurationMs);
          break;
        }
      }
    }

    function onResize() {
      if (fsm.isClosing()) return;
      computeAndApplyTargetSize();
      const clamped = clampPan(
        state.scale,
        state.x,
        state.y,
        targetRect.width,
        targetRect.height,
        window.innerWidth,
        window.innerHeight
      );
      state = { scale: state.scale, x: clamped.x, y: clamped.y };
      applyState(null);
    }

    function onWheel(e: WheelEvent) {
      e.preventDefault();
      if (fsm.isClosing()) return;
      engageWillChange(180);
      const sensitivity = e.ctrlKey ? 0.008 : 0.0018;
      const factor = Math.exp(-e.deltaY * sensitivity);
      const next = state.scale * factor;
      const snapped = next < 1.04 && e.deltaY > 0 ? 1 : next;
      setScaleAt(snapped, e.clientX, e.clientY, null);
    }

    function applySingleDrag(clientX: number, clientY: number) {
      const dx = clientX - dragStartX;
      const dy = clientY - dragStartY;
      if (Math.hypot(dx, dy) > 6) didDrag = true;

      if (fsm.isPanning()) {
        const clamped = clampPan(
          state.scale,
          dragOriginX + dx,
          dragOriginY + dy,
          targetRect.width,
          targetRect.height,
          window.innerWidth,
          window.innerHeight
        );
        state = { scale: state.scale, x: clamped.x, y: clamped.y };
        applyState(null);
      } else if (fsm.isSwiping() && didDrag) {
        applySwipeDrag(dx, dy, clientY);
      }
    }

    function flushGestureFrame() {
      gestureRaf = 0;
      if (fsm.isClosing()) return;
      if (pendingPointer) {
        const pt = pendingPointer;
        pendingPointer = null;
        applySingleDrag(pt.clientX, pt.clientY);
      }
      if (pendingTouch) {
        const te = pendingTouch;
        pendingTouch = null;
        const t = te.touches;
        if (t.length === 2 && pinchStartDist > 0) {
          const dist = Math.hypot(
            t[1].clientX - t[0].clientX,
            t[1].clientY - t[0].clientY
          );
          const midX = (t[0].clientX + t[1].clientX) / 2;
          const midY = (t[0].clientY + t[1].clientY) / 2;
          setScaleAt(
            pinchStartScale * (dist / pinchStartDist),
            midX,
            midY,
            null
          );
          return;
        }
        if (t.length !== 1) return;
        applySingleDrag(t[0].clientX, t[0].clientY);
      }
    }

    function scheduleGestureFrame() {
      if (!gestureRaf) {
        gestureRaf = requestAnimationFrame(flushGestureFrame);
      }
    }

    function cancelPendingGestureFrame() {
      if (gestureRaf) {
        cancelAnimationFrame(gestureRaf);
        gestureRaf = 0;
      }
      pendingPointer = null;
      pendingTouch = null;
    }

    function tryCapturePointer(pointerId: number) {
      try {
        image.setPointerCapture(pointerId);
      } catch {
        // Ignore capture failures for synthetic or already-released pointer events.
      }
    }

    function onPointerDown(e: PointerEvent) {
      if (fsm.isClosing() || e.pointerType === "touch") return;
      if (
        e.button !== 0 ||
        (e.target as Element).closest("button, m3e-button, m3e-icon-button")
      )
        return;

      didDrag = false;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      dragOriginX = state.x;
      dragOriginY = state.y;
      lastMoveY = e.clientY;
      lastMoveTime = performance.now();
      swipeVelocityY = 0;

      if (state.scale > LIGHTBOX_MIN_SCALE + 0.01) {
        fsm.transition("PAN_START");
        engageWillChange();
        tryCapturePointer(e.pointerId);
        syncControls();
        e.preventDefault();
      } else if (e.target === image) {
        fsm.transition("SWIPE_START");
        engageWillChange();
        tryCapturePointer(e.pointerId);
        e.preventDefault();
      }
    }

    function onPointerMove(e: PointerEvent) {
      if (fsm.isClosing() || (!fsm.isPanning() && !fsm.isSwiping())) return;
      pendingPointer = { clientX: e.clientX, clientY: e.clientY };
      scheduleGestureFrame();
    }

    function applySwipeDrag(dx: number, dy: number, clientY: number) {
      const now = performance.now();
      const dt = Math.max(8, now - lastMoveTime);
      swipeVelocityY = (clientY - lastMoveY) / dt;
      lastMoveY = clientY;
      lastMoveTime = now;

      const feedback = computeSwipeDismissState(dy);
      setImageTransition(null);
      backdrop.style.transition = "none";
      image.style.transform = `translate3d(${dx * 0.25}px, ${dy}px, 0) scale(${feedback.scale})`;
      dialog.style.setProperty(
        "--lightbox-backdrop-opacity",
        String(feedback.backdropOpacity)
      );
    }

    function endPointerGesture(e: PointerEvent, allowDismiss: boolean) {
      if (!fsm.isPanning() && !fsm.isSwiping()) return;
      if (gestureRaf && pendingPointer) flushGestureFrame();
      cancelPendingGestureFrame();
      if (image.hasPointerCapture(e.pointerId)) {
        image.releasePointerCapture(e.pointerId);
      }
      const wasSwiping = fsm.isSwiping();
      const dy = e.clientY - dragStartY;
      fsm.transition("GESTURE_END");
      syncControls();

      if (wasSwiping && didDrag) {
        if (allowDismiss && shouldDismissSwipe(dy, swipeVelocityY)) {
          close();
        } else {
          applyState(zoomDurationMs);
        }
      } else {
        releaseWillChange();
      }
    }

    function onPointerUp(e: PointerEvent) {
      endPointerGesture(e, e.type === "pointerup");
    }

    function onVisibilityChange() {
      if (!document.hidden || fsm.isClosing()) return;
      cancelPendingGestureFrame();
      if (
        !fsm.isPanning() &&
        !fsm.isSwiping() &&
        fsm.getPhase() !== "PINCHING"
      ) {
        return;
      }
      const wasSwiping = fsm.isSwiping();
      pinchStartDist = 0;
      fsm.transition("GESTURE_END");
      if (wasSwiping || state.scale < 1.04) {
        if (state.scale < 1.04) resetZoom(null);
        else applyState(null);
      } else {
        syncControls();
      }
      releaseWillChange();
    }

    function onDoubleClick(e: MouseEvent) {
      if (
        fsm.isClosing() ||
        (e.target as Element).closest("button, m3e-button, m3e-icon-button")
      )
        return;
      if (e.target !== image) return;
      toggleZoomAt(e.clientX, e.clientY);
    }

    function onDialogClick(e: MouseEvent) {
      if (fsm.isClosing() || didDrag) {
        didDrag = false;
        return;
      }
      if (
        (e.target === dialog || e.target === backdrop) &&
        state.scale <= LIGHTBOX_MIN_SCALE + 0.01
      ) {
        close();
      }
    }

    function onTouchStart(e: TouchEvent) {
      if (
        fsm.isClosing() ||
        (e.target as Element).closest("button, m3e-button, m3e-icon-button")
      )
        return;
      const t = e.touches;
      if (t.length === 2) {
        fsm.transition("PINCH_START");
        engageWillChange();
        pinchStartDist = Math.hypot(
          t[1].clientX - t[0].clientX,
          t[1].clientY - t[0].clientY
        );
        pinchStartScale = state.scale;
        didDrag = true;
      } else if (t.length === 1) {
        const now = performance.now();
        const touch = t[0];
        const nearPrev =
          Math.hypot(touch.clientX - lastTapX, touch.clientY - lastTapY) < 28;
        if (now - lastTapTime < 280 && nearPrev && e.target === image) {
          e.preventDefault();
          toggleZoomAt(touch.clientX, touch.clientY);
          lastTapTime = 0;
          return;
        }
        lastTapTime = now;
        lastTapX = touch.clientX;
        lastTapY = touch.clientY;
        didDrag = false;
        dragStartX = touch.clientX;
        dragStartY = touch.clientY;
        dragOriginX = state.x;
        dragOriginY = state.y;
        lastMoveY = touch.clientY;
        lastMoveTime = now;
        swipeVelocityY = 0;

        if (state.scale > LIGHTBOX_MIN_SCALE + 0.01) {
          fsm.transition("PAN_START");
          engageWillChange();
          syncControls();
        } else if (e.target === image) {
          fsm.transition("SWIPE_START");
          engageWillChange();
        }
      }
    }

    function onTouchMove(e: TouchEvent) {
      if (fsm.isClosing()) return;
      const t = e.touches;
      if (
        (t.length === 2 && pinchStartDist > 0) ||
        (t.length === 1 && (fsm.isPanning() || fsm.isSwiping()))
      ) {
        e.preventDefault();
        pendingTouch = e;
        scheduleGestureFrame();
      }
    }

    function onTouchEnd(e: TouchEvent) {
      if (e.touches.length >= 2) {
        pinchStartDist = Math.hypot(
          e.touches[1].clientX - e.touches[0].clientX,
          e.touches[1].clientY - e.touches[0].clientY
        );
        pinchStartScale = state.scale;
        return;
      }
      if (e.touches.length === 1) {
        if (gestureRaf && pendingTouch) flushGestureFrame();
        cancelPendingGestureFrame();
        pinchStartDist = 0;
        if (fsm.getPhase() === "PINCHING") {
          fsm.transition("GESTURE_END");
          const remaining = e.touches[0];
          dragStartX = remaining.clientX;
          dragStartY = remaining.clientY;
          dragOriginX = state.x;
          dragOriginY = state.y;
          lastMoveY = remaining.clientY;
          lastMoveTime = performance.now();
          swipeVelocityY = 0;
          if (state.scale > LIGHTBOX_MIN_SCALE + 0.01) {
            fsm.transition("PAN_START");
          }
          syncControls();
        }
        return;
      }

      if (gestureRaf && pendingTouch) flushGestureFrame();
      cancelPendingGestureFrame();
      const wasSwiping = fsm.isSwiping();
      const dy = lastMoveY - dragStartY;
      fsm.transition("GESTURE_END");
      pinchStartDist = 0;

      if (wasSwiping && didDrag) {
        if (shouldDismissSwipe(dy, swipeVelocityY)) {
          close();
        } else {
          applyState(zoomDurationMs);
        }
      } else if (state.scale < 1.04) {
        resetZoom(zoomDurationMs);
      } else {
        syncControls();
        releaseWillChange();
      }
    }

    let onCloseTransitionEnd: ((e: TransitionEvent) => void) | null = null;

    function finishClose(restoreFocus: boolean) {
      clearTimeout(closeTimer);
      clearTimeout(willChangeTimer);
      if (onCloseTransitionEnd) {
        image.removeEventListener("transitionend", onCloseTransitionEnd);
        onCloseTransitionEnd = null;
      }
      cancelPendingGestureFrame();
      image.style.willChange = "";
      trigger.style.visibility = "";
      dialog.remove();
      document.documentElement.style.overflow = "";
      window.dispatchEvent(new CustomEvent("app:modal-state"));
      if (restoreFocus && lastFocused.isConnected) {
        lastFocused.focus({ preventScroll: true });
      }
    }

    function detachListeners() {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("resize", onResize);
      dialog.removeEventListener("wheel", onWheel);
      dialog.removeEventListener("click", onDialogClick);
      dialog.removeEventListener("dblclick", onDoubleClick);
      dialog.removeEventListener("pointerdown", onPointerDown);
      dialog.removeEventListener("pointermove", onPointerMove);
      dialog.removeEventListener("pointerup", onPointerUp);
      dialog.removeEventListener("pointercancel", onPointerUp);
      dialog.removeEventListener("lostpointercapture", onPointerUp);
      dialog.removeEventListener("touchstart", onTouchStart);
      dialog.removeEventListener("touchmove", onTouchMove);
      dialog.removeEventListener("touchend", onTouchEnd);
      dialog.removeEventListener("touchcancel", onTouchEnd);
    }

    function close(immediate = false) {
      const tx = fsm.transition(immediate ? "FORCE_CLOSE" : "CLOSE_START");
      if (!tx.accepted) return;
      const closeGen = tx.generation;
      closeActive = null;
      detachListeners();
      dialog.style.pointerEvents = "none";

      if (immediate || prefersReducedMotion()) {
        fsm.transition("FORCE_CLOSE");
        finishClose(!immediate);
        return;
      }

      // Snapshot live computed visual state BEFORE disabling transitions (CSSStyleDeclaration is live).
      const liveStyle = getComputedStyle(image);
      const liveTransform = liveStyle.transform;
      const liveRadius = liveStyle.borderRadius;
      const liveFilter = liveStyle.filter;
      const liveBoxShadow = liveStyle.boxShadow;
      setImageTransition(null);
      if (liveTransform && liveTransform !== "none") {
        image.style.transform = liveTransform;
      }
      image.style.borderRadius = liveRadius;
      image.style.filter = liveFilter;
      image.style.boxShadow = liveBoxShadow;
      void image.offsetWidth;

      const liveSourceRect = trigger.getBoundingClientRect();
      const canFlyBack = isRectInViewport(
        liveSourceRect,
        window.innerWidth,
        window.innerHeight
      );

      backdrop.style.transition = "";
      dialog.setAttribute("data-open", "false");
      dialog.style.setProperty("--lightbox-backdrop-opacity", "0");

      if (canFlyBack) {
        setImageTransition(closeDurationMs, closeFlyEase);
        const flip = computeFlipTransform(liveSourceRect, targetRect);
        const triggerStyle = getComputedStyle(trigger);
        image.style.transform = toTransformCss(flip);
        image.style.borderRadius = `${sourceRadius / flip.scale}px`;
        applySourceAppearance(triggerStyle, flip.scale);
      } else {
        setImageTransition(closeDurationMs, closeFallbackEase);
        image.style.transform = `${toTransformCss(state)} scale(0.86)`;
        image.style.opacity = "0";
      }

      const cleanup = () => {
        if (!fsm.isCurrent(closeGen)) return;
        fsm.transition("CLOSE_COMMIT", closeGen);
        finishClose(true);
      };
      onCloseTransitionEnd = e => {
        if (
          e.target === image &&
          (e.propertyName === "transform" || e.propertyName === "opacity")
        ) {
          cleanup();
        }
      };
      image.addEventListener("transitionend", onCloseTransitionEnd);
      closeTimer = window.setTimeout(cleanup, closeDurationMs + 80);
    }

    closeActive = close;

    closeButton.addEventListener("click", () => close());
    zoomOutBtn.addEventListener("click", () =>
      setScaleAt(state.scale - ZOOM_STEP)
    );
    zoomResetBtn.addEventListener("click", () => resetZoom());
    zoomInBtn.addEventListener("click", () =>
      setScaleAt(state.scale + ZOOM_STEP)
    );

    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("resize", onResize, { passive: true });
    dialog.addEventListener("wheel", onWheel, { passive: false });
    dialog.addEventListener("click", onDialogClick);
    dialog.addEventListener("dblclick", onDoubleClick);
    dialog.addEventListener("pointerdown", onPointerDown);
    dialog.addEventListener("pointermove", onPointerMove);
    dialog.addEventListener("pointerup", onPointerUp);
    dialog.addEventListener("pointercancel", onPointerUp);
    dialog.addEventListener("lostpointercapture", onPointerUp);
    dialog.addEventListener("touchstart", onTouchStart, { passive: false });
    dialog.addEventListener("touchmove", onTouchMove, { passive: false });
    dialog.addEventListener("touchend", onTouchEnd);
    dialog.addEventListener("touchcancel", onTouchEnd);

    computeAndApplyTargetSize();
    syncControls();
    document.body.appendChild(dialog);
    document.documentElement.style.overflow = "hidden";

    if (prefersReducedMotion()) {
      trigger.style.visibility = "hidden";
      image.style.transform = toTransformCss(state);
      image.style.borderRadius = `${targetRadius}px`;
      dialog.setAttribute("data-open", "true");
    } else {
      const flip = computeFlipTransform(sourceRect, targetRect);
      const triggerStyle = getComputedStyle(trigger);
      engageWillChange(openDurationMs + 80);
      setImageTransition(null);
      image.style.transform = toTransformCss(flip);
      image.style.borderRadius = `${sourceRadius / flip.scale}px`;
      applySourceAppearance(triggerStyle, flip.scale);
      trigger.style.visibility = "hidden";
      void image.offsetWidth;

      setImageTransition(openDurationMs, openEase);
      image.style.transform = toTransformCss(state);
      image.style.borderRadius = `${targetRadius}px`;
      image.style.filter = "";
      image.style.boxShadow = "";
      dialog.setAttribute("data-open", "true");
    }

    window.dispatchEvent(new CustomEvent("app:modal-state"));
    fsm.transition("OPEN_COMMIT");
    closeButton.focus();
  }

  function triggerFromEvent(e: Event): LightboxTarget | null {
    const target = e.target;
    if (!(target instanceof Element)) return null;
    const image = target.closest<LightboxTarget>(
      "img:not([data-parallax-poster]), img-auto-parallax"
    );
    if (!image || !article.contains(image) || image.closest("a")) return null;
    const poster = image.querySelector<HTMLImageElement>(
      "img[data-parallax-poster]"
    );
    const isComplete =
      typeof image.complete === "boolean"
        ? image.complete
        : Boolean(poster?.complete);
    const natWidth =
      typeof image.naturalWidth === "number"
        ? image.naturalWidth
        : (poster?.naturalWidth ?? 0);
    if (image.dataset.skeletonPreview || !isComplete || !natWidth) {
      return null;
    }
    return image;
  }

  function openFromEvent(e: Event) {
    const image = triggerFromEvent(e);
    if (!image) return;
    e.preventDefault();
    open(image);
  }

  const onClick = (e: MouseEvent) => openFromEvent(e);
  const onKeydownArticle = (e: KeyboardEvent) => {
    if (e.key !== "Enter" && e.key !== " " && e.key !== "Spacebar") return;
    openFromEvent(e);
  };

  article.addEventListener("click", onClick);
  article.addEventListener("keydown", onKeydownArticle);

  return () => {
    closeActive?.(true);
    article.removeEventListener("click", onClick);
    article.removeEventListener("keydown", onKeydownArticle);
  };
}
