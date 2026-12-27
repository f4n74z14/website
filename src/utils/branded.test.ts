import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as fc from "fast-check";
import {
  asClampedScale,
  asMilliseconds,
  asNormalizedProgress,
  asPixels,
  asScrollVelocity,
  clampNormalizedProgress,
} from "./branded";
import { ContractError } from "./contract";

describe("Branded domain smart constructors", () => {
  it("accepts valid finite domain values", () => {
    assert.equal(asPixels(-12.5), -12.5);
    assert.equal(asMilliseconds(0), 0);
    assert.equal(asMilliseconds(350), 350);
    assert.equal(asNormalizedProgress(0), 0);
    assert.equal(asNormalizedProgress(0.42), 0.42);
    assert.equal(asNormalizedProgress(1), 1);
    assert.equal(asClampedScale(1.05, 0.5, 4), 1.05);
    assert.equal(asScrollVelocity(-2.4), -2.4);
  });

  it("rejects out-of-domain or non-finite inputs via DbC requires", () => {
    assert.throws(() => asPixels(Number.NaN), ContractError);
    assert.throws(() => asPixels(Infinity), ContractError);
    assert.throws(() => asMilliseconds(-1), ContractError);
    assert.throws(() => asNormalizedProgress(-0.01), ContractError);
    assert.throws(() => asNormalizedProgress(1.01), ContractError);
    assert.throws(() => asClampedScale(0), ContractError);
    assert.throws(() => asClampedScale(5, 1, 4), ContractError);
    assert.throws(() => asClampedScale(1, -0.5, 2), ContractError);
    assert.throws(() => asClampedScale(1, 2, 1), ContractError);
    assert.throws(() => asClampedScale(1, Number.NaN, 2), ContractError);
    assert.throws(() => asClampedScale(1, 0, Number.NaN), ContractError);
    assert.throws(() => asScrollVelocity(Infinity), ContractError);
  });

  it("clamps arbitrary numbers into [0, 1] NormalizedProgress", () => {
    fc.assert(
      fc.property(fc.double(), raw => {
        const p = clampNormalizedProgress(raw);
        assert.ok(Number.isFinite(p) && p >= 0 && p <= 1);
      }),
      { numRuns: 200 }
    );
  });
});
