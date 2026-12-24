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

function verifyScrollProgressAndBottomPulse(postPath) {
  pw("goto", `${BASE_URL}${postPath}`);

  const progressCheck = pwEval(`async () => {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const scroller = document.scrollingElement || document.documentElement;
    const vvHeight = window.visualViewport ? window.visualViewport.height : 0;
    const vpHeight = Math.max(
      scroller.clientHeight || document.documentElement.clientHeight,
      window.innerHeight,
      vvHeight
    );
    const total = Math.max(0, scroller.scrollHeight - vpHeight);
    if (total < Math.max(420, vpHeight * 0.5)) return { skipped: true };

    window.scrollTo({ top: Math.round(total * 0.45), behavior: "instant" });
    await sleep(60);
    const midBar = document.getElementById("myBar");
    const midFill = midBar ? midBar.querySelector(".reading-progress-fill") : null;
    const midProgress = midBar ? midBar.style.getPropertyValue("--progress") : "";
    const midTransform = midFill ? getComputedStyle(midFill).transform : "";
    const midOrigin = midFill ? getComputedStyle(midFill).transformOrigin : "";

    // Reset velocity window at total - 140, then creep slowly (< 0.4 px/ms) to total - 2.
    window.scrollTo({ top: Math.max(0, total - 140), behavior: "instant" });
    await sleep(300);
    const creepStart = scroller.scrollTop;
    const targetSlowY = Math.max(0, total - 2);
    const steps = 6;
    for (let i = 1; i <= steps; i++) {
      window.scrollTo({
        top: Math.round(creepStart + ((targetSlowY - creepStart) * i) / steps),
        behavior: "instant",
      });
      await sleep(60);
    }
    await sleep(50);

    const endProgress = midBar ? midBar.style.getPropertyValue("--progress") : "";
    const isComplete = midBar ? midBar.hasAttribute("data-complete") : false;
    const pulseEl = document.getElementById("bottom-pulse");
    const slowAnims = pulseEl ? pulseEl.getAnimations().length : -1;

    // Bounce < 100px (60px up then rapid back) must remain latched and NOT fire.
    window.scrollTo({ top: Math.max(0, total - 60), behavior: "instant" });
    await sleep(40);
    window.scrollTo({ top: total - 40, behavior: "instant" });
    await sleep(24);
    window.scrollTo({ top: total, behavior: "instant" });
    await sleep(45);
    const bounceAnims = pulseEl ? pulseEl.getAnimations().length : -1;

    // Re-arm >= 120px up, wait to reset, then scroll at ~1.5 px/ms (< 2.4 gate).
    window.scrollTo({ top: Math.max(0, total - 220), behavior: "instant" });
    await sleep(300);
    for (let i = 1; i <= 5; i++) {
      window.scrollTo({
        top: Math.round(total - 220 + i * 44),
        behavior: "instant",
      });
      await sleep(30);
    }
    await sleep(45);
    const mediumAnims = pulseEl ? pulseEl.getAnimations().length : -1;

    // Re-arm >= 260px up, wait to reset, then flick down (>= 2.4 px/ms).
    window.scrollTo({ top: Math.max(0, total - 260), behavior: "instant" });
    await sleep(300);
    window.scrollTo({ top: Math.max(0, total - 140), behavior: "instant" });
    await sleep(24);
    window.scrollTo({ top: Math.max(0, total - 40), behavior: "instant" });
    await sleep(24);
    window.scrollTo({ top: total, behavior: "instant" });
    await sleep(50);

    const fastAnims = pulseEl ? pulseEl.getAnimations() : [];
    const fastAnimCount = fastAnims.length;
    const pulseZIndex = pulseEl ? getComputedStyle(pulseEl).zIndex : null;
    for (const anim of fastAnims) anim.cancel();
    window.scrollTo({ top: 0, behavior: "instant" });

    return {
      skipped: false,
      midProgress: Number.parseFloat(midProgress || "0"),
      midTransform,
      midOrigin,
      endProgress,
      isComplete,
      slowAnims,
      bounceAnims,
      mediumAnims,
      fastAnimCount,
      pulseZIndex,
    };
  }`);

  if (!progressCheck.skipped) {
    assert(
      progressCheck.midTransform.startsWith("matrix("),
      `Expected scaleX GPU matrix transform on .reading-progress-fill, got ${progressCheck.midTransform}`
    );
    assert(
      progressCheck.midOrigin.startsWith("0px"),
      `Expected left transform-origin on .reading-progress-fill, got ${progressCheck.midOrigin}`
    );
    assert(
      progressCheck.endProgress === "1.0000" && progressCheck.isComplete,
      `Expected reading progress 1.0000 & data-complete at <=2px from bottom, got ${progressCheck.endProgress} / ${progressCheck.isComplete}`
    );
    assert(
      progressCheck.slowAnims === 0,
      `Expected slow scroll arrival not to trigger #bottom-pulse, got ${progressCheck.slowAnims}`
    );
    assert(
      progressCheck.bounceAnims === 0,
      `Expected <100px bounce to stay latched without triggering #bottom-pulse, got ${progressCheck.bounceAnims}`
    );
    assert(
      progressCheck.mediumAnims === 0,
      `Expected moderate ~1.5 px/ms arrival (< 2.4 gate) not to trigger #bottom-pulse, got ${progressCheck.mediumAnims}`
    );
    assert(
      progressCheck.fastAnimCount > 0 && progressCheck.pulseZIndex === "-1",
      `Expected fast downward arrival after >=100px re-arm to run WAAPI animation on z-index:-1 #bottom-pulse, got count=${progressCheck.fastAnimCount}, z=${progressCheck.pulseZIndex}`
    );
  }

  pw("goto", `${BASE_URL}/search/`);
  const shortCheck = pwEval(`async () => {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const scroller = document.scrollingElement || document.documentElement;
    const vpHeight = Math.max(
      scroller.clientHeight || document.documentElement.clientHeight,
      window.innerHeight,
      window.visualViewport ? window.visualViewport.height : 0
    );
    const total = Math.max(0, scroller.scrollHeight - vpHeight);
    if (total === 0 || total >= Math.max(420, vpHeight * 0.5)) {
      return { checked: false, total };
    }
    window.scrollTo({ top: Math.max(0, total - 120), behavior: "instant" });
    await sleep(24);
    window.scrollTo({ top: total, behavior: "instant" });
    await sleep(50);
    const pulseEl = document.getElementById("bottom-pulse");
    return {
      checked: true,
      total,
      animCount: pulseEl ? pulseEl.getAnimations().length : 0,
    };
  }`);
  if (shortCheck.checked) {
    assert(
      shortCheck.animCount === 0,
      `Expected short page (scrollTotal=${shortCheck.total}px) not to trigger #bottom-pulse, got ${shortCheck.animCount}`
    );
  }
}

function verifyThemeWipeAndHaptics() {
  pw("goto", `${BASE_URL}/`);

  const wipeResult = pwEval(`async () => {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const calls = [];
    try {
      Object.defineProperty(navigator, "vibrate", {
        configurable: true,
        value: pattern => {
          calls.push(pattern);
          return true;
        },
      });
    } catch {
      // Fallback if navigator.vibrate is non-configurable.
    }

    const before = document.documentElement.getAttribute("data-theme");
    const btn = document.getElementById("theme-btn");
    if (!btn) return { missingBtn: true };
    btn.click();
    await sleep(60);
    const duringAttr = document.documentElement.hasAttribute("data-theme-transition");
    const after = document.documentElement.getAttribute("data-theme");
    await sleep(550);
    const cleanedAttr = !document.documentElement.hasAttribute("data-theme-transition");
    btn.click();
    await sleep(560);

    return {
      missingBtn: false,
      before,
      after,
      duringAttr,
      cleanedAttr,
      hapticCalls: calls,
    };
  }`);

  assert(!wipeResult.missingBtn, "Missing #theme-btn on home page");
  assert(
    wipeResult.before !== wipeResult.after,
    `Expected theme toggle to change data-theme (${wipeResult.before} -> ${wipeResult.after})`
  );
  assert(
    wipeResult.cleanedAttr,
    "Expected data-theme-transition to clean up after circular wipe finished"
  );
  assert(
    wipeResult.hapticCalls.includes(8),
    `Expected 8ms navigator.vibrate tick on theme toggle, got ${JSON.stringify(wipeResult.hapticCalls)}`
  );
}

function verifyMagneticFab(postPath) {
  pw("resize", "1024", "800");
  pw("goto", `${BASE_URL}${postPath}`);

  const fabCheck = pwEval(`async () => {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const total = document.documentElement.scrollHeight - window.innerHeight;
    window.scrollTo({ top: Math.round(total * 0.55), behavior: "instant" });
    await sleep(120);

    const fab = document.getElementById("post-fab");
    if (!fab || !fab.hasAttribute("data-visible")) {
      return { visible: false };
    }
    const rect = fab.getBoundingClientRect();
    if (rect.width === 0) return { visible: false };

    fab.dispatchEvent(
      new PointerEvent("pointermove", {
        pointerType: "mouse",
        clientX: rect.left + rect.width - 4,
        clientY: rect.top + 4,
        bubbles: true,
      })
    );
    await sleep(120);
    const activeTransform = getComputedStyle(fab).transform;
    const activeAnims = fab.getAnimations().length;

    fab.dispatchEvent(
      new PointerEvent("pointerleave", {
        pointerType: "mouse",
        bubbles: true,
      })
    );
    await sleep(420);
    const restingTransform = getComputedStyle(fab).transform;
    window.scrollTo({ top: 0, behavior: "instant" });

    return {
      visible: true,
      activeTransform,
      activeAnims,
      restingTransform,
    };
  }`);

  pw("resize", "1440", "900");
  assert(fabCheck.visible, "Expected #post-fab to become visible on scrolled post");
  assert(
    fabCheck.activeTransform !== "none" && fabCheck.activeAnims > 0,
    `Expected WAAPI magnetic pull transform on #post-fab, got transform=${fabCheck.activeTransform}, anims=${fabCheck.activeAnims}`
  );
  assert(
    fabCheck.restingTransform === "none" ||
      fabCheck.restingTransform === "matrix(1, 0, 0, 1, 0, 0)",
    `Expected #post-fab to spring back to rest on pointerleave, got ${fabCheck.restingTransform}`
  );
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

    verifyThemeWipeAndHaptics();

    if (postPath) {
      verifyScrollProgressAndBottomPulse(postPath);
      verifyMagneticFab(postPath);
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
