import { prefersReducedMotion } from "@/utils/client";
import { resolveSeason, type SeasonId } from "@/utils/season";

type Particle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rotation: number;
  spin: number;
  swayPhase: number;
  swaySpeed: number;
  swayAmp: number;
  alpha: number;
  colorIndex: number;
  variant: number;
};

type PaletteConfig = {
  light: string[];
  dark: string[];
  countDesktop: number;
  countMobile: number;
};

const SEASON_CONFIG: Record<SeasonId, PaletteConfig> = {
  "new-year": {
    light: ["#81a1c1", "#5e81ac", "#9bb4cc"],
    dark: ["#eceff4", "#d8dee9", "#88c0d0"],
    countDesktop: 34,
    countMobile: 20,
  },
  valentine: {
    light: ["#b05a65", "#9f6c96", "#c47d86"],
    dark: ["#bf616a", "#b48ead", "#d08a96"],
    countDesktop: 22,
    countMobile: 14,
  },
  spring: {
    light: ["#b88b3a", "#9f6c96", "#c6929e"],
    dark: ["#ebcb8b", "#b48ead", "#d8a6b8"],
    countDesktop: 24,
    countMobile: 14,
  },
  easter: {
    light: ["#5e81ac", "#6b8f5c", "#b88b3a", "#9f6c96", "#b86b4b"],
    dark: ["#88c0d0", "#a3be8c", "#ebcb8b", "#b48ead", "#d08770"],
    countDesktop: 22,
    countMobile: 13,
  },
  halloween: {
    light: ["#b8633e", "#9f6c96", "#5e506b"],
    dark: ["#d08770", "#ebcb8b", "#b48ead"],
    countDesktop: 24,
    countMobile: 14,
  },
  spark: {
    light: ["#5e81ac", "#4c918e", "#b88b3a", "#6b8f5c", "#9f6c96", "#b86b4b"],
    dark: ["#88c0d0", "#8fbcbb", "#ebcb8b", "#a3be8c", "#b48ead", "#d08770"],
    countDesktop: 32,
    countMobile: 18,
  },
};

const CANVAS_CLASS = "season-canvas";
const RIBBON_CLASS = "season-aurora";
const PARTICLE_ALPHA_SCALE = 0.78;

let activeSeason: SeasonId | null = null;
let canvas: HTMLCanvasElement | null = null;
let ribbon: HTMLDivElement | null = null;
let ctx: CanvasRenderingContext2D | null = null;
let particles: Particle[] = [];
let width = 0;
let height = 0;
let rafId = 0;
let lastTs = 0;
let isDark = false;
let themeObserver: MutationObserver | null = null;

function syncRibbon(season: SeasonId | null): void {
  if (season === "new-year") {
    if (ribbon?.isConnected) return;
    ribbon = document.createElement("div");
    ribbon.className = RIBBON_CLASS;
    ribbon.setAttribute("aria-hidden", "true");
    for (let i = 0; i < 3; i++) {
      const band = document.createElement("span");
      band.className = `${RIBBON_CLASS}-band`;
      ribbon.appendChild(band);
    }
    document.body.appendChild(ribbon);
  } else {
    ribbon?.remove();
    ribbon = null;
  }
}

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function readIsDark(): boolean {
  return document.documentElement.getAttribute("data-theme") === "dark";
}

function createParticle(season: SeasonId, initial: boolean): Particle {
  const palette = SEASON_CONFIG[season];
  const rising = season === "valentine" || season === "halloween";
  const baseY = initial
    ? rand(0, height)
    : rising
      ? height + rand(12, 48)
      : -rand(12, 48);

  if (season === "new-year") {
    return {
      x: rand(0, width),
      y: baseY,
      vx: rand(-6, 6),
      vy: rand(16, 40),
      size: rand(2, 6.2),
      rotation: rand(0, Math.PI * 2),
      spin: rand(-0.6, 0.6),
      swayPhase: rand(0, Math.PI * 2),
      swaySpeed: rand(0.7, 1.5),
      swayAmp: rand(8, 22),
      alpha: rand(0.28, 0.72),
      colorIndex: Math.floor(rand(0, palette.light.length)),
      variant: Math.random() < 0.28 ? 1 : 0,
    };
  }

  if (season === "valentine") {
    return {
      x: rand(0, width),
      y: baseY,
      vx: rand(-4, 4),
      vy: -rand(12, 26),
      size: rand(4, 9),
      rotation: rand(-0.35, 0.35),
      spin: rand(-0.25, 0.25),
      swayPhase: rand(0, Math.PI * 2),
      swaySpeed: rand(0.8, 1.4),
      swayAmp: rand(8, 20),
      alpha: rand(0.18, 0.42),
      colorIndex: Math.floor(rand(0, palette.light.length)),
      variant: Math.random() < 0.55 ? 1 : 0,
    };
  }

  if (season === "spring") {
    return {
      x: rand(0, width),
      y: baseY,
      vx: rand(6, 18),
      vy: rand(16, 32),
      size: rand(4.5, 8.5),
      rotation: rand(0, Math.PI * 2),
      spin: rand(-0.9, 0.9),
      swayPhase: rand(0, Math.PI * 2),
      swaySpeed: rand(1, 1.8),
      swayAmp: rand(12, 26),
      alpha: rand(0.24, 0.52),
      colorIndex: Math.floor(rand(0, palette.light.length)),
      variant: 0,
    };
  }

  if (season === "easter") {
    const isEgg = Math.random() < 0.38;
    return {
      x: rand(0, width),
      y: baseY,
      vx: rand(-5, 9),
      vy: isEgg ? rand(11, 20) : rand(16, 30),
      size: isEgg ? rand(6, 9.5) : rand(4, 7.5),
      rotation: isEgg ? rand(-0.25, 0.25) : rand(0, Math.PI * 2),
      spin: isEgg ? rand(-0.3, 0.3) : rand(-0.9, 0.9),
      swayPhase: rand(0, Math.PI * 2),
      swaySpeed: rand(0.7, 1.3),
      swayAmp: rand(10, 22),
      alpha: isEgg ? rand(0.28, 0.5) : rand(0.22, 0.46),
      colorIndex: Math.floor(rand(0, palette.light.length)),
      variant: isEgg ? 1 : 0,
    };
  }

  if (season === "halloween") {
    const isBat = Math.random() < 0.2;
    return {
      x: rand(0, width),
      y: isBat ? rand(24, Math.min(220, height * 0.34)) : baseY,
      vx: isBat ? rand(14, 28) * (Math.random() < 0.5 ? 1 : -1) : rand(-6, 6),
      vy: isBat ? rand(-4, 4) : -rand(14, 32),
      size: isBat ? rand(9, 13) : rand(2, 4.5),
      rotation: 0,
      spin: 0,
      swayPhase: rand(0, Math.PI * 2),
      swaySpeed: isBat ? rand(3.2, 4.5) : rand(0.9, 1.8),
      swayAmp: isBat ? rand(6, 12) : rand(8, 18),
      alpha: isBat ? rand(0.18, 0.32) : rand(0.24, 0.58),
      colorIndex: isBat ? 2 : Math.floor(rand(0, 2)),
      variant: isBat ? 1 : 0,
    };
  }

  const isStar = Math.random() < 0.34;
  return {
    x: rand(0, width),
    y: baseY,
    vx: rand(-10, 10),
    vy: isStar ? rand(10, 22) : rand(22, 46),
    size: isStar ? rand(4, 7.5) : rand(4.5, 8.5),
    rotation: rand(0, Math.PI * 2),
    spin: rand(-2.2, 2.2),
    swayPhase: rand(0, Math.PI * 2),
    swaySpeed: rand(1.1, 2.2),
    swayAmp: rand(10, 24),
    alpha: isStar ? rand(0.32, 0.72) : rand(0.3, 0.62),
    colorIndex: Math.floor(rand(0, palette.light.length)),
    variant: isStar ? 1 : 0,
  };
}

function drawSnowflake(c: CanvasRenderingContext2D, r: number): void {
  c.beginPath();
  for (let i = 0; i < 3; i++) {
    const angle = (i * Math.PI) / 3;
    const dx = Math.cos(angle) * r;
    const dy = Math.sin(angle) * r;
    c.moveTo(-dx, -dy);
    c.lineTo(dx, dy);
  }
  c.lineWidth = Math.max(1, r * 0.2);
  c.lineCap = "round";
  c.stroke();
}

function drawHeart(c: CanvasRenderingContext2D, r: number): void {
  c.beginPath();
  c.moveTo(0, r * 0.42);
  c.bezierCurveTo(-r * 1.15, -r * 0.2, -r * 0.6, -r * 1.05, 0, -r * 0.35);
  c.bezierCurveTo(r * 0.6, -r * 1.05, r * 1.15, -r * 0.2, 0, r * 0.42);
  c.fill();
}

function drawPetal(c: CanvasRenderingContext2D, r: number): void {
  c.beginPath();
  c.ellipse(0, 0, r * 0.55, r, 0, 0, Math.PI * 2);
  c.fill();
}

function drawEgg(
  c: CanvasRenderingContext2D,
  r: number,
  bandColor: string
): void {
  c.beginPath();
  c.moveTo(0, -r);
  c.bezierCurveTo(r * 0.62, -r, r * 0.78, r * 0.05, r * 0.72, r * 0.46);
  c.bezierCurveTo(r * 0.65, r * 0.9, r * 0.32, r, 0, r);
  c.bezierCurveTo(-r * 0.32, r, -r * 0.65, r * 0.9, -r * 0.72, r * 0.46);
  c.bezierCurveTo(-r * 0.78, r * 0.05, -r * 0.62, -r, 0, -r);
  c.fill();

  c.save();
  c.clip();
  c.fillStyle = bandColor;
  c.fillRect(-r, -r * 0.08, r * 2, r * 0.22);
  c.restore();
}

function drawBat(c: CanvasRenderingContext2D, r: number, flap: number): void {
  const wing = r * (0.45 + Math.sin(flap) * 0.28);
  c.beginPath();
  c.moveTo(0, -r * 0.12);
  c.quadraticCurveTo(-r * 0.48, -wing, -r, -wing * 0.25);
  c.quadraticCurveTo(-r * 0.58, r * 0.05, -r * 0.24, r * 0.12);
  c.lineTo(0, r * 0.28);
  c.lineTo(r * 0.24, r * 0.12);
  c.quadraticCurveTo(r * 0.58, r * 0.05, r, -wing * 0.25);
  c.quadraticCurveTo(r * 0.48, -wing, 0, -r * 0.12);
  c.fill();
}

function drawSparkle(c: CanvasRenderingContext2D, r: number): void {
  c.beginPath();
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const mid = a + Math.PI / 4;
    const ox = Math.cos(a) * r;
    const oy = Math.sin(a) * r;
    const ix = Math.cos(mid) * r * 0.26;
    const iy = Math.sin(mid) * r * 0.26;
    if (i === 0) c.moveTo(ox, oy);
    else c.lineTo(ox, oy);
    c.lineTo(ix, iy);
  }
  c.closePath();
  c.fill();
}

function renderFrame(): void {
  if (!ctx || !activeSeason) return;
  const c = ctx;
  const palette = isDark
    ? SEASON_CONFIG[activeSeason].dark
    : SEASON_CONFIG[activeSeason].light;
  const eggBand = isDark
    ? "rgba(46, 52, 64, 0.35)"
    : "rgba(236, 239, 244, 0.55)";

  c.clearRect(0, 0, width, height);

  for (const p of particles) {
    const color = palette[p.colorIndex % palette.length];
    c.save();
    c.translate(p.x, p.y);
    c.rotate(p.rotation);
    const rawAlpha =
      activeSeason === "spark" && p.variant === 1
        ? p.alpha * (0.65 + 0.35 * Math.sin(p.swayPhase * 2.1))
        : p.alpha;
    c.globalAlpha = rawAlpha * PARTICLE_ALPHA_SCALE;
    c.fillStyle = color;
    c.strokeStyle = color;

    if (activeSeason === "new-year") {
      if (p.variant === 1) {
        drawSnowflake(c, p.size);
      } else {
        c.beginPath();
        c.arc(0, 0, p.size * 0.45, 0, Math.PI * 2);
        c.fill();
      }
    } else if (activeSeason === "valentine") {
      if (p.variant === 1) {
        drawHeart(c, p.size);
      } else {
        c.beginPath();
        c.arc(0, 0, p.size * 0.42, 0, Math.PI * 2);
        c.fill();
      }
    } else if (activeSeason === "spring") {
      drawPetal(c, p.size * 0.65);
    } else if (activeSeason === "easter") {
      if (p.variant === 1) {
        drawEgg(c, p.size, eggBand);
      } else {
        drawPetal(c, p.size * 0.6);
      }
    } else if (activeSeason === "halloween") {
      if (p.variant === 1) {
        drawBat(c, p.size, p.swayPhase);
      } else {
        c.beginPath();
        c.arc(0, 0, p.size * 0.55, 0, Math.PI * 2);
        c.fill();
      }
    } else {
      if (p.variant === 1) {
        drawSparkle(c, p.size);
      } else {
        const tumble = Math.max(0.28, Math.abs(Math.cos(p.swayPhase * 1.6)));
        c.fillRect(
          -p.size * 0.55,
          -p.size * 0.24 * tumble,
          p.size * 1.1,
          p.size * 0.48 * tumble
        );
      }
    }

    c.restore();
  }
}

function step(ts: number): void {
  rafId = 0;
  if (!activeSeason || document.hidden || prefersReducedMotion()) return;

  const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 1 / 60;
  lastTs = ts;

  for (const p of particles) {
    p.swayPhase += p.swaySpeed * dt;
    p.x += (p.vx + Math.sin(p.swayPhase) * p.swayAmp * 0.35) * dt;
    p.y += p.vy * dt;
    p.rotation += p.spin * dt;

    const outBottom = p.y > height + 36;
    const outTop = p.y < -36;
    const outSide = p.x > width + 36 || p.x < -36;

    if (activeSeason === "halloween" && p.variant === 1) {
      if (p.x > width + 36) p.x = -24;
      if (p.x < -36) p.x = width + 24;
      if (p.y < 16 || p.y > Math.min(260, height * 0.4)) p.vy *= -1;
    } else if (activeSeason === "valentine" || activeSeason === "halloween") {
      if (outTop || outSide)
        Object.assign(p, createParticle(activeSeason, false));
    } else if (outBottom || outSide) {
      Object.assign(p, createParticle(activeSeason, false));
    }
  }

  renderFrame();
  rafId = requestAnimationFrame(step);
}

function startLoop(): void {
  if (rafId || !activeSeason || document.hidden) return;
  if (prefersReducedMotion()) {
    renderFrame();
    return;
  }
  lastTs = 0;
  rafId = requestAnimationFrame(step);
}

function stopLoop(): void {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
  lastTs = 0;
}

function resizeCanvas(): void {
  if (!canvas || !ctx || !activeSeason) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  width = window.innerWidth;
  height = window.innerHeight;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const cfg = SEASON_CONFIG[activeSeason];
  const targetCount = width < 640 ? cfg.countMobile : cfg.countDesktop;
  if (particles.length === 0) {
    particles = Array.from({ length: targetCount }, () =>
      createParticle(activeSeason!, true)
    );
  } else if (particles.length > targetCount) {
    particles.length = targetCount;
  } else {
    while (particles.length < targetCount) {
      particles.push(createParticle(activeSeason, true));
    }
  }
  renderFrame();
}

function teardown(): void {
  stopLoop();
  syncRibbon(null);
  canvas?.remove();
  canvas = null;
  ctx = null;
  particles = [];
  activeSeason = null;
  delete document.documentElement.dataset.season;
}

function mountSeason(): void {
  const override = new URLSearchParams(window.location.search).get("season");
  const locale = document.documentElement.lang || "ru";
  const next = resolveSeason(new Date(), locale, override);

  if (!next) {
    teardown();
    return;
  }

  document.documentElement.dataset.season = next;
  isDark = readIsDark();
  syncRibbon(next);

  if (activeSeason === next && canvas?.isConnected) {
    startLoop();
    return;
  }

  stopLoop();
  activeSeason = next;
  particles = [];

  if (!canvas?.isConnected) {
    canvas = document.createElement("canvas");
    canvas.className = CANVAS_CLASS;
    canvas.setAttribute("aria-hidden", "true");
    document.body.appendChild(canvas);
    ctx = canvas.getContext("2d");
  }

  resizeCanvas();
  startLoop();
}

document.addEventListener("astro:page-load", () => {
  mountSeason();

  if (!themeObserver) {
    themeObserver = new MutationObserver(() => {
      isDark = readIsDark();
      if (activeSeason) renderFrame();
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
  }
});

window.addEventListener("resize", resizeCanvas, { passive: true });
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopLoop();
  else startLoop();
});
