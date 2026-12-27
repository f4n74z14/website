import { nordPalette } from "@/constants/nord";
import { prefersReducedMotion } from "@/utils/client";
import {
  buildNordRibbonPaths,
  computeWaveStrokeColor,
  createNordSimulation,
  stepNordSimulation,
  triggerNordWavePulse,
  type SwatchTargetInput,
} from "@/utils/nordWave";

let cleanupActive: (() => void) | null = null;

function isDarkTheme(): boolean {
  return document.documentElement.dataset.theme === "dark";
}

function initThanksSwatches(): void {
  cleanupActive?.();
  cleanupActive = null;

  const palette = document.getElementById("nord-palette");
  const grid = document.getElementById("nord-swatch-grid");
  const stage = document.getElementById("nord-wave-stage");
  const waveSvg = document.getElementById("nord-wave-svg");
  const swatches = Array.from(
    document.querySelectorAll<HTMLButtonElement>(".nord-swatch[data-nord-hex]")
  );

  if (!palette || !grid || !stage || !waveSvg || swatches.length === 0) {
    return;
  }

  const backTopStop = document.getElementById("nord-wave-back-top");
  const frontTopStop = document.getElementById("nord-wave-front-top");
  const backGradStops = waveSvg.querySelectorAll("#nord-wave-grad-back stop");
  const frontGradStops = waveSvg.querySelectorAll("#nord-wave-grad-front stop");
  const originGrad = document.getElementById("nord-wave-origin-grad");
  const originGradStops = waveSvg.querySelectorAll(
    "#nord-wave-origin-grad stop"
  );
  const originBloom = document.getElementById("nord-wave-origin-bloom");
  const backFillPath = document.getElementById("nord-wave-back-fill");
  const backStrokePath = document.getElementById("nord-wave-back-stroke");
  const frontFillPath = document.getElementById("nord-wave-front-fill");
  const frontStrokePath = document.getElementById("nord-wave-front-stroke");

  const sheenEls = swatches.map(el =>
    el.querySelector<HTMLElement>(".nord-swatch-sheen")
  );
  const interactionStates = swatches.map(() => ({
    hovered: false,
    pressed: false,
  }));

  const simulation = createNordSimulation(
    swatches.length,
    nordPalette[8],
    nordPalette[10]
  );
  let activeColorSelected = false;
  let stageWidth = stage.clientWidth || 480;
  let stageHeight = stage.clientHeight || 56;
  let normalizedCoords = swatches.map((_, idx) => ({
    normX: idx / Math.max(1, swatches.length - 1),
    normY: 0.5,
    ribbonX: idx / Math.max(1, swatches.length - 1),
  }));

  const measureGeometry = () => {
    stageWidth = stage.clientWidth || 480;
    stageHeight = stage.clientHeight || 56;
    waveSvg.setAttribute("viewBox", `0 0 ${stageWidth} ${stageHeight}`);

    const gridRect = grid.getBoundingClientRect();
    const stageRect = stage.getBoundingClientRect();
    if (gridRect.width <= 0 || swatches.length === 0) return;

    const first = swatches[0].getBoundingClientRect();
    const usableW = Math.max(1, gridRect.width - first.width);
    const usableH = Math.max(1, gridRect.height - first.height);
    const stageUsableW = Math.max(1, stageRect.width || stageWidth);

    normalizedCoords = swatches.map((sw, idx) => {
      const r = sw.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      return {
        normX:
          gridRect.width > first.width
            ? (r.left - gridRect.left) / usableW
            : idx / Math.max(1, swatches.length - 1),
        normY:
          gridRect.height > first.height + 4
            ? (r.top - gridRect.top) / usableH
            : 0.5,
        ribbonX:
          stageUsableW > 0
            ? Math.max(0, Math.min(1, (cx - stageRect.left) / stageUsableW))
            : idx / Math.max(1, swatches.length - 1),
      };
    });
  };

  let lastPrimaryColor = "";
  let lastSecondaryColor = "";
  let lastThemeDark = isDarkTheme();
  let lastOriginCx = "";
  let lastBloomOpacity = "";

  const applyColors = (primary: string, secondary: string, force = false) => {
    const dark = isDarkTheme();
    if (
      !force &&
      primary === lastPrimaryColor &&
      secondary === lastSecondaryColor &&
      dark === lastThemeDark
    ) {
      return;
    }
    lastPrimaryColor = primary;
    lastSecondaryColor = secondary;
    lastThemeDark = dark;

    const primaryStroke = computeWaveStrokeColor(primary, dark);
    const secondaryStroke = computeWaveStrokeColor(secondary, dark);

    backTopStop?.setAttribute("stop-color", secondaryStroke);
    if (backGradStops[1])
      backGradStops[1].setAttribute("stop-color", secondaryStroke);
    frontTopStop?.setAttribute("stop-color", primary);
    if (frontGradStops[1])
      frontGradStops[1].setAttribute("stop-color", primary);
    for (const stop of originGradStops)
      stop.setAttribute("stop-color", primary);

    backStrokePath?.setAttribute("stroke", secondaryStroke);
    frontStrokePath?.setAttribute("stroke", primaryStroke);
    stage.dataset.waveColor = primary;
  };

  const renderRibbon = (primary: string, secondary: string, stepPx = 6) => {
    applyColors(primary, secondary);
    const latestPulse = simulation.pulses[simulation.pulses.length - 1];
    if (latestPulse && originGrad) {
      const nextCx = `${(latestPulse.ribbonX * 100).toFixed(1)}%`;
      if (nextCx !== lastOriginCx) {
        lastOriginCx = nextCx;
        originGrad.setAttribute("cx", nextCx);
      }
    }
    const paths = buildNordRibbonPaths({
      width: stageWidth,
      height: stageHeight,
      time: simulation.time,
      pulses: simulation.pulses,
      active: activeColorSelected,
      step: stepPx,
    });
    if (originBloom) {
      const nextOpacity = (paths.energy * 0.95).toFixed(3);
      if (nextOpacity !== lastBloomOpacity) {
        lastBloomOpacity = nextOpacity;
        originBloom.setAttribute("opacity", nextOpacity);
      }
    }
    backFillPath?.setAttribute("d", paths.backFillPath);
    backStrokePath?.setAttribute("d", paths.backStrokePath);
    frontFillPath?.setAttribute("d", paths.frontFillPath);
    frontStrokePath?.setAttribute("d", paths.frontStrokePath);
  };

  const resetTransformsForReducedMotion = () => {
    for (let i = 0; i < swatches.length; i++) {
      swatches[i].style.transform = "";
      const sheen = sheenEls[i];
      if (sheen) sheen.style.opacity = "0";
    }
  };

  const IDLE_DRAW_INTERVAL_MS = 50;
  let rafId = 0;
  let idleTimerId = 0;
  let lastTs = 0;
  let lastIdleDrawTs = 0;
  let isVisible = true;
  let hasActiveInteraction = false;

  const isModalPaused = () =>
    Boolean(
      document.querySelector(
        '.lightbox-dialog[data-open="true"], .limit-overlay'
      )
    );

  const stopLoop = () => {
    if (idleTimerId) {
      globalThis.clearTimeout(idleTimerId);
      idleTimerId = 0;
    }
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    lastTs = 0;
    lastIdleDrawTs = 0;
  };

  const scheduleIdleFrame = (delayMs: number) => {
    if (idleTimerId || rafId) return;
    idleTimerId = window.setTimeout(() => {
      idleTimerId = 0;
      if (
        document.hidden ||
        !isVisible ||
        prefersReducedMotion() ||
        isModalPaused()
      ) {
        return;
      }
      rafId = requestAnimationFrame(stepFrame);
    }, delayMs);
  };

  const stepFrame = (ts: number) => {
    rafId = 0;
    if (
      document.hidden ||
      !isVisible ||
      prefersReducedMotion() ||
      isModalPaused()
    ) {
      lastTs = 0;
      return;
    }

    const activeInteraction =
      hasActiveInteraction ||
      simulation.pulses.length > 0 ||
      simulation.colorBlend < 1;

    if (
      !activeInteraction &&
      lastIdleDrawTs > 0 &&
      ts - lastIdleDrawTs < IDLE_DRAW_INTERVAL_MS
    ) {
      const remainingMs = Math.max(
        1,
        Math.ceil(IDLE_DRAW_INTERVAL_MS - (ts - lastIdleDrawTs))
      );
      scheduleIdleFrame(remainingMs);
      return;
    }

    const dt = lastTs ? Math.min(0.08, (ts - lastTs) / 1000) : 0.016;
    lastTs = ts;
    if (!activeInteraction) lastIdleDrawTs = ts;

    const targets: SwatchTargetInput[] = swatches.map((_, i) => ({
      normX: normalizedCoords[i].normX,
      normY: normalizedCoords[i].normY,
      hovered: interactionStates[i].hovered,
      pressed: interactionStates[i].pressed,
    }));

    const res = stepNordSimulation(simulation, targets, dt);
    hasActiveInteraction = !res.settled;

    for (let i = 0; i < swatches.length; i++) {
      const sw = simulation.swatches[i];
      const el = swatches[i];
      const atRest = Math.abs(sw.y) < 0.04 && Math.abs(sw.scale - 1) < 0.001;
      el.style.transform = atRest
        ? ""
        : `translate3d(0, ${sw.y.toFixed(2)}px, 0) scale(${sw.scale.toFixed(4)})`;

      const sheen = sheenEls[i];
      if (sheen) {
        if (sw.crestGlow > 0.015) {
          sheen.style.backgroundColor = sw.crestColor;
          sheen.style.opacity = (sw.crestGlow * 0.48).toFixed(3);
        } else if (sheen.style.opacity !== "0") {
          sheen.style.opacity = "0";
        }
      }
    }

    const isIdle = res.settled && simulation.pulses.length === 0;
    renderRibbon(res.displayPrimary, res.displaySecondary, isIdle ? 10 : 6);

    if (isIdle && !hasActiveInteraction) {
      scheduleIdleFrame(IDLE_DRAW_INTERVAL_MS);
    } else {
      rafId = requestAnimationFrame(stepFrame);
    }
  };

  const ensureLoopRunning = () => {
    if (prefersReducedMotion()) {
      resetTransformsForReducedMotion();
      renderRibbon(
        simulation.targetPrimaryColor,
        simulation.targetSecondaryColor
      );
      return;
    }
    if (idleTimerId) {
      globalThis.clearTimeout(idleTimerId);
      idleTimerId = 0;
    }
    if (!rafId && isVisible && !document.hidden && !isModalPaused()) {
      lastTs = 0;
      lastIdleDrawTs = 0;
      rafId = requestAnimationFrame(stepFrame);
    }
  };

  const resizeObserver =
    typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(() => {
          measureGeometry();
          if (prefersReducedMotion()) {
            renderRibbon(
              simulation.targetPrimaryColor,
              simulation.targetSecondaryColor
            );
          }
        })
      : null;
  resizeObserver?.observe(grid);
  resizeObserver?.observe(stage);

  const intersectionObserver =
    typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver(entries => {
          isVisible = entries.some(entry => entry.isIntersecting);
          if (isVisible) {
            ensureLoopRunning();
          } else {
            stopLoop();
          }
        })
      : null;
  intersectionObserver?.observe(palette);

  const themeObserver = new MutationObserver(() => {
    applyColors(
      simulation.targetPrimaryColor,
      simulation.targetSecondaryColor,
      true
    );
  });
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });

  const onVisibilityChange = () => {
    if (document.hidden || isModalPaused()) {
      stopLoop();
    } else {
      ensureLoopRunning();
    }
  };
  document.addEventListener("visibilitychange", onVisibilityChange);
  window.addEventListener("app:modal-state", onVisibilityChange);

  const cleanups: Array<() => void> = [];

  for (let i = 0; i < swatches.length; i++) {
    const swatch = swatches[i];
    const interaction = interactionStates[i];

    const onPointerEnter = () => {
      interaction.hovered = true;
      hasActiveInteraction = true;
      ensureLoopRunning();
    };
    const onPointerLeave = () => {
      interaction.hovered = false;
      interaction.pressed = false;
      hasActiveInteraction = true;
    };
    const onPointerDown = () => {
      interaction.pressed = true;
      hasActiveInteraction = true;
      ensureLoopRunning();
    };
    const onPointerUp = () => {
      interaction.pressed = false;
      hasActiveInteraction = true;
    };
    const onClick = () => {
      const hex = swatch.dataset.nordHex;
      if (!hex) return;

      measureGeometry();
      const coord = normalizedCoords[i];

      for (const other of swatches) {
        delete other.dataset.active;
      }
      swatch.dataset.active = "true";

      activeColorSelected = true;
      hasActiveInteraction = true;

      triggerNordWavePulse(
        simulation,
        i,
        {
          gridX: coord.normX,
          gridY: coord.normY,
          ribbonX: coord.ribbonX,
        },
        hex
      );
      ensureLoopRunning();
    };

    swatch.addEventListener("pointerenter", onPointerEnter);
    swatch.addEventListener("pointerleave", onPointerLeave);
    swatch.addEventListener("pointerdown", onPointerDown);
    swatch.addEventListener("pointerup", onPointerUp);
    swatch.addEventListener("pointercancel", onPointerUp);
    swatch.addEventListener("click", onClick);

    cleanups.push(() => {
      swatch.removeEventListener("pointerenter", onPointerEnter);
      swatch.removeEventListener("pointerleave", onPointerLeave);
      swatch.removeEventListener("pointerdown", onPointerDown);
      swatch.removeEventListener("pointerup", onPointerUp);
      swatch.removeEventListener("pointercancel", onPointerUp);
      swatch.removeEventListener("click", onClick);
    });
  }

  measureGeometry();
  renderRibbon(simulation.primaryColor, simulation.secondaryColor, 10);
  ensureLoopRunning();

  cleanupActive = () => {
    stopLoop();
    resizeObserver?.disconnect();
    intersectionObserver?.disconnect();
    themeObserver.disconnect();
    document.removeEventListener("visibilitychange", onVisibilityChange);
    window.removeEventListener("app:modal-state", onVisibilityChange);
    for (const fn of cleanups) fn();
    resetTransformsForReducedMotion();
  };
}

document.addEventListener("astro:page-load", initThanksSwatches);
document.addEventListener("astro:before-swap", () => {
  cleanupActive?.();
  cleanupActive = null;
});
