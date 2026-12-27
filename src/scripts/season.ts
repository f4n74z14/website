import { prefersReducedMotion } from "@/utils/client";
import {
  getSeasonalParticleCount,
  resolveSeason,
  type SeasonId,
} from "@/utils/season";

type PaletteConfig = {
  light: string[];
  dark: string[];
};

const SEASON_PALETTES: Record<SeasonId, PaletteConfig> = {
  "new-year": {
    light: ["#81a1c1", "#5e81ac", "#9bb4cc"],
    dark: ["#eceff4", "#d8dee9", "#88c0d0"],
  },
  valentine: {
    light: ["#b05a65", "#9f6c96", "#c47d86"],
    dark: ["#bf616a", "#b48ead", "#d08a96"],
  },
  spring: {
    light: ["#b88b3a", "#9f6c96", "#c6929e"],
    dark: ["#ebcb8b", "#b48ead", "#d8a6b8"],
  },
  easter: {
    light: ["#5e81ac", "#6b8f5c", "#b88b3a", "#9f6c96", "#b86b4b"],
    dark: ["#88c0d0", "#a3be8c", "#ebcb8b", "#b48ead", "#d08770"],
  },
  halloween: {
    light: ["#b8633e", "#9f6c96", "#5e506b"],
    dark: ["#d08770", "#ebcb8b", "#b48ead"],
  },
  spark: {
    light: ["#5e81ac", "#4c918e", "#b88b3a", "#6b8f5c", "#9f6c96", "#b86b4b"],
    dark: ["#88c0d0", "#8fbcbb", "#ebcb8b", "#a3be8c", "#b48ead", "#d08770"],
  },
};

type ShapeKind =
  | "dot"
  | "snowflake"
  | "heart"
  | "petal"
  | "egg"
  | "bat"
  | "sparkle"
  | "confetti";

type ParticleSeed = {
  x: number;
  y: number;
  size: number;
  rot: number;
  alpha: number;
  colorIndex: number;
  shape: ShapeKind;
};

const LAYER_CLASS = "season-layer";
const TRACK_CLASS = "season-track";
const TILE_CLASS = "season-tile";
const RIBBON_CLASS = "season-aurora";
const MOBILE_BREAKPOINT_PX = 640;
const TILE_W = 1440;
const TILE_H = 900;
const PARTICLE_ALPHA_SCALE = 0.62;
const AURORA_BAND_COUNT = 1;

let activeSeason: SeasonId | null = null;
let layer: HTMLDivElement | null = null;
let track: HTMLDivElement | null = null;
let tileA: HTMLImageElement | null = null;
let tileB: HTMLImageElement | null = null;
let ribbon: HTMLDivElement | null = null;
let auroraBand: HTMLSpanElement | null = null;
let seeds: ParticleSeed[] = [];
let tileUrls: { light: string; dark: string } | null = null;
let lastIsMobile: boolean | null = null;
let isDark = false;
let themeObserver: MutationObserver | null = null;
const urlCache = new Map<string, string>();

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function readIsDark(): boolean {
  return document.documentElement.getAttribute("data-theme") === "dark";
}

function readIsMobile(): boolean {
  return window.innerWidth < MOBILE_BREAKPOINT_PX;
}

function revealSeasonalElement(el: HTMLElement): void {
  if (prefersReducedMotion()) {
    el.dataset.seasonVisible = "true";
    return;
  }
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (el.isConnected) el.dataset.seasonVisible = "true";
    });
  });
}

function getAuroraUrl(dark: boolean): string {
  const key = dark ? "aurora|dark" : "aurora|light";
  const cached = urlCache.get(key);
  if (cached) return cached;
  const colors = dark
    ? ["#88c0d0", "#a3be8c", "#ebcb8b", "#b48ead"]
    : ["#5e81ac", "#6b8f5c", "#b88b3a", "#9f6c96"];
  const op = dark
    ? ["0.48", "0.42", "0.38", "0.38"]
    : ["0.34", "0.28", "0.26", "0.26"];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 120" preserveAspectRatio="none"><defs><radialGradient id="g1" cx="20%" cy="0%" r="30%"><stop offset="0%" stop-color="${colors[0]}" stop-opacity="${op[0]}"/><stop offset="100%" stop-color="${colors[0]}" stop-opacity="0"/></radialGradient><radialGradient id="g2" cx="46%" cy="0%" r="32%"><stop offset="0%" stop-color="${colors[1]}" stop-opacity="${op[1]}"/><stop offset="100%" stop-color="${colors[1]}" stop-opacity="0"/></radialGradient><radialGradient id="g3" cx="70%" cy="0%" r="30%"><stop offset="0%" stop-color="${colors[2]}" stop-opacity="${op[2]}"/><stop offset="100%" stop-color="${colors[2]}" stop-opacity="0"/></radialGradient><radialGradient id="g4" cx="88%" cy="0%" r="26%"><stop offset="0%" stop-color="${colors[3]}" stop-opacity="${op[3]}"/><stop offset="100%" stop-color="${colors[3]}" stop-opacity="0"/></radialGradient></defs><rect width="1200" height="120" fill="url(#g1)"/><rect width="1200" height="120" fill="url(#g2)"/><rect width="1200" height="120" fill="url(#g3)"/><rect width="1200" height="120" fill="url(#g4)"/></svg>`;
  const url = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  urlCache.set(key, url);
  return url;
}

function pickShape(season: SeasonId): ShapeKind {
  switch (season) {
    case "new-year":
      return Math.random() < 0.34 ? "snowflake" : "dot";
    case "valentine":
      return Math.random() < 0.56 ? "heart" : "dot";
    case "spring":
      return "petal";
    case "easter":
      return Math.random() < 0.42 ? "egg" : "petal";
    case "halloween":
      return Math.random() < 0.24 ? "bat" : "dot";
    case "spark":
      return Math.random() < 0.36 ? "sparkle" : "confetti";
  }
}

function renderSvgShape(
  s: ParticleSeed,
  color: string,
  bandColor: string
): string {
  const tf = `translate(${s.x.toFixed(1)},${s.y.toFixed(1)})${s.rot ? ` rotate(${s.rot.toFixed(0)})` : ""}`;
  const op = (s.alpha * PARTICLE_ALPHA_SCALE).toFixed(2);
  const r = s.size;
  switch (s.shape) {
    case "dot":
      return `<circle cx="${s.x.toFixed(1)}" cy="${s.y.toFixed(1)}" r="${(r * 0.5).toFixed(1)}" fill="${color}" opacity="${op}"/>`;
    case "snowflake": {
      const dx = (r * 0.866).toFixed(1);
      const dy = (r * 0.5).toFixed(1);
      const rs = r.toFixed(1);
      const sw = Math.max(0.85, r * 0.22).toFixed(2);
      return `<g transform="${tf}" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" opacity="${op}"><line x1="0" y1="-${rs}" x2="0" y2="${rs}"/><line x1="-${dx}" y1="-${dy}" x2="${dx}" y2="${dy}"/><line x1="${dx}" y1="-${dy}" x2="-${dx}" y2="${dy}"/></g>`;
    }
    case "heart":
      return `<path transform="${tf} scale(${(r / 9).toFixed(2)})" fill="${color}" opacity="${op}" d="M0 7 C-10 1 -7 -9 0 -3 C7 -9 10 1 0 7Z"/>`;
    case "petal":
      return `<ellipse transform="${tf}" rx="${(r * 0.45).toFixed(1)}" ry="${(r * 0.82).toFixed(1)}" fill="${color}" opacity="${op}"/>`;
    case "egg":
      return `<g transform="${tf} scale(${(r / 10).toFixed(2)})" opacity="${op}"><path fill="${color}" d="M0 -10 C6 -10 8 0.5 7 4.6 C6.3 9 3 10 0 10 C-3 10 -6.3 9 -7 4.6 C-8 0.5 -6 -10 0 -10Z"/><rect x="-7.2" y="-0.6" width="14.4" height="2.4" fill="${bandColor}"/></g>`;
    case "bat":
      return `<path transform="${tf} scale(${(r / 12).toFixed(2)})" fill="${color}" opacity="${op}" d="M0 -1.5 Q-6 -6 -12 -3 Q-7 1 -3 2 L0 5 L3 2 Q7 1 12 -3 Q6 -6 0 -1.5Z"/>`;
    case "sparkle":
      return `<path transform="${tf} scale(${(r / 9).toFixed(2)})" fill="${color}" opacity="${op}" d="M0 -9 L2.2 -2.2 L9 0 L2.2 2.2 L0 9 L-2.2 2.2 L-9 0 L-2.2 -2.2Z"/>`;
    case "confetti":
      return `<rect transform="${tf}" x="${(-r * 0.7).toFixed(1)}" y="${(-r * 0.32).toFixed(1)}" width="${(r * 1.4).toFixed(1)}" height="${(r * 0.64).toFixed(1)}" rx="1.2" fill="${color}" opacity="${op}"/>`;
  }
}

function buildSeeds(season: SeasonId, isMobile: boolean): ParticleSeed[] {
  const count = getSeasonalParticleCount(season, isMobile);
  const paletteLen = SEASON_PALETTES[season].light.length;
  const list: ParticleSeed[] = [];
  for (let i = 0; i < count; i++) {
    const shape = pickShape(season);
    const size =
      shape === "dot"
        ? rand(2, 3.6)
        : shape === "snowflake"
          ? rand(2.8, 4.4)
          : shape === "bat"
            ? rand(6.5, 9.5)
            : shape === "egg"
              ? rand(4.5, 6.5)
              : rand(3.4, 5.4);
    list.push({
      x: rand(36, TILE_W - 36),
      y: rand(24, TILE_H - 24),
      size,
      rot: shape === "dot" ? 0 : rand(-160, 160),
      alpha: shape === "bat" ? rand(0.24, 0.38) : rand(0.34, 0.72),
      colorIndex: Math.floor(rand(0, paletteLen)),
      shape,
    });
  }
  return list;
}

function buildTileUrl(season: SeasonId, dark: boolean): string {
  const palette = dark
    ? SEASON_PALETTES[season].dark
    : SEASON_PALETTES[season].light;
  const bandColor = dark
    ? "rgba(46, 52, 64, 0.35)"
    : "rgba(236, 239, 244, 0.55)";
  const body = seeds
    .map(s =>
      renderSvgShape(s, palette[s.colorIndex % palette.length], bandColor)
    )
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${TILE_W}" height="${TILE_H}" viewBox="0 0 ${TILE_W} ${TILE_H}">${body}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function applyTileSvg(): void {
  if (!activeSeason || !tileA || !tileB) return;
  if (!tileUrls) {
    tileUrls = {
      light: buildTileUrl(activeSeason, false),
      dark: buildTileUrl(activeSeason, true),
    };
  }
  const src = isDark ? tileUrls.dark : tileUrls.light;
  if (tileA.getAttribute("src") !== src) tileA.src = src;
  if (tileB.getAttribute("src") !== src) tileB.src = src;
}

function syncRibbon(season: SeasonId | null): void {
  if (season === "new-year") {
    if (!ribbon?.isConnected) {
      ribbon = document.createElement("div");
      ribbon.className = RIBBON_CLASS;
      ribbon.setAttribute("aria-hidden", "true");
      ribbon.dataset.seasonVisible = "false";
      for (let i = 0; i < AURORA_BAND_COUNT; i++) {
        const band = document.createElement("span");
        band.className = `${RIBBON_CLASS}-band`;
        auroraBand = band;
        ribbon.appendChild(band);
      }
      document.body.appendChild(ribbon);
      revealSeasonalElement(ribbon);
    }
    if (auroraBand) {
      auroraBand.style.backgroundImage = getAuroraUrl(isDark);
    }
  } else {
    ribbon?.remove();
    ribbon = null;
    auroraBand = null;
  }
}

function createTileImage(): HTMLImageElement {
  const img = document.createElement("img");
  img.className = TILE_CLASS;
  img.alt = "";
  img.width = TILE_W;
  img.height = TILE_H;
  img.decoding = "async";
  img.setAttribute("aria-hidden", "true");
  return img;
}

function syncTrack(season: SeasonId): void {
  if (!layer) return;
  const isMobile = readIsMobile();
  seeds = buildSeeds(season, isMobile);
  tileUrls = null;
  lastIsMobile = isMobile;

  if (!track?.isConnected) {
    track = document.createElement("div");
    track.className = TRACK_CLASS;
    tileA = createTileImage();
    tileB = createTileImage();
    track.append(tileA, tileB);
    layer.replaceChildren(track);
  }
  if (season === "valentine" || season === "halloween") {
    track.dataset.dir = "rise";
  } else {
    delete track.dataset.dir;
  }
  applyTileSvg();
}

function recolorLayer(): void {
  if (!activeSeason) return;
  if (auroraBand) {
    auroraBand.style.backgroundImage = getAuroraUrl(isDark);
  }
  applyTileSvg();
}

function teardown(): void {
  syncRibbon(null);
  layer?.remove();
  layer = null;
  track = null;
  tileA = null;
  tileB = null;
  seeds = [];
  tileUrls = null;
  lastIsMobile = null;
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

  if (activeSeason === next && layer?.isConnected) {
    recolorLayer();
    return;
  }

  activeSeason = next;
  if (!layer?.isConnected) {
    layer = document.createElement("div");
    layer.className = LAYER_CLASS;
    layer.setAttribute("aria-hidden", "true");
    layer.dataset.seasonVisible = "false";
    document.body.appendChild(layer);
  }

  syncTrack(next);
  revealSeasonalElement(layer);
}

document.addEventListener("astro:before-swap", event => {
  if (!activeSeason) return;
  const swapEvent = event as Event & { newDocument?: Document };
  const nextRoot = swapEvent.newDocument?.documentElement;
  if (!nextRoot) return;
  const override = new URLSearchParams(window.location.search).get("season");
  const nextLocale = nextRoot.lang || "ru";
  const nextSeason = resolveSeason(new Date(), nextLocale, override);
  if (nextSeason === activeSeason) {
    nextRoot.dataset.season = activeSeason;
    nextRoot.dataset.seasonPersisted = "true";
  }
});

document.addEventListener("astro:after-swap", () => {
  if (!activeSeason) return;
  if (ribbon && !ribbon.isConnected) {
    ribbon.dataset.seasonVisible = "true";
    document.body.appendChild(ribbon);
  }
  if (layer && !layer.isConnected) {
    layer.dataset.seasonVisible = "true";
    document.body.appendChild(layer);
  }
  isDark = readIsDark();
  recolorLayer();
});

document.addEventListener("astro:page-load", () => {
  const scheduleMount = () => {
    mountSeason();

    if (!themeObserver) {
      themeObserver = new MutationObserver(() => {
        isDark = readIsDark();
        recolorLayer();
      });
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme"],
      });
    }
  };

  if ("requestIdleCallback" in window) {
    window.requestIdleCallback(scheduleMount, { timeout: 1200 });
  } else {
    globalThis.setTimeout(scheduleMount, 150);
  }
});

window.addEventListener(
  "resize",
  () => {
    if (!activeSeason || !layer?.isConnected) return;
    const nextIsMobile = readIsMobile();
    if (nextIsMobile !== lastIsMobile) {
      syncTrack(activeSeason);
    }
  },
  { passive: true }
);
