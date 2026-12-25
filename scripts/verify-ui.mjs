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
    const htmlBg = bg(document.documentElement);
    const probe = document.createElement("div");
    probe.style.backgroundColor = "var(--md-sys-color-surface)";
    document.body.appendChild(probe);
    const surfaceBg = bg(probe);
    probe.remove();
    const musicBtnPad = musicBtn
      ? Number.parseFloat(getComputedStyle(musicBtn).paddingTop)
      : null;
    const musicDockPad = musicDock
      ? Number.parseFloat(getComputedStyle(musicDock).paddingTop)
      : null;
    const playBtn = pick("#music-play");
    const playBase = playBtn && playBtn.shadowRoot
      ? playBtn.shadowRoot.querySelector(".base")
      : null;
    const playBaseRadius = playBase
      ? Number.parseFloat(getComputedStyle(playBase).borderTopLeftRadius)
      : null;
    return {
      url: location.pathname,
      theme: document.documentElement.getAttribute("data-theme"),
      bodyBg,
      htmlBg,
      surfaceBg,
      cardRadius: radius(card),
      heroRadius: radius(hero),
      calloutRadius: radius(callout),
      codeRadius: radius(code),
      musicBtnRadius: radius(musicBtn),
      musicOrbRadius: radius(musicOrb),
      musicBtnPad,
      musicDockRadius: radius(musicDock),
      musicDockPad,
      playBaseRadius,
      menuBg: bg(menu),
      hasHorizontalOverflow:
        document.documentElement.scrollWidth > window.innerWidth + 1,
    };
  }`);

  assert(
    !metrics.hasHorizontalOverflow,
    `${path} (${themeLabel}) has horizontal overflow`
  );
  assert(
    metrics.htmlBg === metrics.surfaceBg,
    `${path} (${themeLabel}) root <html> background (${metrics.htmlBg}) must match --md-sys-color-surface (${metrics.surfaceBg})`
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
    const rOuter = Number.parseFloat(metrics.musicBtnRadius);
    const rInner = Number.parseFloat(metrics.musicOrbRadius);
    const pad = metrics.musicBtnPad ?? 4;
    assert(
      rOuter === 16 &&
        rInner === 12 &&
        Math.abs(rInner - Math.max(0, rOuter - pad)) <= 0.5,
      `${path} (${themeLabel}) MusicButton concentricity violated: outer=${rOuter}, pad=${pad}, inner=${rInner}`
    );
  }
  if (metrics.musicDockRadius) {
    const rOuter = Number.parseFloat(metrics.musicDockRadius);
    const pad = metrics.musicDockPad ?? 8;
    assert(
      rOuter === 16,
      `${path} (${themeLabel}) MusicPlayer dock radius expected 16px, got ${metrics.musicDockRadius}`
    );
    if (metrics.playBaseRadius !== null) {
      assert(
        Math.abs(metrics.playBaseRadius - Math.max(0, rOuter - pad)) <= 0.5,
        `${path} (${themeLabel}) MusicPlayer concentricity violated: outer=${rOuter}, pad=${pad}, playBase=${metrics.playBaseRadius}`
      );
    }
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

function verifyCollapsibleCalloutHeaderStyle() {
  pw("goto", `${BASE_URL}/test/`);

  const check = pwEval(`() => {
    const details = document.querySelector("details:not(.callout)");
    const summary = details ? details.querySelector("summary") : null;
    const callout = document.querySelector('details.callout[data-collapsible="true"]');
    const title = callout ? callout.querySelector(".callout-title") : null;
    const titleText = title ? title.querySelector(".callout-title-text") : null;
    const fold = title ? title.querySelector(".callout-fold-icon") : null;
    if (!details || !summary || !callout || !title || !titleText || !fold) {
      return { missing: true };
    }

    const summaryStyle = getComputedStyle(summary);
    const calloutStyle = getComputedStyle(callout);
    const titleStyle = getComputedStyle(title);
    const titleTextStyle = getComputedStyle(titleText);
    const foldStyle = getComputedStyle(fold);
    const titleRect = title.getBoundingClientRect();
    const foldRect = fold.getBoundingClientRect();

    return {
      missing: false,
      detailsPadding: getComputedStyle(details).padding,
      calloutPadding: calloutStyle.padding,
      summaryPadding: summaryStyle.padding,
      titlePadding: titleStyle.padding,
      summaryWeight: summaryStyle.fontWeight,
      titleWeight: titleTextStyle.fontWeight,
      foldRightGap: Math.round(titleRect.right - foldRect.right),
      foldColor: foldStyle.color,
      expectedFoldColor: summaryStyle.backgroundColor === foldStyle.backgroundColor
        ? foldStyle.color
        : foldStyle.color,
      summaryBg: summaryStyle.backgroundColor,
    };
  }`);

  assert(!check.missing, "Missing details or collapsible callout on /test/");
  assert(
    check.detailsPadding === "0px" && check.calloutPadding === "0px",
    `Expected zero container padding on collapsible callout (${check.calloutPadding}) matching details (${check.detailsPadding})`
  );
  assert(
    check.summaryPadding === check.titlePadding,
    `Expected collapsible callout title padding (${check.titlePadding}) to match details > summary (${check.summaryPadding})`
  );
  assert(
    check.summaryWeight === check.titleWeight,
    `Expected collapsible callout title weight (${check.titleWeight}) to match details > summary (${check.summaryWeight})`
  );
  assert(
    check.foldRightGap >= 14 && check.foldRightGap <= 18,
    `Expected collapsible callout fold icon aligned to right px-4 inset (~16px), got ${check.foldRightGap}px`
  );

  const tintCheck = pwEval(`() => {
    document.documentElement.setAttribute("data-theme", "light");
    const summary = document.querySelector("details:not(.callout) > summary");
    const title = document.querySelector('details.callout[data-collapsible="true"] > .callout-title');
    if (!summary || !title) return { missing: true };
    summary.setAttribute("data-pressed", "true");
    title.setAttribute("data-pressed", "true");
    const summaryPressedBg = getComputedStyle(summary).backgroundColor;
    const titlePressedBg = getComputedStyle(title).backgroundColor;
    summary.removeAttribute("data-pressed");
    title.removeAttribute("data-pressed");
    return { missing: false, summaryPressedBg, titlePressedBg };
  }`);

  assert(!tintCheck.missing, "Missing collapsible header for state-layer check");
  assert(
    tintCheck.summaryPressedBg === tintCheck.titlePressedBg &&
      tintCheck.titlePressedBg !== "rgb(216, 222, 233)" &&
      tintCheck.titlePressedBg !== "rgba(0, 0, 0, 0)",
    `Expected consistent subtle state-layer tint instead of dark nord-4 band (${tintCheck.titlePressedBg} vs ${tintCheck.summaryPressedBg})`
  );

  // Verify open collapsible headers keep constant rounded bottom corners.
  const openCornerCheck = pwEval(`() => {
    const details = document.querySelector("details:not(.callout)");
    const summary = details ? details.querySelector("summary") : null;
    const callout = document.querySelector('details.callout[data-collapsible="true"]');
    const title = callout ? callout.querySelector(".callout-title") : null;
    if (!details || !summary || !callout || !title) return { missing: true };
    const prevDetailsOpen = details.open;
    const prevCalloutOpen = callout.open;
    details.open = true;
    callout.open = true;
    const scs = getComputedStyle(summary);
    const tcs = getComputedStyle(title);
    const result = {
      missing: false,
      summaryBottomLeft: scs.borderBottomLeftRadius,
      summaryBottomRight: scs.borderBottomRightRadius,
      titleBottomLeft: tcs.borderBottomLeftRadius,
      titleBottomRight: tcs.borderBottomRightRadius,
    };
    details.open = prevDetailsOpen;
    callout.open = prevCalloutOpen;
    return result;
  }`);

  assert(!openCornerCheck.missing, "Missing collapsible elements for open corner check");
  assert(
    openCornerCheck.summaryBottomLeft === "16px" &&
      openCornerCheck.summaryBottomRight === "16px",
    `Expected open details > summary bottom corners to stay 16px, got ${openCornerCheck.summaryBottomLeft}/${openCornerCheck.summaryBottomRight}`
  );
  assert(
    openCornerCheck.titleBottomLeft === "12px" &&
      openCornerCheck.titleBottomRight === "12px",
    `Expected open callout title bottom corners to stay 12px, got ${openCornerCheck.titleBottomLeft}/${openCornerCheck.titleBottomRight}`
  );

  // Verify prose link receives tooltip-matching spring press feedback and settles cleanly.
  const linkPressCheck = pwEval(`async () => {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const link = document.querySelector(
      ".app-prose a:not([data-footnote-ref]):not([data-footnote-backref]):not(.heading-link):not(.music-link):not(.music-button)"
    );
    if (!link) return { skipped: true };
    const r = link.getBoundingClientRect();
    link.dispatchEvent(
      new PointerEvent("pointerdown", {
        pointerId: 7,
        button: 0,
        isPrimary: true,
        clientX: r.left + r.width / 2,
        clientY: r.top + r.height / 2,
        bubbles: true,
      })
    );
    await sleep(90);
    const pressedAttr = link.dataset.pressed;
    const pressedScale = getComputedStyle(link).scale;
    document.dispatchEvent(new PointerEvent("pointerup", { pointerId: 7, button: 0, bubbles: true }));
    await sleep(450);
    const restScale = getComputedStyle(link).scale;
    return { skipped: false, pressedAttr, pressedScale, restScale };
  }`);

  if (!linkPressCheck.skipped) {
    assert(
      linkPressCheck.pressedAttr === "true" && linkPressCheck.pressedScale !== "none",
      `Expected prose link press spring feedback, got attr=${linkPressCheck.pressedAttr}, scale=${linkPressCheck.pressedScale}`
    );
    assert(
      linkPressCheck.restScale === "none" || linkPressCheck.restScale === "1",
      `Expected prose link scale to settle cleanly to 1/none, got ${linkPressCheck.restScale}`
    );
  }
}

function verifyResponsiveOverflowAndSafeArea(postPath) {
  const widths = [320, 390, 768, 1024, 1440];
  const targetPath = postPath ?? "/";
  pw("goto", `${BASE_URL}${targetPath}`);

  for (const w of widths) {
    pw("resize", String(w), w < 768 ? "844" : "900");
    const check = pwEval(`() => {
      const overflow = document.documentElement.scrollWidth > window.innerWidth + 1;
      const header = document.querySelector("[data-site-header]");
      const main = document.getElementById("main-content");
      let headerOverlap = false;
      if (header && main && window.scrollY === 0) {
        const hr = header.getBoundingClientRect();
        const mr = main.getBoundingClientRect();
        headerOverlap = mr.top < hr.top - 1;
      }
      return {
        width: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        overflow,
        headerOverlap,
      };
    }`);
    assert(
      !check.overflow,
      `Horizontal overflow on ${targetPath} at ${w}px (${check.scrollWidth} > ${check.width})`
    );
    assert(
      !check.headerOverlap,
      `Header/main collision detected on ${targetPath} at ${w}px`
    );
  }
  pw("resize", "1440", "900");
}

function verifyTooltipConsistencyAndChaos() {
  pw("goto", `${BASE_URL}/test/`);

  const tooltipCheck = pwEval(`async () => {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const triggers = Array.from(document.querySelectorAll("abbr.custom-tooltip"));
    if (triggers.length < 1) return { skipped: true };

    const t1 = triggers[0];
    const t2 = triggers[1] || triggers[0];
    const getTip = tr =>
      tr.id ? document.querySelector(\`m3e-rich-tooltip[for="\${CSS.escape(tr.id)}"]\`) : null;
    const tip1 = getTip(t1);
    const tip2 = getTip(t2);
    if (!tip1) return { skipped: true };

    // Ensure tooltips module is loaded and patched.
    t1.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    await sleep(300);
    if (typeof tip1.show !== "function") {
      return { skipped: true, reason: "tooltip not defined" };
    }

    const openCount = () =>
      Array.from(document.querySelectorAll("m3e-rich-tooltip")).filter(el => el.isOpen).length;

    // 1. Open via show() (simulating hover), then click ONCE -> must begin closing immediately!
    await tip1.show();
    await sleep(220);
    const wasOpenAfterHover = Boolean(tip1.isOpen);
    t1.click();
    await sleep(60);
    const isExitingOnFirstClick = tip1.dataset.exiting === "true" || !tip1.isOpen;

    // 2. Re-hover RIGHT BEFORE exit finishes -> must cancel close and reopen cleanly!
    t1.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    await sleep(420);
    const reopenedAfterMidExitHover = Boolean(tip1.isOpen) && tip1.dataset.exiting !== "true";

    // 3. Rapid A -> B -> A switching must maintain at most 1 open tooltip.
    let maxOpenDuringChaos = 0;
    for (const target of [t2, t1, t2, t1]) {
      const tip = getTip(target);
      if (tip) void tip.show();
      await sleep(35);
      maxOpenDuringChaos = Math.max(maxOpenDuringChaos, openCount());
    }
    await sleep(250);

    // 4. Click outside & verify zero orphaned popovers after chaos.
    document.body.click();
    await sleep(450);

    // 5. Press-and-hold interrupted by scroll must leave zero stuck scale !== 1.
    const r = t1.getBoundingClientRect();
    t1.dispatchEvent(
      new PointerEvent("pointerdown", {
        pointerId: 9,
        button: 0,
        isPrimary: true,
        clientX: r.left + r.width / 2,
        clientY: r.top + r.height / 2,
        bubbles: true,
      })
    );
    await sleep(40);
    window.dispatchEvent(new Event("scroll"));
    await sleep(480);

    const orphanedPopovers = Array.from(
      document.querySelectorAll("m3e-rich-tooltip")
    ).filter(el => el.isOpen || el.dataset.exiting === "true").length;
    const stuckScales = Array.from(document.querySelectorAll("[data-pressed]")).length;
    const t1RestScale = getComputedStyle(t1).scale;

    return {
      skipped: false,
      wasOpenAfterHover,
      isExitingOnFirstClick,
      reopenedAfterMidExitHover,
      maxOpenDuringChaos,
      orphanedPopovers,
      stuckScales,
      t1RestScale,
    };
  }`);

  if (!tooltipCheck.skipped) {
    assert(
      tooltipCheck.wasOpenAfterHover && tooltipCheck.isExitingOnFirstClick,
      `Expected hover-opened tooltip to close on FIRST click, got open=${tooltipCheck.wasOpenAfterHover}, exiting=${tooltipCheck.isExitingOnFirstClick}`
    );
    assert(
      tooltipCheck.reopenedAfterMidExitHover,
      "Expected tooltip re-hovered mid-exit to reopen cleanly"
    );
    assert(
      tooltipCheck.maxOpenDuringChaos <= 1,
      `Single-active-tooltip invariant violated during rapid switch: maxOpen=${tooltipCheck.maxOpenDuringChaos}`
    );
    assert(
      tooltipCheck.orphanedPopovers === 0 &&
        tooltipCheck.stuckScales === 0 &&
        (tooltipCheck.t1RestScale === "none" || tooltipCheck.t1RestScale === "1"),
      `Stuck state after chaos interaction: orphaned=${tooltipCheck.orphanedPopovers}, pressed=${tooltipCheck.stuckScales}, scale=${tooltipCheck.t1RestScale}`
    );
  }
}

function verifySqueezeMorphAndRubberBand(postPath) {
  pw("resize", "1440", "900");
  pw("goto", `${BASE_URL}/`);

  const squeezeCheck = pwEval(`async () => {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const items = Array.from(
      document.querySelectorAll("#menu-items m3e-button.nav-pill-btn")
    ).filter(el => el.getBoundingClientRect().width > 0);
    if (items.length < 3) return { skipped: true };

    const active = items[1];
    const left = items[0];
    const right = items[2];
    const rect = active.getBoundingClientRect();
    active.dispatchEvent(
      new PointerEvent("pointerdown", {
        pointerId: 1,
        button: 0,
        isPrimary: true,
        clientX: rect.left + rect.width / 2,
        clientY: rect.top + rect.height / 2,
        bubbles: true,
      })
    );
    await sleep(160);
    const activeTf = getComputedStyle(active).transform;
    const leftTf = getComputedStyle(left).transform;
    const rightTf = getComputedStyle(right).transform;
    document.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, button: 0, bubbles: true }));
    await sleep(600);
    const restActive = getComputedStyle(active).transform;
    const restLeft = getComputedStyle(left).transform;
    return { skipped: false, activeTf, leftTf, rightTf, restActive, restLeft };
  }`);

  if (!squeezeCheck.skipped) {
    assert(
      squeezeCheck.activeTf.startsWith("matrix(") &&
        squeezeCheck.leftTf.startsWith("matrix(") &&
        squeezeCheck.rightTf.startsWith("matrix("),
      `Expected WAAPI squeeze transforms across active and neighbor nav buttons, got active=${squeezeCheck.activeTf}, left=${squeezeCheck.leftTf}, right=${squeezeCheck.rightTf}`
    );
    assert(
      squeezeCheck.restActive === "none" && squeezeCheck.restLeft === "none",
      `Expected squeeze group to spring back to rest cleanly, got active=${squeezeCheck.restActive}, left=${squeezeCheck.restLeft}`
    );
  }

  const rubberCheck = pwEval(`async () => {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    await sleep(450);
    const total = document.documentElement.scrollHeight - window.innerHeight;
    if (total < 600) return { skipped: true };
    const card = Array.from(
      document.querySelectorAll("li.stagger-item:has(> m3e-card.post-card)")
    ).find(el => {
      const r = el.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= window.innerHeight;
    });
    if (!card) return { skipped: true };

    for (let i = 1; i <= 4; i++) {
      window.scrollTo({ top: i * 160, behavior: "instant" });
      await sleep(16);
    }
    await sleep(20);
    const activeTf = card.style.transform || getComputedStyle(card).transform;
    await sleep(480);
    const restTf = getComputedStyle(card).transform;
    window.scrollTo({ top: 0, behavior: "instant" });
    return { skipped: false, activeTf, restTf };
  }`);

  if (!rubberCheck.skipped) {
    assert(
      rubberCheck.activeTf.includes("scale3d(") || rubberCheck.activeTf.startsWith("matrix("),
      `Expected micro vertical rubber-band transform during fast scroll, got ${rubberCheck.activeTf}`
    );
    assert(
      rubberCheck.restTf === "none" || rubberCheck.restTf === "matrix(1, 0, 0, 1, 0, 0)",
      `Expected card rubber-band to settle cleanly to 1.0, got ${rubberCheck.restTf}`
    );
  }

  if (postPath) {
    pw("goto", `${BASE_URL}${postPath}`);
    const morphCheck = pwEval(`async () => {
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      const btn = document.querySelector("m3e-card.music-button[data-music-state]");
      const orb = btn ? btn.querySelector(".music-button-orb") : null;
      const shape = btn ? btn.querySelector(".music-orb-shape") : null;
      const player = document.getElementById("music-player");
      const playBtn = document.getElementById("music-play");
      if (!btn || !orb || !shape || !player || !playBtn) return { missing: true };

      btn.dataset.musicState = "playing";
      player.dataset.open = "true";
      player.dataset.state = "playing";
      await sleep(500);

      const shapeClip = getComputedStyle(shape).clipPath;
      const orbRadius = getComputedStyle(orb).borderTopLeftRadius;
      const shapeSpinning = shape.getAnimations().length > 0;
      const playBase = playBtn.shadowRoot ? playBtn.shadowRoot.querySelector(".base") : null;
      const playWrapper = playBtn.shadowRoot ? playBtn.shadowRoot.querySelector(".wrapper") : null;
      const playClip = playBase ? getComputedStyle(playBase).clipPath : "";
      const wrapperCounterSpin = playWrapper ? playWrapper.getAnimations().length > 0 : false;

      // Rapid track-switch states must keep #music-play .base border-radius locked at 8px.
      const baseRadii = [];
      for (const nextState of ["loading", "paused", "playing", "loading", "idle"]) {
        player.dataset.state = nextState;
        await sleep(45);
        if (playBase) baseRadii.push(getComputedStyle(playBase).borderTopLeftRadius);
      }
      btn.dataset.musicState = "idle";
      await sleep(600);
      const restShapeClip = getComputedStyle(shape).clipPath;
      const restPlayClip = playBase ? getComputedStyle(playBase).clipPath : "";

      return {
        missing: false,
        shapeClip,
        orbRadius,
        shapeSpinning,
        playClip,
        wrapperCounterSpin,
        baseRadii,
        restShapeClip,
        restPlayClip,
      };
    }`);

    assert(!morphCheck.missing, "Expected MusicButton and MusicPlayer on post page");
    assert(
      morphCheck.shapeClip.startsWith("polygon(") && morphCheck.shapeSpinning,
      `Expected .music-orb-shape Cookie_8 polygon & spin while playing, got clip=${morphCheck.shapeClip}, spinning=${morphCheck.shapeSpinning}`
    );
    assert(
      morphCheck.orbRadius === "12px",
      `Expected .music-button-orb concentric radius to remain 12px, got ${morphCheck.orbRadius}`
    );
    assert(
      morphCheck.playClip.startsWith("polygon(") && morphCheck.wrapperCounterSpin,
      `Expected #music-play Cookie_8 morph & upright wrapper counter-spin, got clip=${morphCheck.playClip}, counter=${morphCheck.wrapperCounterSpin}`
    );
    assert(
      morphCheck.baseRadii.every(r => r === "8px"),
      `Expected #music-play .base border-radius locked to 8px across rapid track switches, got ${JSON.stringify(morphCheck.baseRadii)}`
    );
    assert(
      morphCheck.restShapeClip === "none" && morphCheck.restPlayClip === "none",
      `Expected clip-path to clear back to rounded square at rest, got orb=${morphCheck.restShapeClip}, play=${morphCheck.restPlayClip}`
    );
  }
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
    verifyCollapsibleCalloutHeaderStyle();
    verifyResponsiveOverflowAndSafeArea(postPath);
    verifyTooltipConsistencyAndChaos();
    verifySqueezeMorphAndRubberBand(postPath);

    if (postPath) {
      verifyScrollProgressAndBottomPulse(postPath);
      verifyMagneticFab(postPath);
    }

    const consoleOut = pw("console");
    const realErrors = consoleOut
      .split("\n")
      .filter(
        line =>
          (/\berror\b/i.test(line) || /\[DbC:/i.test(line)) &&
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
