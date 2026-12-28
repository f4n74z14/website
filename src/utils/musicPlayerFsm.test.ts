import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fc from "fast-check";
import {
  createPlaybackFsm,
  createSeekbarFsm,
  derivePlaybackUiState,
  type PlaybackEvent,
  type SeekbarEvent,
} from "./musicPlayerFsm";

describe("PlaybackFsm", () => {
  it("starts IDLE and tracks valid lifecycle transitions", () => {
    const fsm = createPlaybackFsm();
    assert.equal(fsm.getPhase(), "IDLE");
    assert.equal(fsm.getGeneration(), 0);

    const load = fsm.transition("LOAD_START");
    assert.equal(load.accepted, true);
    assert.equal(load.phase, "RESOLVING");
    assert.equal(load.generation, 1);
    assert.equal(fsm.isCurrent(load.generation), true);
    assert.equal(fsm.isCurrent(load.generation - 1), false);
    assert.equal(fsm.isBusy(), true);
    assert.equal(fsm.isResolving(), true);
    assert.equal(fsm.isBuffering(), false);
    assert.equal(fsm.isFadingOut(), false);
    assert.equal(fsm.hasError(), false);
    assert.equal(
      fsm.deriveUiState({ paused: true, ended: false, hasSrc: false }),
      "loading"
    );

    const stream = fsm.transition("STREAM_START", load.generation);
    assert.equal(stream.accepted, true);
    assert.equal(stream.phase, "BUFFERING");
    assert.equal(fsm.isBusy(), true);
    assert.equal(fsm.isResolving(), false);
    assert.equal(fsm.isBuffering(), true);

    const play = fsm.transition("PLAYING", load.generation);
    assert.equal(play.accepted, true);
    assert.equal(play.phase, "PLAYING");
    assert.equal(fsm.isBusy(), false);
    assert.equal(fsm.isResolving(), false);
    assert.equal(fsm.isBuffering(), false);

    const fade = fsm.transition("FADE_OUT_START", load.generation);
    assert.equal(fade.accepted, true);
    assert.equal(fade.phase, "FADING_OUT");
    assert.equal(fsm.isFadingOut(), true);
    assert.equal(fsm.hasError(), false);

    const done = fsm.transition("FADE_OUT_DONE", load.generation);
    assert.equal(done.accepted, true);
    assert.equal(done.phase, "PAUSED");
    assert.equal(fsm.isFadingOut(), false);

    const err = fsm.transition("ERROR", done.generation);
    assert.equal(err.accepted, true);
    assert.equal(fsm.hasError(), true);
    assert.equal(
      fsm.deriveUiState({ paused: false, ended: false, hasSrc: true }),
      "error"
    );

    const bumped = fsm.nextGeneration();
    assert.equal(bumped, err.generation + 1);
    assert.equal(fsm.getGeneration(), bumped);
    assert.equal(fsm.isCurrent(err.generation), false);
    assert.equal(fsm.isCurrent(bumped), true);
  });

  it("rejects stale generation callbacks after LOAD_START or RESET", () => {
    const fsm = createPlaybackFsm();
    const first = fsm.transition("LOAD_START");
    const second = fsm.transition("LOAD_START");
    assert.ok(second.generation > first.generation);

    assert.equal(fsm.isCurrent(first.generation), false);
    assert.equal(
      fsm.transition("STREAM_START", first.generation).accepted,
      false
    );
    assert.equal(fsm.transition("ERROR", first.generation).accepted, false);
    assert.equal(fsm.getPhase(), "RESOLVING");

    const reset = fsm.transition("RESET");
    assert.equal(reset.phase, "IDLE");
    assert.equal(fsm.isCurrent(second.generation), false);
    assert.equal(
      fsm.transition("STREAM_START", second.generation).accepted,
      false
    );
  });

  it("ignores illegal transitions safely", () => {
    const fsm = createPlaybackFsm();
    assert.equal(fsm.transition("FADE_OUT_DONE").accepted, false);
    assert.equal(fsm.transition("PLAYING").accepted, false);
    assert.equal(fsm.transition("ENDED").accepted, false);
    assert.equal(fsm.getPhase(), "IDLE");
  });

  it("derives UI state consistently for all combinations", () => {
    assert.equal(
      derivePlaybackUiState("ERROR", {
        paused: false,
        ended: false,
        hasSrc: true,
      }),
      "error"
    );
    assert.equal(
      derivePlaybackUiState("RESOLVING", {
        paused: true,
        ended: false,
        hasSrc: false,
      }),
      "loading"
    );
    assert.equal(
      derivePlaybackUiState("BUFFERING", {
        paused: true,
        ended: false,
        hasSrc: true,
      }),
      "loading"
    );
    assert.equal(
      derivePlaybackUiState("FADING_OUT", {
        paused: false,
        ended: false,
        hasSrc: true,
      }),
      "paused"
    );
    assert.equal(
      derivePlaybackUiState("PLAYING", {
        paused: false,
        ended: false,
        hasSrc: true,
      }),
      "playing"
    );
    assert.equal(
      derivePlaybackUiState("IDLE", {
        paused: true,
        ended: false,
        hasSrc: false,
      }),
      "idle"
    );
  });

  it("maintains monotonic generation and RESET convergence under fuzzing", () => {
    const events: PlaybackEvent[] = [
      "LOAD_START",
      "STREAM_START",
      "PLAYING",
      "CAN_PLAY",
      "WAIT_BUFFER",
      "PAUSE",
      "FADE_OUT_START",
      "FADE_OUT_DONE",
      "ENDED",
      "ERROR",
      "RESET",
    ];
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(...events), { maxLength: 60 }),
        seq => {
          const fsm = createPlaybackFsm();
          let prevGen = fsm.getGeneration();
          for (const ev of seq) {
            const res = fsm.transition(ev);
            assert.ok(res.generation >= prevGen);
            prevGen = res.generation;
            assert.equal(fsm.getPhase(), res.phase);
            assert.equal(fsm.getGeneration(), res.generation);
          }
          const reset = fsm.transition("RESET");
          assert.equal(reset.accepted, true);
          assert.equal(fsm.getPhase(), "IDLE");
          assert.equal(fsm.isBusy(), false);
          assert.equal(fsm.hasError(), false);
          assert.equal(fsm.isFadingOut(), false);
        }
      ),
      { numRuns: 200 }
    );
  });
});

describe("SeekbarFsm", () => {
  it("supports tap-spring, drag-commit, and cancel recovery", () => {
    const fsm = createSeekbarFsm();
    assert.equal(fsm.isPointerActive(), false);

    const down = fsm.transition("POINTER_DOWN");
    assert.equal(down.accepted, true);
    assert.equal(down.generation, 1);
    assert.equal(fsm.isCurrent(down.generation), true);
    assert.equal(fsm.isCurrent(down.generation - 1), false);
    assert.equal(fsm.isPointerActive(), true);
    assert.equal(fsm.isDragging(), false);

    const drag = fsm.transition("DRAG_START");
    assert.equal(drag.accepted, true);
    assert.equal(drag.generation, down.generation + 1);
    assert.equal(fsm.isPointerActive(), true);
    assert.equal(fsm.isDragging(), true);

    const dragRepeat = fsm.transition("DRAG_START");
    assert.equal(dragRepeat.accepted, true);
    assert.equal(dragRepeat.generation, drag.generation);

    assert.equal(
      fsm.transition("COMMIT_DRAG", drag.generation - 1).accepted,
      false
    );
    assert.equal(fsm.getPhase(), "DRAGGING");

    assert.equal(fsm.transition("COMMIT_DRAG", drag.generation).accepted, true);
    assert.equal(fsm.getPhase(), "IDLE");
    assert.equal(fsm.isPointerActive(), false);

    assert.equal(fsm.transition("SPRING_SETTLED").accepted, false);

    const tap = fsm.transition("COMMIT_TAP");
    assert.equal(tap.accepted, true);
    assert.equal(fsm.isSpringing(), true);
    assert.equal(
      fsm.transition("SPRING_SETTLED", tap.generation).accepted,
      true
    );
    assert.equal(fsm.getPhase(), "IDLE");
    assert.equal(fsm.isSpringing(), false);
  });

  it("always converges to IDLE on CANCEL under randomized gestures", () => {
    const events: SeekbarEvent[] = [
      "POINTER_DOWN",
      "DRAG_START",
      "COMMIT_TAP",
      "COMMIT_DRAG",
      "SPRING_SETTLED",
      "CANCEL",
    ];
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(...events), { maxLength: 50 }),
        seq => {
          const fsm = createSeekbarFsm();
          let prevGen = fsm.getGeneration();
          for (const ev of seq) {
            const res = fsm.transition(ev);
            assert.ok(res.generation >= prevGen);
            prevGen = res.generation;
          }
          const cancel = fsm.transition("CANCEL");
          assert.equal(cancel.accepted, true);
          assert.equal(fsm.getPhase(), "IDLE");
          assert.equal(fsm.isPointerActive(), false);
          assert.equal(fsm.isDragging(), false);
          assert.equal(fsm.isSpringing(), false);
        }
      ),
      { numRuns: 200 }
    );
  });
});
