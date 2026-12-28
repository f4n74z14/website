import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as fc from "fast-check";
import {
  CONTRACTS_ENABLED,
  ContractError,
  ensures,
  invariant,
  isFiniteNumber,
  isNonEmptyRect,
  isPositiveFinite,
  requires,
} from "./contract";
import {
  createOverlayFsm,
  createPressFsm,
  createTooltipGroupFsm,
  type OverlayEvent,
  type PressEvent,
} from "./overlayFsm";
import { createSeededPrng, createVirtualClock } from "./simulation";

describe("DbC contract helpers", () => {
  it("keeps contracts enabled in test mode", () => {
    assert.equal(CONTRACTS_ENABLED, true);
  });

  it("validates numeric and rect predicates accurately", () => {
    assert.equal(isFiniteNumber(0), true);
    assert.equal(isFiniteNumber(-3.5), true);
    assert.equal(isFiniteNumber(Number.NaN), false);
    assert.equal(isFiniteNumber(Number.POSITIVE_INFINITY), false);

    assert.equal(isPositiveFinite(0.01), true);
    assert.equal(isPositiveFinite(0), false);
    assert.equal(isPositiveFinite(-1), false);

    assert.equal(isNonEmptyRect({ width: 10, height: 10 }), true);
    assert.equal(isNonEmptyRect({ width: 0, height: 10 }), false);
    assert.equal(isNonEmptyRect({ width: 10, height: 0 }), false);
    assert.equal(isNonEmptyRect({ width: Number.NaN, height: 10 }), false);
  });

  it("throws typed ContractError for violated requires/ensures/invariant", () => {
    assert.doesNotThrow(() => requires(true, "ok"));
    assert.doesNotThrow(() => ensures(true, "ok"));
    assert.doesNotThrow(() => invariant(true, "ok"));

    assert.throws(
      () => requires(false, "bad input"),
      (err: unknown) =>
        err instanceof ContractError &&
        err.kind === "requires" &&
        err.message === "[DbC:requires] bad input"
    );
    assert.throws(
      () => ensures(false, "bad output"),
      (err: unknown) =>
        err instanceof ContractError &&
        err.kind === "ensures" &&
        err.message === "[DbC:ensures] bad output"
    );
    assert.throws(
      () => invariant(false, "broken invariant"),
      (err: unknown) =>
        err instanceof ContractError &&
        err.kind === "invariant" &&
        err.message === "[DbC:invariant] broken invariant"
    );
  });
});

describe("OverlayFsm property-based & stale-token checks", () => {
  const overlayEvents: OverlayEvent[] = [
    "OPEN_START",
    "OPEN_COMMIT",
    "CLOSE_START",
    "CLOSE_COMMIT",
    "FORCE_CLOSE",
    "REOPEN_FROM_CLOSING",
  ];

  it("maintains monotonic generations, valid states, and ignores stale commits", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            event: fc.constantFrom(...overlayEvents),
            useStaleGen: fc.boolean(),
          }),
          { minLength: 1, maxLength: 60 }
        ),
        steps => {
          const fsm = createOverlayFsm("test-overlay");
          const seenGenerations: number[] = [fsm.getGeneration()];

          for (const { event, useStaleGen } of steps) {
            const prevGen = fsm.getGeneration();
            const expectedGen =
              useStaleGen && prevGen > 0 ? prevGen - 1 : undefined;
            const res = fsm.transition(event, expectedGen);

            assert.ok(
              res.generation >= prevGen,
              "generation must never decrease"
            );
            if (useStaleGen && prevGen > 0) {
              assert.equal(res.accepted, false);
              assert.equal(res.changed, false);
            }
            seenGenerations.push(res.generation);
            assert.ok(
              ["CLOSED", "OPENING", "OPEN", "CLOSING"].includes(fsm.getState())
            );
          }

          // Forcing close from any state always converges cleanly to CLOSED.
          fsm.transition("FORCE_CLOSE");
          assert.equal(fsm.getState(), "CLOSED");
        }
      ),
      { numRuns: 250 }
    );
  });

  it("enforces name contract, strict mode, generation bumps, and changed flags", () => {
    assert.throws(() => createOverlayFsm(""));
    assert.throws(() => createOverlayFsm("   "));

    const strictFsm = createOverlayFsm("strict-tip", { strict: true });
    assert.throws(
      () => strictFsm.transition("OPEN_COMMIT"),
      (err: unknown) => err instanceof ContractError && err.kind === "requires"
    );

    const fsm = createOverlayFsm("tip");
    assert.equal(fsm.isCurrent(0), true);
    assert.equal(fsm.isCurrent(1), false);
    assert.equal(fsm.isOpenLike(), false);
    assert.equal(fsm.isClosing(), false);

    const illegal = fsm.transition("CLOSE_COMMIT");
    assert.equal(illegal.accepted, false);
    assert.equal(illegal.changed, false);

    const selfClose = fsm.transition("FORCE_CLOSE");
    assert.equal(selfClose.accepted, true);
    assert.equal(selfClose.changed, false);
    assert.equal(selfClose.generation, 1);

    const open = fsm.transition("OPEN_START");
    assert.equal(open.accepted, true);
    assert.equal(open.changed, true);
    assert.equal(open.generation, 2);
    assert.equal(fsm.isCurrent(1), false);
    assert.equal(fsm.isOpenLike(), true);

    const openRepeat = fsm.transition("OPEN_START");
    assert.equal(openRepeat.accepted, true);
    assert.equal(openRepeat.changed, false);
    assert.equal(openRepeat.generation, 3);

    const staleLegal = fsm.transition("OPEN_COMMIT", open.generation);
    assert.equal(staleLegal.accepted, false);
    assert.equal(staleLegal.changed, false);

    const committed = fsm.transition("OPEN_COMMIT", openRepeat.generation);
    assert.equal(committed.accepted, true);
    assert.equal(committed.changed, true);
    assert.equal(committed.generation, openRepeat.generation);

    const closing = fsm.transition("CLOSE_START");
    assert.equal(closing.accepted, true);
    assert.equal(closing.changed, true);
    assert.equal(closing.generation, openRepeat.generation + 1);
    assert.equal(fsm.isClosing(), true);

    const reopen = fsm.transition("REOPEN_FROM_CLOSING");
    assert.equal(reopen.accepted, true);
    assert.equal(reopen.changed, true);
    assert.equal(reopen.generation, closing.generation + 1);
    assert.equal(fsm.getState(), "OPENING");

    const manualGen = fsm.nextGeneration();
    assert.equal(manualGen, reopen.generation + 1);
    assert.equal(fsm.isCurrent(reopen.generation), false);
    assert.equal(fsm.isCurrent(manualGen), true);
  });
});

describe("TooltipGroupFsm single-active & boundary-frame fuzzing", () => {
  const tooltipIds = ["t1", "t2", "t3", "t4"] as const;
  const EXIT_MS = 280;

  it("enforces single-active-tooltip invariant under arbitrary sequences", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.oneof(
            fc.record({
              op: fc.constant("open" as const),
              id: fc.constantFrom(...tooltipIds),
            }),
            fc.record({
              op: fc.constant("close" as const),
              id: fc.constantFrom(...tooltipIds),
            }),
            fc.record({
              op: fc.constant("commitOpen" as const),
              id: fc.constantFrom(...tooltipIds),
              staleOffset: fc.integer({ min: -2, max: 0 }),
            }),
            fc.record({
              op: fc.constant("commitClose" as const),
              id: fc.constantFrom(...tooltipIds),
              staleOffset: fc.integer({ min: -2, max: 0 }),
            }),
            fc.record({ op: fc.constant("forceCloseAll" as const) })
          ),
          { minLength: 1, maxLength: 80 }
        ),
        ops => {
          const group = createTooltipGroupFsm<string>();
          for (const op of ops) {
            if (op.op === "open") {
              group.requestOpen(op.id);
            } else if (op.op === "close") {
              group.requestClose(op.id);
            } else if (op.op === "commitOpen") {
              group.commitOpen(
                op.id,
                Math.max(0, group.getGeneration(op.id) + op.staleOffset)
              );
            } else if (op.op === "commitClose") {
              group.commitClose(
                op.id,
                Math.max(0, group.getGeneration(op.id) + op.staleOffset)
              );
            } else {
              group.forceCloseAll();
            }

            group.assertInvariants();
            assert.ok(group.getOpenLikeItems().length <= 1);
          }

          group.forceCloseAll();
          assert.equal(group.getActive(), null);
          assert.equal(group.getOpenLikeItems().length, 0);
        }
      ),
      { numRuns: 300 }
    );
  });

  it("survives T_duration ± 2ms boundary-frame hide/rehover races", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 0xffffffff }), seed => {
        const prng = createSeededPrng(seed);
        const clock = createVirtualClock(0);
        const group = createTooltipGroupFsm<string>();
        const checkInvariants = () => group.assertInvariants();
        const stepCount = prng.nextInt(5, 40);
        const jitters = [-2, -1, 0, 1, 2] as const;
        const actions = ["open", "close", "flipSwitch"] as const;

        try {
          for (let i = 0; i < stepCount; i++) {
            const id = prng.pick(tooltipIds);
            const action = prng.pick(actions);
            const jitterMs = prng.pick(jitters);
            const reopenAtDelta = prng.nextInt(-2, 2);

            clock.flushDue(clock.now(), checkInvariants);
            if (action === "open") {
              const { generation } = group.requestOpen(id);
              clock.schedule(16 + jitterMs, () => {
                group.commitOpen(id, generation);
              });
            } else if (action === "close") {
              const { accepted, generation } = group.requestClose(id);
              if (accepted) {
                clock.schedule(EXIT_MS + jitterMs, () => {
                  group.commitClose(id, generation);
                });
                // Advance right around the animation completion boundary.
                const reopenTime = clock.now() + EXIT_MS + reopenAtDelta;
                clock.advanceTo(reopenTime, checkInvariants);
                const reopen = group.requestOpen(id);
                clock.schedule(12, () => {
                  group.commitOpen(id, reopen.generation);
                });
                // Right after reopen, tooltip MUST be open-like regardless of stale close!
                assert.equal(group.isOpenLike(id), true);
                assert.equal(group.getActive(), id);
              }
            } else {
              const { generation } = group.requestOpen(id);
              clock.schedule(20 + jitterMs, () => {
                group.commitOpen(id, generation);
              });
            }
            group.assertInvariants();
            clock.advanceBy(Math.max(1, 20 + jitterMs), checkInvariants);
          }

          clock.flushAll(checkInvariants);
          group.assertInvariants();
          group.forceCloseAll();
          assert.equal(group.getActive(), null);
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          throw new Error(`DST replay seed=${prng.seed}: ${message}`, {
            cause: err,
          });
        }
      }),
      { numRuns: 200 }
    );
  });

  it("regression: close cancellation keeps tooltip open and rejects stale exit commit", () => {
    const group = createTooltipGroupFsm<string>();
    const openTx = group.requestOpen("tip1");
    group.commitOpen("tip1", openTx.generation);

    const closeTx = group.requestClose("tip1");
    assert.equal(closeTx.accepted, true);
    assert.equal(group.isClosing("tip1"), true);

    const reopenTx = group.requestOpen("tip1");
    assert.equal(reopenTx.reopenedFromClosing, true);
    assert.equal(group.getState("tip1"), "OPENING");
    assert.equal(group.getActive(), "tip1");

    // Stale close timer completion must be ignored after in-place cancellation.
    assert.equal(group.commitClose("tip1", closeTx.generation), false);
    assert.equal(group.getState("tip1"), "OPENING");

    assert.equal(group.commitOpen("tip1", reopenTx.generation), true);
    assert.equal(group.getState("tip1"), "OPEN");
    group.assertInvariants();
  });

  it("handles unknown items, handoffs, forceClose, commitClose cleanup, and forceCloseAll", () => {
    const group = createTooltipGroupFsm<string>();
    assert.equal(group.getState("missing"), "CLOSED");
    assert.equal(group.getGeneration("missing"), 0);
    assert.equal(group.isCurrent("missing", 0), true);
    assert.equal(group.isCurrent("missing", 1), false);
    assert.equal(group.isOpenLike("missing"), false);
    assert.equal(group.isClosing("missing"), false);
    assert.equal(group.commitOpen("missing", 0), false);
    assert.equal(group.commitClose("missing", 0), false);
    assert.deepEqual(group.requestClose("missing"), {
      accepted: false,
      generation: 0,
    });
    assert.equal(group.forceClose("missing"), 0);

    const t1Open = group.requestOpen("t1");
    assert.equal(t1Open.handoffFrom, null);
    assert.equal(t1Open.reopenedFromClosing, false);
    assert.equal(group.isCurrent("t1", t1Open.generation), true);
    assert.equal(group.isCurrent("t1", t1Open.generation - 1), false);

    // Re-opening the already active tooltip does not trigger handoff.
    const t1Re = group.requestOpen("t1");
    assert.equal(t1Re.handoffFrom, null);
    assert.equal(group.commitOpen("t1", t1Open.generation), false);
    assert.equal(group.commitOpen("t1", t1Re.generation), true);
    assert.equal(group.commitOpen("t1", t1Re.generation), false);
    assert.equal(group.commitClose("t1", t1Re.generation), false);

    // Handoff closes t1 and opens t2 atomically.
    const t2Open = group.requestOpen("t2");
    assert.equal(t2Open.handoffFrom, "t1");
    assert.equal(group.getState("t1"), "CLOSED");
    assert.equal(group.getActive(), "t2");

    // forceClose on non-active item leaves t2 untouched.
    const t1Forced = group.forceClose("t1");
    assert.ok(t1Forced > 0);
    assert.equal(group.getActive(), "t2");
    assert.equal(group.getGeneration("t1"), 0);

    // Close + commitClose removes t2 cleanly.
    const t2Close = group.requestClose("t2");
    assert.equal(t2Close.accepted, true);
    assert.equal(group.getActive(), null);
    assert.equal(group.commitClose("t2", t2Close.generation - 1), false);
    assert.equal(group.commitClose("t2", t2Close.generation), true);
    assert.equal(group.getGeneration("t2"), 0);

    // forceClose on active item clears active pointer.
    group.requestOpen("t3");
    assert.ok(group.forceClose("t3") > 0);
    assert.equal(group.getActive(), null);
    assert.equal(group.getGeneration("t3"), 0);

    // forceCloseAll closes only non-CLOSED tooltips (skips handoff-closed t6) and clears state.
    const t4Open = group.requestOpen("t4");
    const t4Close = group.requestClose("t4");
    assert.equal(t4Close.accepted, true);
    assert.ok(t4Open.generation > 0);
    const t6Open = group.requestOpen("t6");
    assert.ok(t6Open.generation > 0);
    const t5Open = group.requestOpen("t5");
    assert.equal(t5Open.handoffFrom, "t6");
    assert.equal(group.getState("t6"), "CLOSED");
    const closed = group.forceCloseAll();
    assert.deepEqual(closed.sort(), ["t4", "t5"]);
    assert.equal(group.getActive(), null);
    assert.equal(group.getGeneration("t4"), 0);
    assert.equal(group.getGeneration("t5"), 0);
    assert.equal(group.getGeneration("t6"), 0);
  });
});

describe("PressFsm deterministic reset checks", () => {
  const pressEvents: PressEvent[] = [
    "POINTER_DOWN",
    "RELEASE",
    "SETTLED",
    "FORCE_IDLE",
  ];

  it("never gets stuck in PRESSED/RELEASING after release or force idle", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            event: fc.constantFrom(...pressEvents),
            useStaleGen: fc.boolean(),
          }),
          { minLength: 1, maxLength: 50 }
        ),
        steps => {
          const fsm = createPressFsm();
          for (const { event, useStaleGen } of steps) {
            const prevGen = fsm.getGeneration();
            const expectedGen =
              useStaleGen && prevGen > 0 ? prevGen - 1 : undefined;
            const res = fsm.transition(event, expectedGen);
            assert.ok(res.generation >= prevGen);
            assert.ok(
              ["IDLE", "PRESSED", "RELEASING"].includes(fsm.getState())
            );
          }

          // Releasing then settling its current generation MUST converge to IDLE.
          if (fsm.getState() === "PRESSED") {
            const releaseTx = fsm.transition("RELEASE");
            assert.equal(fsm.getState(), "RELEASING");
            fsm.transition("SETTLED", releaseTx.generation);
            assert.equal(fsm.getState(), "IDLE");
          } else if (fsm.getState() === "RELEASING") {
            fsm.transition("SETTLED", fsm.getGeneration());
            assert.equal(fsm.getState(), "IDLE");
          }

          fsm.transition("FORCE_IDLE");
          assert.equal(fsm.getState(), "IDLE");
        }
      ),
      { numRuns: 250 }
    );
  });

  it("tracks isCurrent, stale legal tokens, generation bumps, and changed flags", () => {
    const fsm = createPressFsm();
    assert.equal(fsm.isCurrent(0), true);
    assert.equal(fsm.isCurrent(1), false);

    const badRelease = fsm.transition("RELEASE");
    assert.equal(badRelease.accepted, false);
    assert.equal(badRelease.changed, false);

    const down = fsm.transition("POINTER_DOWN");
    assert.equal(down.accepted, true);
    assert.equal(down.changed, true);
    assert.equal(down.generation, 1);
    assert.equal(fsm.isCurrent(1), true);
    assert.equal(fsm.isCurrent(0), false);

    const staleLegal = fsm.transition("RELEASE", 0);
    assert.equal(staleLegal.accepted, false);
    assert.equal(staleLegal.changed, false);

    const downRepeat = fsm.transition("POINTER_DOWN");
    assert.equal(downRepeat.accepted, true);
    assert.equal(downRepeat.changed, false);
    assert.equal(downRepeat.generation, 2);

    const release = fsm.transition("RELEASE", downRepeat.generation);
    assert.equal(release.accepted, true);
    assert.equal(release.changed, true);
    assert.equal(release.generation, 3);

    const settled = fsm.transition("SETTLED", release.generation);
    assert.equal(settled.accepted, true);
    assert.equal(settled.changed, true);
    assert.equal(settled.generation, 3);

    const forced = fsm.transition("FORCE_IDLE");
    assert.equal(forced.accepted, true);
    assert.equal(forced.changed, false);
    assert.equal(forced.generation, 4);
  });
});
