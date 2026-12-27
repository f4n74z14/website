import test from "node:test";
import assert from "node:assert/strict";
import {
  buildNordRibbonPaths,
  computeWaveStrokeColor,
  createNordSimulation,
  getNordWaveGroup,
  getNordWaveProfile,
  getRelativeLuminance,
  lerpHexColor,
  stepNordSimulation,
  triggerNordWavePulse,
} from "./nordWave";
import { asNormalizedProgress } from "./branded";
import { ContractError } from "./contract";

test("classifies Nord hexes into semantic groups with distinct physics profiles", () => {
  assert.equal(getNordWaveGroup("#2e3440"), "polar");
  assert.equal(getNordWaveGroup("#eceff4"), "snow");
  assert.equal(getNordWaveGroup("#88c0d0"), "frost");
  assert.equal(getNordWaveGroup("#bf616a"), "aurora");

  const polar = getNordWaveProfile("#2e3440");
  const snow = getNordWaveProfile("#eceff4");
  const aurora = getNordWaveProfile("#bf616a");

  assert.ok(snow.waveSpeed > polar.waveSpeed);
  assert.ok(aurora.amplitude > snow.amplitude);
});

test("lerpHexColor and computeWaveStrokeColor preserve contrast in light and dark modes", () => {
  assert.equal(lerpHexColor("#000000", "#ffffff", 0), "#000000");
  assert.equal(lerpHexColor("#000000", "#ffffff", 1), "#ffffff");

  // Snow Storm (#eceff4) gets darkened slightly in light mode so wave stroke stays readable.
  const lightSnowStroke = computeWaveStrokeColor("#eceff4", false);
  assert.ok(
    getRelativeLuminance(lightSnowStroke) < getRelativeLuminance("#eceff4")
  );

  // Polar Night (#2e3440) gets lifted subtly in dark mode for visibility against dark surface.
  const darkPolarStroke = computeWaveStrokeColor("#2e3440", true);
  assert.ok(
    getRelativeLuminance(darkPolarStroke) > getRelativeLuminance("#2e3440")
  );
});

test("triggerNordWavePulse propagates radial wave across neighbors and settles cleanly", () => {
  const sim = createNordSimulation(4, "#88c0d0", "#5e81ac");
  const targets = [0, 1, 2, 3].map(i => ({
    normX: i / 3,
    normY: 0.5,
    hovered: false,
    pressed: false,
  }));

  triggerNordWavePulse(sim, 0, { gridX: 0, gridY: 0.5, ribbonX: 0 }, "#bf616a");

  // Advance ~45ms: origin swatch has moved strongly while far swatch (idx 3) hasn't peaked yet.
  for (let i = 0; i < 3; i++) {
    stepNordSimulation(sim, targets, 1 / 60);
  }
  const earlyOriginMove =
    Math.abs(sim.swatches[0].y) + Math.abs(sim.swatches[0].scale - 1);
  assert.ok(earlyOriginMove > 0.01);
  assert.equal(sim.swatches[3].crestGlow, 0);

  // Advance further until wavefront reaches swatch 3.
  let farSwatchTouched = false;
  let lastRes = { settled: false, displayPrimary: "", displaySecondary: "" };
  for (let i = 0; i < 240; i++) {
    lastRes = stepNordSimulation(sim, targets, 1 / 60);
    if (sim.swatches[3].crestGlow > 0.05) {
      farSwatchTouched = true;
    }
  }

  assert.equal(farSwatchTouched, true);
  assert.equal(lastRes.settled, true);
  assert.equal(lastRes.displayPrimary, "#bf616a");
});

test("overlapping clicks crossfade colors and superimpose pulses without NaN", () => {
  const sim = createNordSimulation(3, "#88c0d0", "#5e81ac");
  const targets = [0, 1, 2].map(i => ({
    normX: i / 2,
    normY: 0.5,
    hovered: false,
    pressed: false,
  }));

  triggerNordWavePulse(
    sim,
    0,
    { gridX: 0, gridY: 0.5, ribbonX: 0.1 },
    "#a3be8c"
  );
  stepNordSimulation(sim, targets, 0.12);
  triggerNordWavePulse(
    sim,
    2,
    { gridX: 1, gridY: 0.5, ribbonX: 0.9 },
    "#b48ead"
  );

  assert.equal(sim.pulses.length, 2);
  const res = stepNordSimulation(sim, targets, 0.05);
  assert.ok(/^#[0-9a-f]{6}$/i.test(res.displayPrimary));
  assert.ok(/^#[0-9a-f]{6}$/i.test(res.displaySecondary));
  for (const sw of sim.swatches) {
    assert.ok(Number.isFinite(sw.y));
    assert.ok(Number.isFinite(sw.scale));
  }
});

test("buildNordRibbonPaths produces bounded dual-layer SVG paths for idle and active states", () => {
  const idle = buildNordRibbonPaths({
    width: 480,
    height: 56,
    time: 0.4,
    pulses: [],
    active: false,
  });
  assert.ok(idle.frontStrokePath.startsWith("M 0.0 "));
  assert.ok(idle.frontFillPath.endsWith("L 480.0 56.0 L 0 56.0 Z"));
  assert.equal(idle.energy, 0);

  const active = buildNordRibbonPaths({
    width: 480,
    height: 56,
    time: 0.2,
    pulses: [
      {
        gridX: asNormalizedProgress(0.5),
        gridY: asNormalizedProgress(0.5),
        ribbonX: asNormalizedProgress(0.5),
        colorHex: "#88c0d0",
        profile: getNordWaveProfile("#88c0d0"),
        age: 0.18,
        strength: 1,
      },
    ],
    active: true,
  });
  assert.ok(active.energy > 0.1);
  assert.ok(active.backStrokePath.startsWith("M 0.0 "));
  assert.notEqual(active.frontStrokePath, idle.frontStrokePath);

  assert.throws(() => createNordSimulation(-1), ContractError);
  assert.throws(
    () =>
      triggerNordWavePulse(
        createNordSimulation(2),
        0,
        { gridX: Number.NaN, gridY: 0.5, ribbonX: 0.5 },
        "#88c0d0"
      ),
    ContractError
  );
  assert.throws(
    () => stepNordSimulation(createNordSimulation(1), [], -0.02),
    ContractError
  );
});
