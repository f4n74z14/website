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
      fc.property(
        fc.array(
          fc.record({
            id: fc.constantFrom(...tooltipIds),
            action: fc.constantFrom("open", "close", "flipSwitch"),
            jitterMs: fc.constantFrom(-2, -1, 0, 1, 2),
            reopenAtDelta: fc.integer({ min: -2, max: 2 }),
          }),
          { minLength: 5, maxLength: 40 }
        ),
        schedule => {
          const group = createTooltipGroupFsm<string>();
          type PendingTask = {
            atMs: number;
            run: () => void;
          };
          const queue: PendingTask[] = [];
          let nowMs = 0;

          const flushDue = (upToMs: number) => {
            queue.sort((a, b) => a.atMs - b.atMs);
            while (queue.length > 0 && queue[0].atMs <= upToMs) {
              const task = queue.shift()!;
              task.run();
              group.assertInvariants();
            }
          };

          for (const step of schedule) {
            flushDue(nowMs);
            if (step.action === "open") {
              const { generation } = group.requestOpen(step.id);
              queue.push({
                atMs: nowMs + 16 + step.jitterMs,
                run: () => {
                  group.commitOpen(step.id, generation);
                },
              });
            } else if (step.action === "close") {
              const { accepted, generation } = group.requestClose(step.id);
              if (accepted) {
                queue.push({
                  atMs: nowMs + EXIT_MS + step.jitterMs,
                  run: () => {
                    group.commitClose(step.id, generation);
                  },
                });
                // Advance right around the animation completion boundary.
                const reopenTime = nowMs + EXIT_MS + step.reopenAtDelta;
                flushDue(reopenTime);
                nowMs = reopenTime;
                const reopen = group.requestOpen(step.id);
                queue.push({
                  atMs: nowMs + 12,
                  run: () => {
                    group.commitOpen(step.id, reopen.generation);
                  },
                });
                // Right after reopen, tooltip MUST be open-like regardless of stale close!
                assert.equal(group.isOpenLike(step.id), true);
                assert.equal(group.getActive(), step.id);
              }
            } else {
              const { generation } = group.requestOpen(step.id);
              queue.push({
                atMs: nowMs + 20 + step.jitterMs,
                run: () => {
                  group.commitOpen(step.id, generation);
                },
              });
            }
            group.assertInvariants();
            nowMs += Math.max(1, 20 + step.jitterMs);
          }

          flushDue(Number.POSITIVE_INFINITY);
          group.assertInvariants();
          group.forceCloseAll();
          assert.equal(group.getActive(), null);
        }
      ),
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
});
