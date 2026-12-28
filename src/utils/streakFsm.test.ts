import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fc from "fast-check";
import {
  createSeededPrng,
  createVirtualClock,
  formatFsmTrace,
} from "./simulation";
import { createStreakFsm } from "./streakFsm";

const CONFIG = {
  sparkleStart: 3,
  limitClicks: 7,
  clickWindowMs: 950,
  cooldownMs: 1200,
};

describe("StreakFsm", () => {
  it("progresses from BUILDING -> SPARKLING -> LOCKED -> COOLDOWN -> BUILDING", () => {
    const fsm = createStreakFsm(CONFIG);
    assert.equal(fsm.getPhase(), "IDLE");
    assert.equal(fsm.isLocked(), false);
    assert.equal(fsm.finishSequence(1000), false);

    const c1 = fsm.registerClick(1000);
    assert.equal(c1.phase, "BUILDING");
    assert.equal(c1.shouldScheduleRedirect, true);
    assert.equal(fsm.isCurrent(c1.generation), true);
    assert.equal(fsm.isCurrent(c1.generation - 1), false);
    assert.equal(fsm.isLocked(), false);

    const c2 = fsm.registerClick(1000 + CONFIG.clickWindowMs);
    assert.equal(c2.phase, "BUILDING");
    assert.equal(c2.clickCount, 2);

    const c3 = fsm.registerClick(1000 + CONFIG.clickWindowMs + 200);
    assert.equal(c3.phase, "SPARKLING");
    assert.equal(c3.sparkleIntensity, 1);
    assert.equal(c3.shouldScheduleRedirect, false);
    assert.equal(fsm.isLocked(), true);
    assert.equal(fsm.finishSequence(2200), false);

    fsm.registerClick(2300);
    fsm.registerClick(2500);
    fsm.registerClick(2700);
    const c7 = fsm.registerClick(2900);
    assert.equal(c7.phase, "LOCKED");
    assert.equal(c7.triggeredLimit, true);
    assert.equal(fsm.isLocked(), true);

    const ignoredLocked = fsm.registerClick(3000);
    assert.equal(ignoredLocked.ignored, true);
    assert.equal(ignoredLocked.shouldScheduleRedirect, false);
    assert.equal(ignoredLocked.triggeredLimit, false);

    fsm.resetStreak();
    assert.equal(fsm.getPhase(), "LOCKED");

    assert.equal(fsm.finishSequence(5000, c3.generation), false);
    const finishGenBefore = fsm.getGeneration();
    assert.equal(fsm.finishSequence(5000, c7.generation), true);
    assert.equal(fsm.getGeneration(), finishGenBefore + 1);
    assert.equal(fsm.getPhase(), "COOLDOWN");
    assert.equal(fsm.isLocked(), true);

    fsm.resetStreak();
    assert.equal(fsm.getPhase(), "COOLDOWN");

    const ignoredCooldown = fsm.registerClick(5000 + CONFIG.cooldownMs - 1);
    assert.equal(ignoredCooldown.ignored, true);
    assert.equal(ignoredCooldown.shouldScheduleRedirect, false);

    const cooldownGen = fsm.getGeneration();
    const atCooldownBoundary = fsm.registerClick(5000 + CONFIG.cooldownMs);
    assert.equal(atCooldownBoundary.ignored, false);
    assert.equal(atCooldownBoundary.phase, "BUILDING");
    assert.equal(atCooldownBoundary.clickCount, 1);
    assert.equal(atCooldownBoundary.generation, cooldownGen + 2);
    assert.equal(fsm.isCurrent(c7.generation), false);

    const resetGen = fsm.getGeneration();
    fsm.resetStreak();
    assert.equal(fsm.getPhase(), "IDLE");
    assert.equal(fsm.getCount(), 0);
    assert.ok(fsm.getGeneration() > resetGen);

    const postReset = fsm.registerClick(5000 + CONFIG.cooldownMs + 10);
    assert.equal(postReset.clickCount, 1);

    const expiredClick = fsm.registerClick(
      5000 + CONFIG.cooldownMs + 10 + CONFIG.clickWindowMs + 1
    );
    assert.equal(expiredClick.clickCount, 1);
    assert.equal(expiredClick.phase, "BUILDING");

    fsm.forceIdle();
    const afterForce = fsm.registerClick(
      5000 + CONFIG.cooldownMs + CONFIG.clickWindowMs + 20
    );
    assert.equal(afterForce.clickCount, 1);
  });

  it("validates StreakFsm config invariants in dev/test mode", () => {
    assert.doesNotThrow(() =>
      createStreakFsm({ ...CONFIG, sparkleStart: 2, cooldownMs: 0 })
    );
    assert.throws(() => createStreakFsm({ ...CONFIG, sparkleStart: 1 }));
    assert.throws(() => createStreakFsm({ ...CONFIG, limitClicks: 3 }));
    assert.throws(() => createStreakFsm({ ...CONFIG, clickWindowMs: 0 }));
    assert.throws(() => createStreakFsm({ ...CONFIG, cooldownMs: -1 }));
  });

  it("allows finishSequence without expectedGeneration when locked", () => {
    const fsm = createStreakFsm(CONFIG);
    for (let i = 0; i < CONFIG.limitClicks; i++) {
      fsm.registerClick(100 + i * 50);
    }
    assert.equal(fsm.getPhase(), "LOCKED");
    assert.equal(fsm.finishSequence(1000), true);
    assert.equal(fsm.getPhase(), "COOLDOWN");
  });

  it("resets count outside clickWindowMs and never exceeds limitClicks while un-locked", () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 2000 }), { maxLength: 50 }),
        deltas => {
          const fsm = createStreakFsm(CONFIG);
          let now = 0;
          let prevGen = fsm.getGeneration();
          for (const dt of deltas) {
            now += dt;
            const out = fsm.registerClick(now);
            assert.ok(out.generation >= prevGen);
            prevGen = out.generation;
            assert.ok(
              out.clickCount >= 0 && out.clickCount <= CONFIG.limitClicks
            );
            if (out.triggeredLimit) {
              assert.equal(out.phase, "LOCKED");
              assert.equal(fsm.finishSequence(now + 100, out.generation), true);
            }
          }
          fsm.forceIdle();
          assert.equal(fsm.getPhase(), "IDLE");
          assert.equal(fsm.getCount(), 0);
        }
      ),
      { numRuns: 200 }
    );
  });

  it("locks streak execution trace snapshot and survives DST window boundary jitter", () => {
    const traceFsm = createStreakFsm(CONFIG);
    const start = traceFsm.getPhase();
    const steps = [100, 300, 500, 700, 900, 1100, 1300].map((t, idx) => {
      const out = traceFsm.registerClick(t);
      return { event: `CLICK_${idx + 1}`, to: out.phase };
    });
    assert.equal(traceFsm.finishSequence(2500, traceFsm.getGeneration()), true);
    steps.push({ event: "FINISH_SEQUENCE", to: traceFsm.getPhase() });

    assert.equal(
      formatFsmTrace(start, steps),
      "IDLE -[CLICK_1]-> BUILDING -[CLICK_2]-> BUILDING -[CLICK_3]-> SPARKLING -[CLICK_4]-> SPARKLING -[CLICK_5]-> SPARKLING -[CLICK_6]-> SPARKLING -[CLICK_7]-> LOCKED -[FINISH_SEQUENCE]-> COOLDOWN"
    );

    fc.assert(
      fc.property(fc.integer({ min: 0, max: 0xffffffff }), seed => {
        const prng = createSeededPrng(seed);
        const clock = createVirtualClock(1000);
        const fsm = createStreakFsm(CONFIG);
        const count = prng.nextInt(5, 30);

        for (let i = 0; i < count; i++) {
          const dt = prng.pick([
            CONFIG.clickWindowMs - 2,
            CONFIG.clickWindowMs,
            CONFIG.clickWindowMs + 2,
            120,
          ]);
          clock.schedule(dt, () => {
            const out = fsm.registerClick(clock.now());
            if (out.triggeredLimit) {
              const gen = out.generation;
              clock.schedule(200, () => {
                fsm.finishSequence(clock.now(), gen);
              });
            }
          });
          clock.advanceBy(dt);
          assert.ok(
            fsm.getCount() >= 0 && fsm.getCount() <= CONFIG.limitClicks
          );
        }
        clock.flushAll();
        fsm.forceIdle();
        assert.equal(fsm.getPhase(), "IDLE");
        assert.equal(fsm.getCount(), 0);
      }),
      { numRuns: 150 }
    );
  });
});
