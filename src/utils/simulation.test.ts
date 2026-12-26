import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createSeededPrng,
  createVirtualClock,
  formatFsmTrace,
} from "./simulation";
import { createLightboxFsm } from "./lightboxFsm";
import { createPlaybackFsm, createSeekbarFsm } from "./musicPlayerFsm";
import { createOverlayFsm, createPressFsm } from "./overlayFsm";

describe("Deterministic Simulation Testing (DST) harness", () => {
  it("runs VirtualClock tasks in deterministic chronological + FIFO tie-break order", () => {
    const clock = createVirtualClock(100);
    const order: string[] = [];

    clock.schedule(20, () => order.push("b1"));
    clock.schedule(20, () => order.push("b2"));
    clock.schedule(5, () => {
      order.push("a");
      clock.schedule(10, () => order.push("a-followup"));
    });

    assert.equal(clock.pendingCount(), 3);
    assert.equal(clock.advanceBy(15), 2);
    assert.deepEqual(order, ["a", "a-followup"]);
    assert.equal(clock.now(), 115);

    assert.equal(clock.flushAll(), 2);
    assert.deepEqual(order, ["a", "a-followup", "b1", "b2"]);
    assert.equal(clock.now(), 120);
  });

  it("reproduces identical sequences for identical seeds in Mulberry32 PRNG", () => {
    const prngA = createSeededPrng(0xc0ffee42);
    const prngB = createSeededPrng(0xc0ffee42);
    const seqA = Array.from({ length: 20 }, () => prngA.nextInt(-2, 2));
    const seqB = Array.from({ length: 20 }, () => prngB.nextInt(-2, 2));
    assert.deepEqual(seqA, seqB);
    assert.equal(prngA.pick(["x", "y", "z"]) !== undefined, true);
  });
});

describe("FSM Execution Trace Snapshots", () => {
  it("locks tooltip open -> close -> reopen-from-closing -> open trace", () => {
    const fsm = createOverlayFsm("tooltip-trace", { strict: true });
    const start = fsm.getState();
    const events = [
      "OPEN_START",
      "OPEN_COMMIT",
      "CLOSE_START",
      "REOPEN_FROM_CLOSING",
      "OPEN_COMMIT",
      "FORCE_CLOSE",
    ] as const;

    const steps = events.map(event => {
      const res = fsm.transition(event);
      assert.equal(res.accepted, true);
      return { event, to: res.state };
    });

    assert.equal(
      formatFsmTrace(start, steps),
      "CLOSED -[OPEN_START]-> OPENING -[OPEN_COMMIT]-> OPEN -[CLOSE_START]-> CLOSING -[REOPEN_FROM_CLOSING]-> OPENING -[OPEN_COMMIT]-> OPEN -[FORCE_CLOSE]-> CLOSED"
    );
  });

  it("locks press-and-hold -> release -> re-press -> force-idle trace", () => {
    const fsm = createPressFsm();
    const start = fsm.getState();
    const events = [
      "POINTER_DOWN",
      "RELEASE",
      "POINTER_DOWN",
      "RELEASE",
      "SETTLED",
      "FORCE_IDLE",
    ] as const;

    const steps = events.map(event => {
      const res = fsm.transition(event);
      assert.equal(res.accepted, true);
      return { event, to: res.state };
    });

    assert.equal(
      formatFsmTrace(start, steps),
      "IDLE -[POINTER_DOWN]-> PRESSED -[RELEASE]-> RELEASING -[POINTER_DOWN]-> PRESSED -[RELEASE]-> RELEASING -[SETTLED]-> IDLE -[FORCE_IDLE]-> IDLE"
    );
  });

  it("locks lightbox gesture lifecycle and music player / seekbar traces", () => {
    const lb = createLightboxFsm();
    const lbStart = lb.getPhase();
    const lbEvents = [
      "OPEN_START",
      "OPEN_COMMIT",
      "PAN_START",
      "PINCH_START",
      "GESTURE_END",
      "CLOSE_START",
      "CLOSE_COMMIT",
    ] as const;
    assert.equal(
      formatFsmTrace(
        lbStart,
        lbEvents.map(event => ({
          event,
          to: lb.transition(event).phase,
        }))
      ),
      "CLOSED -[OPEN_START]-> OPENING -[OPEN_COMMIT]-> OPEN -[PAN_START]-> PANNING -[PINCH_START]-> PINCHING -[GESTURE_END]-> OPEN -[CLOSE_START]-> CLOSING -[CLOSE_COMMIT]-> CLOSED"
    );

    const pb = createPlaybackFsm();
    const pbStart = pb.getPhase();
    const pbEvents = [
      "LOAD_START",
      "STREAM_START",
      "PLAYING",
      "FADE_OUT_START",
      "FADE_OUT_DONE",
    ] as const;
    assert.equal(
      formatFsmTrace(
        pbStart,
        pbEvents.map(event => ({
          event,
          to: pb.transition(event).phase,
        }))
      ),
      "IDLE -[LOAD_START]-> RESOLVING -[STREAM_START]-> BUFFERING -[PLAYING]-> PLAYING -[FADE_OUT_START]-> FADING_OUT -[FADE_OUT_DONE]-> PAUSED"
    );

    const sb = createSeekbarFsm();
    const sbStart = sb.getPhase();
    const sbEvents = [
      "POINTER_DOWN",
      "DRAG_START",
      "COMMIT_DRAG",
      "COMMIT_TAP",
      "SPRING_SETTLED",
    ] as const;
    assert.equal(
      formatFsmTrace(
        sbStart,
        sbEvents.map(event => ({
          event,
          to: sb.transition(event).phase,
        }))
      ),
      "IDLE -[POINTER_DOWN]-> PENDING_TAP -[DRAG_START]-> DRAGGING -[COMMIT_DRAG]-> IDLE -[COMMIT_TAP]-> SPRINGING -[SPRING_SETTLED]-> IDLE"
    );
  });
});
