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
      ? Number.parseFloat(
          getComputedStyle(
            musicBtn.querySelector(".music-button-content") || musicBtn
          ).paddingTop
        )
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

function verifyScrollProgressAndBottomPulse() {
  pw("goto", `${BASE_URL}/test/`);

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

    const pulseEl = document.getElementById("bottom-pulse");
    const footerEl = document.querySelector("footer");

    // 1. Clicking a footnote reference & jumping near bottom must NEVER trigger #bottom-pulse.
    const refLink = document.querySelector('a[data-footnote-ref]');
    if (refLink) refLink.click();
    window.scrollTo({ top: total, behavior: "instant" });
    await sleep(60);
    const footnoteJumpAnims = pulseEl ? pulseEl.getAnimations({ subtree: true }).length : -1;

    // 2. Clicking footnote backref must highlight BOTH badge and line, and swap cleanly.
    const backrefs = Array.from(document.querySelectorAll('a[data-footnote-backref]'));
    let backref1Active = false;
    let backref1CleanedOnSwap = false;
    let backref2Active = false;
    if (backrefs.length >= 2) {
      backrefs[0].click();
      await sleep(30);
      const id1 = decodeURIComponent(backrefs[0].hash.slice(1));
      const badge1 = document.getElementById(id1);
      const line1 = badge1 ? badge1.closest("p, li, blockquote") : null;
      backref1Active =
        badge1?.dataset.returnFlash === "true" &&
        line1?.dataset.footnoteReturnFlash === "true";

      backrefs[1].click();
      await sleep(30);
      const id2 = decodeURIComponent(backrefs[1].hash.slice(1));
      const badge2 = document.getElementById(id2);
      const line2 = badge2 ? badge2.closest("p, li, blockquote") : null;
      backref1CleanedOnSwap =
        badge1?.dataset.returnFlash !== "true" &&
        line1?.dataset.footnoteReturnFlash !== "true";
      backref2Active =
        badge2?.dataset.returnFlash === "true" &&
        line2?.dataset.footnoteReturnFlash === "true";
    }

    // 3. Re-arm with manual wheel intent, then creep slowly (< 0.4 px/ms) to total - 2.
    window.scrollTo({ top: Math.max(0, total - 140), behavior: "instant" });
    await sleep(300);
    window.dispatchEvent(new WheelEvent("wheel", { deltaY: 120 }));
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
    const slowAnims = pulseEl ? pulseEl.getAnimations({ subtree: true }).length : -1;

    // 4. Bounce < 100px (60px up then rapid manual back) must remain latched and NOT fire.
    window.scrollTo({ top: Math.max(0, total - 60), behavior: "instant" });
    await sleep(40);
    window.dispatchEvent(new WheelEvent("wheel", { deltaY: 120 }));
    window.scrollTo({ top: total - 40, behavior: "instant" });
    await sleep(24);
    window.scrollTo({ top: total, behavior: "instant" });
    await sleep(45);
    const bounceAnims = pulseEl ? pulseEl.getAnimations({ subtree: true }).length : -1;

    // 5. Re-arm >= 120px up, wait to reset, then manual scroll at ~1.5 px/ms (< 2.4 gate).
    window.scrollTo({ top: Math.max(0, total - 220), behavior: "instant" });
    await sleep(300);
    window.dispatchEvent(new WheelEvent("wheel", { deltaY: 120 }));
    for (let i = 1; i <= 5; i++) {
      window.scrollTo({
        top: Math.round(total - 220 + i * 44),
        behavior: "instant",
      });
      await sleep(30);
    }
    await sleep(45);
    const mediumAnims = pulseEl ? pulseEl.getAnimations({ subtree: true }).length : -1;

    // 6. Re-arm >= 420px up, wait to reset, then fast MANUAL flick down (>= 2.4 px/ms).
    const raf = () => new Promise(r => requestAnimationFrame(r));
    const waitScroll = (targetY, timeoutMs = 400) =>
      new Promise(resolve => {
        if (Math.abs(scroller.scrollTop - targetY) <= 1) {
          resolve(true);
          return;
        }
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          window.removeEventListener("scroll", onEv);
          resolve(true);
        };
        const onEv = () => {
          if (Math.abs(scroller.scrollTop - targetY) <= 1) finish();
        };
        const timer = setTimeout(finish, timeoutMs);
        window.addEventListener("scroll", onEv, { passive: true });
      });
    const scrollStep = async (y, pauseMs = 0) => {
      const targetY = Math.max(0, y);
      const pending = waitScroll(targetY);
      window.scrollTo({ top: targetY, behavior: "instant" });
      await pending;
      if (pauseMs > 0) await sleep(pauseMs);
    };

    let fastAnimCount = 0;
    let footerRippleAnims = 0;
    let peakStepVelocity = 0;
    const origAnimate = Element.prototype.animate;
    let spyPulseAnims = 0;
    let spyFooterAnims = 0;
    Element.prototype.animate = function (...args) {
      if (this === pulseEl) spyPulseAnims += 1;
      if (this === footerEl) spyFooterAnims += 1;
      return origAnimate.apply(this, args);
    };
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        spyPulseAnims = 0;
        spyFooterAnims = 0;
        await scrollStep(total - 420, 300);
        await raf();
        window.dispatchEvent(new WheelEvent("wheel", { deltaY: 180 }));
        const t0 = performance.now();
        await scrollStep(total - 400, 12);
        const t1 = performance.now();
        await scrollStep(total - 200, 12);
        const t2 = performance.now();
        await scrollStep(total, 0);
        const t3 = performance.now();
        const v1 = 200 / Math.max(1, t2 - t1);
        const v2 = 200 / Math.max(1, t3 - t2);
        peakStepVelocity = Math.max(v1, v2, 20 / Math.max(1, t1 - t0));
        await raf();
        await raf();
        await sleep(50);

        const fastAnims = pulseEl ? pulseEl.getAnimations({ subtree: true }) : [];
        fastAnimCount = Math.max(fastAnims.length, spyPulseAnims);
        footerRippleAnims = Math.max(
          footerEl ? footerEl.getAnimations().length : 0,
          spyFooterAnims
        );
        for (const anim of fastAnims) anim.cancel();
        if (fastAnimCount >= 3 && footerRippleAnims > 0) break;
        if (Math.max(v1, v2) >= 2.6) break;
      }
    } finally {
      Element.prototype.animate = origAnimate;
    }

    const pulseZIndex = pulseEl ? getComputedStyle(pulseEl).zIndex : null;
    const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: "instant" });

    return {
      skipped: false,
      midProgress: Number.parseFloat(midProgress || "0"),
      midTransform,
      midOrigin,
      endProgress,
      isComplete,
      footnoteJumpAnims,
      backref1Active,
      backref1CleanedOnSwap,
      backref2Active,
      slowAnims,
      bounceAnims,
      mediumAnims,
      fastAnimCount,
      footerRippleAnims,
      pulseZIndex,
      prefersReduced,
      peakStepVelocity: Number(peakStepVelocity.toFixed(2)),
    };
  }`);

  assert(
    !progressCheck.skipped,
    "Expected /test/ page to be tall enough to exercise scroll progress & bottom pulse"
  );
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
    progressCheck.footnoteJumpAnims === 0,
    `Expected footnote/programmatic jump to bottom NOT to trigger #bottom-pulse, got ${progressCheck.footnoteJumpAnims}`
  );
  assert(
    progressCheck.backref1Active &&
      progressCheck.backref1CleanedOnSwap &&
      progressCheck.backref2Active,
    `Expected footnote backref return flash on badge & line with clean swap, got active1=${progressCheck.backref1Active}, cleaned=${progressCheck.backref1CleanedOnSwap}, active2=${progressCheck.backref2Active}`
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
    progressCheck.fastAnimCount >= 3 &&
      progressCheck.footerRippleAnims > 0 &&
      progressCheck.pulseZIndex === "-1",
    `Expected fast manual arrival to run aura + dual shockwave rings + footer physical ripple on z-index:-1, got pulseAnims=${progressCheck.fastAnimCount}, footerAnims=${progressCheck.footerRippleAnims}, z=${progressCheck.pulseZIndex}, reduced=${progressCheck.prefersReduced}, v=${progressCheck.peakStepVelocity}`
  );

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
    window.dispatchEvent(new WheelEvent("wheel", { deltaY: 120 }));
    window.scrollTo({ top: Math.max(0, total - 120), behavior: "instant" });
    await sleep(24);
    window.scrollTo({ top: total, behavior: "instant" });
    await sleep(50);
    const pulseEl = document.getElementById("bottom-pulse");
    return {
      checked: true,
      total,
      animCount: pulseEl ? pulseEl.getAnimations({ subtree: true }).length : 0,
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
    await sleep(75);
    const isExitingOnFirstClick = tip1.dataset.exiting === "true" || !tip1.isOpen;

    // 2. Re-hover RIGHT BEFORE exit finishes -> must reverse synchronously with ZERO opacity/popover drop!
    const base1 = tip1.shadowRoot ? tip1.shadowRoot.querySelector(".base") : null;
    const samples = [];
    let sampling = true;
    const sampleFrame = () => {
      if (!sampling) return;
      if (base1) {
        samples.push({
          open: base1.matches(":popover-open"),
          opacity: Number.parseFloat(getComputedStyle(base1).opacity || "0"),
        });
      }
      requestAnimationFrame(sampleFrame);
    };
    requestAnimationFrame(sampleFrame);
    t1.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    await sleep(420);
    sampling = false;
    const minReopenOpacity =
      samples.length > 0 ? Math.min(...samples.map(s => s.opacity)) : 0;
    const droppedPopover = samples.some(s => !s.open);
    const reopenedAfterMidExitHover =
      Boolean(tip1.isOpen) && tip1.dataset.exiting !== "true";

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
      minReopenOpacity,
      droppedPopover,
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
      tooltipCheck.reopenedAfterMidExitHover &&
        !tooltipCheck.droppedPopover &&
        tooltipCheck.minReopenOpacity > 0.08,
      `Expected tooltip close-cancel to stay open without flicker (open=${tooltipCheck.reopenedAfterMidExitHover}, dropped=${tooltipCheck.droppedPopover}, minOpacity=${tooltipCheck.minReopenOpacity})`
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
    // Navigate via ClientRouter from Home to Post (no full reload) to guard View-Transition observers.
    pw("goto", `${BASE_URL}/`);
    const navDone = pwEval(`async () => {
      const link = document.querySelector(\`a[href="\${${JSON.stringify(postPath)}}"], a[href*="/posts/"]\`);
      if (!link) return { navigated: false };
      const done = new Promise(resolve => {
        document.addEventListener("astro:page-load", () => resolve(true), { once: true });
        setTimeout(() => resolve(false), 3000);
      });
      link.click();
      const loaded = await done;
      return { navigated: loaded, pathname: location.pathname };
    }`);
    assert(
      navDone.navigated && navDone.pathname.includes("/posts/"),
      `Expected ClientRouter navigation to post page, got ${JSON.stringify(navDone)}`
    );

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
      `Expected .music-orb-shape Cookie_8 polygon & spin while playing after SPA navigation, got clip=${morphCheck.shapeClip}, spinning=${morphCheck.shapeSpinning}`
    );
    assert(
      morphCheck.orbRadius === "12px",
      `Expected .music-button-orb concentric radius to remain 12px, got ${morphCheck.orbRadius}`
    );
    assert(
      morphCheck.playClip.startsWith("polygon(") && morphCheck.wrapperCounterSpin,
      `Expected #music-play Cookie_8 morph & upright wrapper counter-spin after SPA navigation, got clip=${morphCheck.playClip}, counter=${morphCheck.wrapperCounterSpin}`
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

function verifyLinkButtonParity() {
  pw("resize", "1440", "900");
  pw("goto", `${BASE_URL}/`);
  const homeIcons = pwEval(`() => {
    const heroButtons = Array.from(document.querySelectorAll(".m3-card-hero m3e-button"));
    return heroButtons.map(btn => {
      const slotEl = btn.shadowRoot
        ? btn.shadowRoot.querySelector('slot[name="trailing-icon"]')
        : null;
      const assigned = slotEl ? slotEl.assignedElements({ flatten: true }) : [];
      const svg = assigned.flatMap(el => (el.matches("svg") ? [el] : Array.from(el.querySelectorAll("svg"))))[0];
      const rect = svg ? svg.getBoundingClientRect() : null;
      return {
        text: (btn.textContent || "").trim(),
        assignedCount: assigned.length,
        svgWidth: rect ? rect.width : 0,
        svgHeight: rect ? rect.height : 0,
      };
    });
  }`);
  assert(
    Array.isArray(homeIcons) &&
      homeIcons.length >= 2 &&
      homeIcons.every(b => b.assignedCount > 0 && b.svgWidth > 0 && b.svgHeight > 0),
    `Expected Home hero LinkButtons to render visible trailing-icon SVGs, got ${JSON.stringify(homeIcons)}`
  );

  pw("goto", `${BASE_URL}/thanks/`);
  const thanksCheck = pwEval(`() => {
    const astroPaperBtn = Array.from(document.querySelectorAll("m3e-button"))
      .find(el => (el.getAttribute("href") || "").includes("astro-paper"));
    const bareAstroPaperAnchor = Array.from(document.querySelectorAll("main a"))
      .find(el => (el.getAttribute("href") || "").includes("astro-paper"));
    const navPill = document.querySelector("#menu-items m3e-button.nav-pill-btn");
    const creditCtas = Array.from(document.querySelectorAll("main m3e-button"))
      .filter(el => el.querySelector('[slot="trailing-icon"]'));
    const creditIconMetrics = creditCtas.map(btn => {
      const slotEl = btn.shadowRoot
        ? btn.shadowRoot.querySelector('slot[name="trailing-icon"]')
        : null;
      const assigned = slotEl ? slotEl.assignedElements({ flatten: true }) : [];
      const svg = assigned.flatMap(el => (el.matches("svg") ? [el] : Array.from(el.querySelectorAll("svg"))))[0];
      const rect = svg ? svg.getBoundingClientRect() : null;
      return {
        href: btn.getAttribute("href"),
        assignedCount: assigned.length,
        svgWidth: rect ? rect.width : 0,
        svgHeight: rect ? rect.height : 0,
      };
    });
    return {
      hasAstroPaperBtn: Boolean(astroPaperBtn),
      hasBareAstroPaperAnchor: Boolean(bareAstroPaperAnchor),
      navPillHeight: navPill ? Math.round(navPill.getBoundingClientRect().height) : 0,
      creditIconMetrics,
    };
  }`);
  assert(
    thanksCheck.hasAstroPaperBtn && !thanksCheck.hasBareAstroPaperAnchor,
    `Expected AstroPaper subCredit on /thanks/ to render via <LinkButton> / <m3e-button>, got ${JSON.stringify(thanksCheck)}`
  );
  assert(
    thanksCheck.creditIconMetrics.length >= 2 &&
      thanksCheck.creditIconMetrics.every(
        m => m.assignedCount > 0 && m.svgWidth > 0 && m.svgHeight > 0
      ),
    `Expected credit & CTA LinkButtons on /thanks/ to render visible trailing-icon SVGs, got ${JSON.stringify(thanksCheck.creditIconMetrics)}`
  );
  assert(
    thanksCheck.navPillHeight === 36,
    `Expected desktop Header nav pill height 36px (:global(.nav-pill-btn) tokens), got ${thanksCheck.navPillHeight}px`
  );
}

function verifySuperHoverScrollAndToc(postPath) {
  pw("resize", "1440", "900");
  pw("goto", `${BASE_URL}/`);

  const firstCardBox = pwEval(`() => {
    const cards = Array.from(document.querySelectorAll("m3e-card.post-card"));
    if (cards.length < 2) return null;
    const r = cards[0].getBoundingClientRect();
    const r1 = cards[1].getBoundingClientRect();
    return {
      ready: document.documentElement.dataset.superHoverReady === "true",
      cx: Math.round(r.left + r.width / 2),
      cy: Math.round(r.top + Math.min(r.height / 2, 48)),
      stepY: Math.max(40, Math.round(r1.top + 36 - (r.top + Math.min(r.height / 2, 48)))),
    };
  }`);

  if (firstCardBox) {
    assert(
      firstCardBox.ready,
      "Expected data-super-hover-ready='true' on desktop fine-pointer home page"
    );
    pw("mousemove", String(firstCardBox.cx), String(firstCardBox.cy));
    const initialHover = pwEval(`async () => {
      await new Promise(r => setTimeout(r, 80));
      const cards = Array.from(document.querySelectorAll("m3e-card.post-card"));
      const activeIdx = cards.findIndex(c => c.hasAttribute("data-super-hover-active"));
      const activeCount = cards.filter(c => c.hasAttribute("data-super-hover-active")).length;
      return { activeIdx, activeCount };
    }`);
    assert(
      initialHover.activeIdx === 0 && initialHover.activeCount === 1,
      `Expected super-hover to mark card 0 active before scroll, got ${JSON.stringify(initialHover)}`
    );

    pw("mousewheel", "0", String(firstCardBox.stepY));
    const scrolledHover = pwEval(`async () => {
      await new Promise(r => setTimeout(r, 140));
      const cards = Array.from(document.querySelectorAll("m3e-card.post-card"));
      const activeIdx = cards.findIndex(c => c.hasAttribute("data-super-hover-active"));
      const activeCount = cards.filter(c => c.hasAttribute("data-super-hover-active")).length;
      return { activeIdx, activeCount, scrollY: window.scrollY };
    }`);
    assert(
      scrolledHover.activeCount <= 1 && scrolledHover.activeIdx >= 1,
      `Expected stationary mouse + wheel scroll to shift active card cleanly, got ${JSON.stringify(scrolledHover)}`
    );
  }

  if (postPath) {
    pw("goto", `${BASE_URL}${postPath}`);
    const tocTarget = pwEval(`() => {
      const link = document.querySelector("[data-toc-nav] a");
      if (!link) return null;
      const r = link.getBoundingClientRect();
      return r.width > 0 ? { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } : null;
    }`);
    if (tocTarget) {
      pw("mousemove", String(tocTarget.x), String(tocTarget.y));
      const tocActive = pwEval(`async () => {
        await new Promise(r => setTimeout(r, 60));
        return Boolean(document.querySelector("[data-toc-nav] a[data-super-hover-active]"));
      }`);
      assert(tocActive, "Expected super-hover to activate hovered [data-toc-nav] link");
    }
  }
}

function verifyParallaxImagesAndLightbox(skipScreenshots) {
  pw("resize", "1440", "900");
  pw("goto", `${BASE_URL}/about/`);

  const aboutParallax = pwEval(`async () => {
    const el = document.querySelector("img-auto-parallax");
    if (!el) return { missing: true };
    const deadline = Date.now() + 4500;
    while (Date.now() < deadline) {
      if (
        (el.dataset.state === "ready" ||
          el.dataset.state === "unsupported" ||
          el.dataset.state === "error") &&
        !el.closest(".image-skeleton-wrap")
      ) {
        break;
      }
      await new Promise(r => setTimeout(r, 80));
    }
    const r = el.getBoundingClientRect();
    const musicWrap = el.nextElementSibling;
    const musicGap = musicWrap
      ? Math.round(musicWrap.getBoundingClientRect().top - r.bottom)
      : null;
    const fallbackImg = el.shadowRoot ? el.shadowRoot.querySelector('img[part="img"]') : null;
    const posterImg = el.querySelector('img[data-parallax-poster]');
    return {
      missing: false,
      state: el.dataset.state,
      stats: el.stats || null,
      transparentAttr: el.dataset.parallaxTransparent || null,
      hasSrcDepth: Boolean(el.getAttribute("src-depth")),
      hasPoster: Boolean(posterImg),
      posterHasRole: Boolean(posterImg?.hasAttribute("role")),
      hasDepthPreload: Boolean(el.querySelector('link[rel="preload"][crossorigin="anonymous"]')),
      stuckInSkeleton: Boolean(el.closest(".image-skeleton-wrap")),
      hasRoleButton: el.getAttribute("role") === "button",
      width: Math.round(r.width),
      height: Math.round(r.height),
      musicGap,
      cx: Math.round(r.left + r.width / 2),
      cy: Math.round(r.top + r.height / 2),
      fallbackOpacity: fallbackImg ? Number.parseFloat(getComputedStyle(fallbackImg).opacity || "1") : null,
    };
  }`);

  assert(!aboutParallax.missing, "Expected img-auto-parallax on /about/ mascot image");
  assert(aboutParallax.hasSrcDepth, "Expected precomputed src-depth on /about/ mascot");
  assert(
    aboutParallax.hasPoster &&
      !aboutParallax.posterHasRole &&
      aboutParallax.hasDepthPreload &&
      !aboutParallax.stuckInSkeleton,
    `Expected parallax poster (no lightbox role), depth preload, and unwrapped skeleton, got ${JSON.stringify(aboutParallax)}`
  );
  assert(aboutParallax.transparentAttr === "true", "Expected data-parallax-transparent='true' on mascot");
  assert(aboutParallax.hasRoleButton, "Expected Lightbox to mark img-auto-parallax with role='button'");
  assert(
    aboutParallax.width === 480 && aboutParallax.height === 480,
    `Expected /about/ mascot to honor width=480 height=480, got ${aboutParallax.width}x${aboutParallax.height}`
  );
  assert(
    aboutParallax.musicGap !== null && aboutParallax.musicGap >= 24,
    `Expected vertical spacing >= 24px between /about/ mascot and MusicButton, got ${aboutParallax.musicGap}px`
  );
  assert(
    aboutParallax.state === "ready" || aboutParallax.state === "unsupported",
    `Expected /about/ parallax to initialize cleanly, got state=${aboutParallax.state}`
  );
  if (aboutParallax.state === "ready") {
    assert(
      aboutParallax.stats?.depthSource === "precompiled" &&
        (aboutParallax.stats?.renderer === "webgl" || aboutParallax.stats?.renderer === "webgpu"),
      `Expected precompiled WebGL/WebGPU stats on /about/, got ${JSON.stringify(aboutParallax.stats)}`
    );
    pw("mousemove", String(aboutParallax.cx + 40), String(aboutParallax.cy - 20));
    const afterReady = pwEval(`async () => {
      await new Promise(r => setTimeout(r, 520));
      const el = document.querySelector("img-auto-parallax");
      const fallbackImg = el?.shadowRoot?.querySelector('img[part="img"]');
      return {
        active: el?.hasAttribute("data-active"),
        xVar: el ? el.style.getPropertyValue("--img-auto-parallax-x") : "",
        fallbackOpacity: fallbackImg ? Number.parseFloat(getComputedStyle(fallbackImg).opacity || "1") : 1,
      };
    }`);
    assert(
      afterReady.fallbackOpacity <= 0.05,
      `Expected ready ::part(img) opacity to fade to 0 preventing cutout ghosting, got ${afterReady.fallbackOpacity}`
    );
  }

  if (!skipScreenshots) {
    for (const theme of ["light", "dark"]) {
      pwEval(`() => {
        document.documentElement.setAttribute("data-theme", ${JSON.stringify(theme)});
      }`);
      pw("screenshot", `--filename=${OUT_DIR}/verify-about-${theme}.png`);
    }
    pwEval(`() => { document.documentElement.setAttribute("data-theme", "light"); }`);
  }

  // Test Lightbox open & close on img-auto-parallax.
  pw("click", "img-auto-parallax");
  const lightboxCheck = pwEval(`async () => {
    await new Promise(r => setTimeout(r, 420));
    const dialog = document.querySelector(".lightbox-dialog");
    const img = dialog ? dialog.querySelector(".lightbox-image") : null;
    const rect = img ? img.getBoundingClientRect() : null;
    return {
      opened: dialog?.getAttribute("data-open") === "true",
      src: img ? img.getAttribute("src") : null,
      width: rect ? Math.round(rect.width) : 0,
      height: rect ? Math.round(rect.height) : 0,
    };
  }`);
  assert(
    lightboxCheck.opened && lightboxCheck.width > 100 && lightboxCheck.height > 100,
    `Expected Lightbox FLIP open on img-auto-parallax click, got ${JSON.stringify(lightboxCheck)}`
  );
  if (!skipScreenshots) {
    pw("screenshot", `--filename=${OUT_DIR}/verify-lightbox-light.png`);
  }
  pw("press", "Escape");
  const lightboxClosed = pwEval(`async () => {
    await new Promise(r => setTimeout(r, 420));
    return document.querySelectorAll(".lightbox-dialog").length;
  }`);
  assert(lightboxClosed === 0, "Expected Escape to close img-auto-parallax Lightbox cleanly");

  // Verify reduced motion disables img-auto-parallax.
  pw("set-reduced-motion", "reduce");
  pw("goto", `${BASE_URL}/about/`);
  const reducedCheck = pwEval(`async () => {
    await new Promise(r => setTimeout(r, 120));
    const el = document.querySelector("img-auto-parallax");
    return { disabled: Boolean(el?.disabled), state: el?.dataset.state };
  }`);
  pw("clear-reduced-motion");
  assert(
    reducedCheck.disabled && reducedCheck.state === "static",
    `Expected prefers-reduced-motion to disable img-auto-parallax, got ${JSON.stringify(reducedCheck)}`
  );

  // Verify post hero parallax & mobile sizing.
  pw("goto", `${BASE_URL}/posts/difficulty-level-in-games/`);
  const postHero = pwEval(`async () => {
    const el = document.querySelector("img-auto-parallax");
    if (!el) return { missing: true };
    const deadline = Date.now() + 3500;
    while (Date.now() < deadline) {
      if (el.dataset.state === "ready" || el.dataset.state === "unsupported" || el.dataset.state === "error") {
        break;
      }
      await new Promise(r => setTimeout(r, 80));
    }
    const r = el.getBoundingClientRect();
    const musicWrap = el.nextElementSibling;
    const musicGap = musicWrap
      ? Math.round(musicWrap.getBoundingClientRect().top - r.bottom)
      : null;
    return {
      missing: false,
      hasSrcDepth: Boolean(el.getAttribute("src-depth")),
      width: Math.round(r.width),
      height: Math.round(r.height),
      musicGap,
      state: el.dataset.state,
    };
  }`);
  assert(
    !postHero.missing &&
      postHero.hasSrcDepth &&
      postHero.width > 300 &&
      postHero.height > 200 &&
      postHero.musicGap !== null &&
      postHero.musicGap >= 24,
    `Expected post hero img-auto-parallax with depth map and >=24px gap before MusicButton, got ${JSON.stringify(postHero)}`
  );
  if (!skipScreenshots) {
    pw("screenshot", `--filename=${OUT_DIR}/verify-post-parallax-light.png`);
  }

  pw("resize", "320", "700");
  const mobilePost = pwEval(`() => {
    const el = document.querySelector("img-auto-parallax");
    const r = el ? el.getBoundingClientRect() : null;
    return {
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      width: r ? Math.round(r.width) : 0,
      height: r ? Math.round(r.height) : 0,
    };
  }`);
  pw("resize", "1440", "900");
  assert(
    !mobilePost.overflow && mobilePost.width > 200 && mobilePost.width <= 320 && mobilePost.height > 120,
    `Expected responsive img-auto-parallax sizing at 320px, got ${JSON.stringify(mobilePost)}`
  );

  // Verify /test/ preserves animated pingu <img>, skeleton previews, and skips linked lightbox.
  pw("goto", `${BASE_URL}/test/`);
  const testMediaCheck = pwEval(`() => {
    const pinguImgs = Array.from(document.querySelectorAll("img[src*='pingu']"));
    const parallaxCount = document.querySelectorAll("img-auto-parallax").length;
    const skeletonLoading = document.querySelector('[data-skeleton-preview="loading"]');
    const skeletonError = document.querySelector('[data-skeleton-preview="error"]');
    const linkedImg = document.querySelector('a[href="#images--lightbox"] img');
    const linkedRect = linkedImg?.closest(".image-skeleton-wrap")?.getBoundingClientRect() || linkedImg?.getBoundingClientRect();
    if (linkedImg) linkedImg.click();
    return {
      pinguCount: pinguImgs.length,
      parallaxCount,
      hasSkeletonLoading: Boolean(skeletonLoading?.closest(".image-skeleton-wrap")),
      hasSkeletonError: Boolean(skeletonError?.closest(".image-skeleton-wrap")),
      linkedWidth: linkedRect ? Math.round(linkedRect.width) : 0,
      linkedHeight: linkedRect ? Math.round(linkedRect.height) : 0,
      linkedRole: linkedImg ? linkedImg.getAttribute("role") : "missing",
      lightboxOpenedOnLink: document.querySelectorAll(".lightbox-dialog").length > 0,
    };
  }`);
  assert(
    testMediaCheck.pinguCount >= 3 &&
      testMediaCheck.parallaxCount >= 2 &&
      testMediaCheck.hasSkeletonLoading &&
      testMediaCheck.hasSkeletonError &&
      testMediaCheck.linkedWidth >= 100 &&
      testMediaCheck.linkedHeight >= 100 &&
      testMediaCheck.linkedRole === null &&
      !testMediaCheck.lightboxOpenedOnLink,
    `Expected /test/ animated pingu + skeleton + sized linked-image exclusion preserved, got ${JSON.stringify(testMediaCheck)}`
  );
}

function verifyGpuOptimizationBudgets() {
  pw("goto", `${BASE_URL}/posts/difficulty-level-in-games/`);
  const postGpu = pwEval(`async () => {
    await new Promise(r => setTimeout(r, 150));
    const navPill = document.querySelector(".nav-flip-indicator");
    const progressFill = document.querySelector(".reading-progress-fill");
    const progressActive = document.querySelector(".reading-progress")?.hasAttribute("data-active") ?? false;
    const parallax = document.querySelector("img-auto-parallax");
    const parallaxStyle = parallax ? getComputedStyle(parallax) : null;
    const auroraBands = Array.from(document.querySelectorAll(".season-aurora-band"));
    const auroraFilters = auroraBands.map(b => getComputedStyle(b).filter);
    const auroraTimings = auroraBands.map(b => getComputedStyle(b).animationTimingFunction);
    const seasonCanvas = document.querySelector(".season-canvas");
    const seasonLayer = document.querySelector(".season-layer");
    const seasonTrack = document.querySelector(".season-track");
    const seasonTrackAnim = seasonTrack ? getComputedStyle(seasonTrack).animationName : null;
    return {
      navPillWillChange: navPill ? getComputedStyle(navPill).willChange : null,
      progressActive,
      progressWillChange: progressFill ? getComputedStyle(progressFill).willChange : null,
      parallaxFilter: parallaxStyle?.filter ?? null,
      parallaxShadow: parallaxStyle?.boxShadow ?? null,
      auroraCount: auroraBands.length,
      auroraBlurCount: auroraFilters.filter(f => f && f !== "none").length,
      auroraFluent: auroraTimings.every(t => t === "ease-in-out"),
      hasSeasonCanvas: Boolean(seasonCanvas),
      hasSeasonLayer: Boolean(seasonLayer),
      seasonTrackAnim,
    };
  }`);
  assert(
    (postGpu.navPillWillChange === null || postGpu.navPillWillChange === "auto") &&
      (postGpu.progressActive || postGpu.progressWillChange === "auto") &&
      postGpu.parallaxShadow &&
      postGpu.parallaxShadow !== "none" &&
      !String(postGpu.parallaxFilter ?? "").includes("drop-shadow") &&
      postGpu.auroraCount <= 2 &&
      postGpu.auroraBlurCount === 0 &&
      postGpu.auroraFluent &&
      !postGpu.hasSeasonCanvas &&
      (!postGpu.hasSeasonLayer || postGpu.seasonTrackAnim === "season-track-fall"),
    `GPU budget check failed on post page: ${JSON.stringify(postGpu)}`
  );

  pw("goto", `${BASE_URL}/about/`);
  const aboutLightboxGpu = pwEval(`async () => {
    await new Promise(r => setTimeout(r, 120));
    const maskot = document.querySelector('img-auto-parallax[data-parallax-transparent="true"]');
    const maskotFilter = maskot ? getComputedStyle(maskot).filter : "";
    const maskotShadow = maskot ? getComputedStyle(maskot).boxShadow : "";
    if (maskot) maskot.click();
    await new Promise(r => setTimeout(r, 450));
    const lbImg = document.querySelector(".lightbox-image");
    const lbToolbar = document.querySelector(".lightbox-toolbar");
    const lbFilter = lbImg ? getComputedStyle(lbImg).filter : "";
    const lbWillChange = lbImg ? getComputedStyle(lbImg).willChange : "";
    const lbTransition = lbImg ? getComputedStyle(lbImg).transition : "";
    const lbToolbarBlur = lbToolbar
      ? getComputedStyle(lbToolbar).backdropFilter
      : "none";
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await new Promise(r => setTimeout(r, 90));
    const midEl = document.querySelector(".lightbox-image");
    const midFilter = midEl ? getComputedStyle(midEl).filter : "";
    const midShadow = midEl ? getComputedStyle(midEl).boxShadow : "";
    await new Promise(r => setTimeout(r, 240));
    return {
      maskotHasDropShadow: maskotFilter.includes("drop-shadow") && maskotShadow === "none",
      lbTransparent: lbImg?.dataset.transparent === "true",
      lbHasDropShadow: lbFilter.includes("drop-shadow"),
      lbWillChange,
      lbTransitionsFilterAndShadow:
        lbTransition.includes("filter") && lbTransition.includes("box-shadow"),
      midFilterAnimates:
        midFilter.includes("drop-shadow") &&
        midFilter !== lbFilter &&
        midFilter !== maskotFilter,
      midShadowNone: midShadow === "none",
      lbToolbarBlur,
    };
  }`);
  assert(
    aboutLightboxGpu.maskotHasDropShadow &&
      aboutLightboxGpu.lbTransparent &&
      aboutLightboxGpu.lbHasDropShadow &&
      aboutLightboxGpu.lbWillChange === "auto" &&
      aboutLightboxGpu.lbTransitionsFilterAndShadow &&
      aboutLightboxGpu.midFilterAnimates &&
      aboutLightboxGpu.midShadowNone &&
      aboutLightboxGpu.lbToolbarBlur === "none",
    `GPU budget check failed on transparent cutout / lightbox: ${JSON.stringify(aboutLightboxGpu)}`
  );

  pw("goto", `${BASE_URL}/posts/difficulty-level-in-games/`);
  const opaqueLightboxClose = pwEval(`async () => {
    await new Promise(r => setTimeout(r, 150));
    const trigger = document.querySelector("#article img-auto-parallax, #article img:not([data-parallax-poster])");
    if (!trigger) return { missing: true };
    trigger.scrollIntoView({ block: "center" });
    await new Promise(r => setTimeout(r, 80));
    const postFilter = getComputedStyle(trigger).filter;
    const postShadow = getComputedStyle(trigger).boxShadow;
    trigger.click();
    await new Promise(r => setTimeout(r, 460));
    const lbImg = document.querySelector(".lightbox-image");
    const openFilter = lbImg ? getComputedStyle(lbImg).filter : "";
    const openShadow = lbImg ? getComputedStyle(lbImg).boxShadow : "";
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await new Promise(r => setTimeout(r, 90));
    const midEl = document.querySelector(".lightbox-image");
    const midFilter = midEl ? getComputedStyle(midEl).filter : "";
    const midShadow = midEl ? getComputedStyle(midEl).boxShadow : "";
    await new Promise(r => setTimeout(r, 240));
    return {
      missing: false,
      filterAnimates: midFilter !== openFilter && midFilter !== postFilter && midFilter !== "none",
      shadowAnimates: midShadow !== openShadow && midShadow !== postShadow && midShadow !== "none",
    };
  }`);
  assert(
    !opaqueLightboxClose.missing &&
      opaqueLightboxClose.filterAnimates &&
      opaqueLightboxClose.shadowAnimates,
    `Lightbox close filter/shadow animation failed on opaque post image: ${JSON.stringify(opaqueLightboxClose)}`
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
    verifyCollapsibleCalloutHeaderStyle();
    verifyResponsiveOverflowAndSafeArea(postPath);
    verifyTooltipConsistencyAndChaos();
    verifySqueezeMorphAndRubberBand(postPath);
    verifyLinkButtonParity();
    verifySuperHoverScrollAndToc(postPath);
    verifyParallaxImagesAndLightbox(skipScreenshots);
    verifyGpuOptimizationBudgets();
    verifyScrollProgressAndBottomPulse();

    if (postPath) {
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
