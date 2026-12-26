import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as fc from "fast-check";
import {
  SUPER_HOVER_SELECTOR,
  SUPER_HOVER_SELECTORS,
  resolveSuperHoverOptions,
} from "./superHoverConfig.ts";

describe("superHoverConfig", () => {
  it("disables super-hover on coarse / no-hover devices", () => {
    assert.deepEqual(
      resolveSuperHoverOptions({
        hasHover: false,
        prefersReducedMotion: false,
      }),
      { enabled: false, sweptHitTest: false }
    );
    assert.deepEqual(
      resolveSuperHoverOptions({ hasHover: false, prefersReducedMotion: true }),
      { enabled: false, sweptHitTest: false }
    );
  });

  it("disables sweptHitTest under prefers-reduced-motion while keeping hover enabled", () => {
    assert.deepEqual(
      resolveSuperHoverOptions({ hasHover: true, prefersReducedMotion: false }),
      { enabled: true, sweptHitTest: true }
    );
    assert.deepEqual(
      resolveSuperHoverOptions({ hasHover: true, prefersReducedMotion: true }),
      { enabled: true, sweptHitTest: false }
    );
  });

  it("includes key interactive selectors and non-empty composite selector string", () => {
    assert.ok(SUPER_HOVER_SELECTORS.includes("m3e-card.m3-card-host"));
    assert.ok(SUPER_HOVER_SELECTORS.includes("m3e-assist-chip.tag-chip-m3e"));
    assert.ok(SUPER_HOVER_SELECTORS.includes("[data-toc-nav] a"));
    assert.ok(SUPER_HOVER_SELECTORS.includes(".pagefind-ui__result"));
    assert.equal(SUPER_HOVER_SELECTOR, SUPER_HOVER_SELECTORS.join(", "));
  });

  it("satisfies sweptHitTest === (hasHover && !prefersReducedMotion) across all boolean states", () => {
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.boolean(),
        (hasHover, prefersReducedMotion) => {
          const res = resolveSuperHoverOptions({
            hasHover,
            prefersReducedMotion,
          });
          assert.equal(res.enabled, hasHover);
          assert.equal(res.sweptHitTest, hasHover && !prefersReducedMotion);
        }
      )
    );
  });
});
