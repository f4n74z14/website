import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const BASE_URL = process.env.VERIFY_BASE_URL ?? "http://localhost:3000";
const OUT_DIR = ".playwright-cli";
const SESSION = "verify-ui";

function pw(...args) {
  return execFileSync("playwright-cli", [`-s=${SESSION}`, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function pwEval(expression) {
  const raw = pw("eval", expression).trim();
  const match = raw.match(/### Result\s+([\s\S]*?)(?:\n### |\s*$)/);
  const payload = match ? match[1].trim() : raw;
  try {
    return JSON.parse(payload);
  } catch {
    return payload;
  }
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(`UI verification failed: ${message}`);
  }
}

function checkThemeSurfaces(themeLabel, path) {
  pwEval(`() => {
    document.documentElement.setAttribute("data-theme", ${JSON.stringify(themeLabel)});
    return document.documentElement.getAttribute("data-theme");
  }`);
  const metrics = pwEval(`() => {
    const pick = sel => document.querySelector(sel);
    const radius = el => el ? getComputedStyle(el).borderTopLeftRadius : null;
    const bg = el => el ? getComputedStyle(el).backgroundColor : null;
    const card = pick("m3e-card");
    const hero = pick(".m3-card-hero");
    const callout = pick(".callout");
    const code = pick("pre.astro-code");
    const musicBtn = pick("m3e-card.music-button");
    const musicOrb = pick(".music-button-orb");
    const musicDock = pick(".music-dock");
    const menu = pick("m3e-menu");
    const bodyBg = bg(document.body);
    return {
      url: location.pathname,
      theme: document.documentElement.getAttribute("data-theme"),
      bodyBg,
      cardRadius: radius(card),
      heroRadius: radius(hero),
      calloutRadius: radius(callout),
      codeRadius: radius(code),
      musicBtnRadius: radius(musicBtn),
      musicOrbRadius: radius(musicOrb),
      musicDockRadius: radius(musicDock),
      menuBg: bg(menu),
      hasHorizontalOverflow:
        document.documentElement.scrollWidth > window.innerWidth + 1,
    };
  }`);

  assert(
    !metrics.hasHorizontalOverflow,
    `${path} (${themeLabel}) has horizontal overflow`
  );
  if (metrics.cardRadius && !metrics.heroRadius) {
    assert(
      metrics.cardRadius === "16px" || metrics.cardRadius === "28px",
      `${path} (${themeLabel}) card radius expected 16px (or 28px hero), got ${metrics.cardRadius}`
    );
  }
  if (metrics.heroRadius) {
    assert(
      metrics.heroRadius === "28px",
      `${path} (${themeLabel}) hero card radius expected 28px, got ${metrics.heroRadius}`
    );
  }
  if (metrics.calloutRadius) {
    assert(
      metrics.calloutRadius === "12px",
      `${path} (${themeLabel}) callout radius expected 12px, got ${metrics.calloutRadius}`
    );
  }
  if (metrics.codeRadius) {
    assert(
      metrics.codeRadius === "12px",
      `${path} (${themeLabel}) code block radius expected 12px, got ${metrics.codeRadius}`
    );
  }
  if (metrics.musicBtnRadius && metrics.musicOrbRadius) {
    assert(
      metrics.musicBtnRadius === "16px" && metrics.musicOrbRadius === "12px",
      `${path} (${themeLabel}) MusicButton concentric radii expected 16px/12px, got ${metrics.musicBtnRadius}/${metrics.musicOrbRadius}`
    );
  }
  if (metrics.musicDockRadius) {
    assert(
      metrics.musicDockRadius === "16px",
      `${path} (${themeLabel}) MusicPlayer dock radius expected 16px, got ${metrics.musicDockRadius}`
    );
  }
  return metrics;
}

function discoverFirstPostPath() {
  const href = pwEval(`() => {
    const link = document.querySelector('a[href*="/posts/"]');
    return link ? new URL(link.href).pathname : null;
  }`);
  return typeof href === "string" ? href : null;
}

function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  const results = [];
  const skipScreenshots = process.env.VERIFY_SKIP_SCREENSHOTS === "1";

  try {
    pw("open", "--browser=chromium", `${BASE_URL}/`);
    pw("resize", "1440", "900");

    const postPath = discoverFirstPostPath();
    const routes = [
      { name: "home", path: "/" },
      ...(postPath ? [{ name: "post", path: postPath }] : []),
      { name: "thanks", path: "/thanks/" },
      { name: "search", path: "/search/" },
    ];

    for (const route of routes) {
      pw("goto", `${BASE_URL}${route.path}`);
      for (const theme of ["light", "dark"]) {
        const metrics = checkThemeSurfaces(theme, route.path);
        results.push({ route: route.name, ...metrics });
        if (!skipScreenshots && (route.name === "home" || route.name === "thanks")) {
          pw(
            "screenshot",
            `--filename=${OUT_DIR}/verify-${route.name}-${theme}.png`
          );
        }
      }
    }

    const consoleOut = pw("console");
    const realErrors = consoleOut
      .split("\n")
      .filter(
        line =>
          /\berror\b/i.test(line) &&
          !/favicon\.ico/i.test(line) &&
          !/WebSocket/i.test(line)
      );
    assert(
      realErrors.length === 0,
      `Console errors detected:\n${realErrors.join("\n")}`
    );

    process.stdout.write(
      `UI verification passed across ${results.length} route/theme checks.\n`
    );
  } finally {
    try {
      pw("close");
    } catch {
      // Browser session may already be closed.
    }
  }
}

main();
