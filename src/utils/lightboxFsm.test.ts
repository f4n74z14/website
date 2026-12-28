import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fc from "fast-check";
import { createLightboxFsm, type LightboxEvent } from "./lightboxFsm";

describe("LightboxFsm", () => {
  it("tracks lifecycle and mutually exclusive gesture phases", () => {
    const fsm = createLightboxFsm();
    assert.equal(fsm.getPhase(), "CLOSED");

    const open = fsm.transition("OPEN_START");
    assert.equal(open.accepted, true);
    assert.equal(open.generation, 1);
    assert.equal(fsm.isCurrent(open.generation), true);
    assert.equal(fsm.isCurrent(open.generation - 1), false);
    assert.equal(fsm.isActive(), true);
    assert.equal(fsm.getPhase(), "OPENING");

    const committed = fsm.transition("OPEN_COMMIT");
    assert.equal(committed.accepted, true);
    assert.equal(committed.generation, open.generation);
    assert.equal(fsm.getPhase(), "OPEN");

    assert.equal(fsm.transition("PAN_START").accepted, true);
    assert.equal(fsm.isPanning(), true);
    assert.equal(fsm.isSwiping(), false);
    assert.equal(fsm.transition("SWIPE_START").accepted, false);

    assert.equal(fsm.transition("PINCH_START").accepted, true);
    assert.equal(fsm.isPanning(), false);
    assert.equal(fsm.isSwiping(), false);
    assert.equal(fsm.getPhase(), "PINCHING");

    const gestureEnd = fsm.transition("GESTURE_END");
    assert.equal(gestureEnd.accepted, true);
    assert.equal(gestureEnd.generation, open.generation);
    assert.equal(fsm.getPhase(), "OPEN");

    assert.equal(fsm.transition("SWIPE_START").accepted, true);
    assert.equal(fsm.isSwiping(), true);
    assert.equal(fsm.isPanning(), false);
    assert.equal(fsm.transition("GESTURE_END").accepted, true);

    assert.equal(
      fsm.transition("OPEN_COMMIT", open.generation - 1).accepted,
      false
    );

    const close = fsm.transition("CLOSE_START");
    assert.equal(close.accepted, true);
    assert.equal(close.generation, open.generation + 1);
    assert.equal(fsm.isClosing(), true);
    assert.equal(fsm.isActive(), false);
    assert.equal(fsm.isCurrent(open.generation), false);
    assert.equal(fsm.transition("PAN_START").accepted, false);
    assert.equal(
      fsm.transition("CLOSE_COMMIT", close.generation - 1).accepted,
      false
    );
    assert.equal(fsm.getPhase(), "CLOSING");

    assert.equal(
      fsm.transition("CLOSE_COMMIT", close.generation).accepted,
      true
    );
    assert.equal(fsm.getPhase(), "CLOSED");
    assert.equal(fsm.isActive(), false);

    const reopen = fsm.transition("OPEN_START");
    assert.equal(
      fsm.transition("OPEN_COMMIT", reopen.generation - 1).accepted,
      false
    );
    assert.equal(fsm.getPhase(), "OPENING");
    assert.equal(
      fsm.transition("OPEN_COMMIT", reopen.generation).accepted,
      true
    );
    assert.equal(fsm.getPhase(), "OPEN");
  });

  it("rejects stale CLOSE_COMMIT after FORCE_CLOSE", () => {
    const fsm = createLightboxFsm();
    fsm.transition("OPEN_START");
    fsm.transition("OPEN_COMMIT");
    const close = fsm.transition("CLOSE_START");
    const forced = fsm.transition("FORCE_CLOSE");
    assert.ok(forced.generation > close.generation);
    assert.equal(fsm.getPhase(), "CLOSED");
    assert.equal(
      fsm.transition("CLOSE_COMMIT", close.generation).accepted,
      false
    );
    assert.equal(fsm.isCurrent(close.generation), false);
    assert.equal(fsm.isCurrent(forced.generation), true);
  });

  it("maintains monotonic generation and FORCE_CLOSE convergence under fuzzing", () => {
    const events: LightboxEvent[] = [
      "OPEN_START",
      "OPEN_COMMIT",
      "PAN_START",
      "SWIPE_START",
      "PINCH_START",
      "GESTURE_END",
      "CLOSE_START",
      "CLOSE_COMMIT",
      "FORCE_CLOSE",
    ];
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(...events), { maxLength: 60 }),
        seq => {
          const fsm = createLightboxFsm();
          let prevGen = fsm.getGeneration();
          for (const ev of seq) {
            const res = fsm.transition(ev);
            assert.ok(res.generation >= prevGen);
            prevGen = res.generation;
            assert.equal(fsm.getPhase(), res.phase);
            assert.ok(!(fsm.isPanning() && fsm.isSwiping()));
          }
          fsm.transition("FORCE_CLOSE");
          assert.equal(fsm.getPhase(), "CLOSED");
          assert.equal(fsm.isActive(), false);
          assert.equal(fsm.isClosing(), false);
        }
      ),
      { numRuns: 200 }
    );
  });
});
