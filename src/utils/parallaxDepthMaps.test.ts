import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as fc from "fast-check";
import {
  resolveParallaxAsset,
  resolveParallaxDimensions,
  resolveParallaxRenderMode,
} from "./parallaxDepthMaps.ts";

describe("parallaxDepthMaps", () => {
  it("resolves known static, transparent, and animated image assets across dev/prod URLs", () => {
    assert.deepEqual(resolveParallaxAsset("/_astro/maskot.B1c2D3.webp?v=1"), {
      key: "maskot",
      isTransparent: true,
      isAnimated: false,
    });
    assert.deepEqual(
      resolveParallaxAsset("/@fs/app/src/assets/images/tough-choice.webp"),
      {
        key: "tough-choice",
        isTransparent: false,
        isAnimated: false,
      }
    );
    assert.deepEqual(resolveParallaxAsset("/_astro/pingu.XYZ987.avif"), {
      key: null,
      isTransparent: false,
      isAnimated: true,
    });
    assert.deepEqual(resolveParallaxAsset("/media/demo.gif"), {
      key: null,
      isTransparent: false,
      isAnimated: true,
    });
    assert.deepEqual(resolveParallaxAsset({ src: "/images/other.png" }), {
      key: null,
      isTransparent: false,
      isAnimated: false,
    });
  });

  it("forces plain mode for skeleton previews, animated assets, or parallax=false", () => {
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.option(fc.boolean(), { nil: undefined }),
        fc.boolean(),
        (isSkeletonPreview, parallax, isAnimated) => {
          const mode = resolveParallaxRenderMode({
            isSkeletonPreview,
            parallax,
            isAnimated,
          });
          const expected =
            isSkeletonPreview || isAnimated || parallax === false
              ? "plain"
              : "parallax";
          assert.equal(mode, expected);
        }
      )
    );
  });

  it("resolves responsive dimensions preserving aspect ratio and capping default display width", () => {
    assert.deepEqual(
      resolveParallaxDimensions({
        attrW: 480,
        attrH: 480,
        naturalW: 1024,
        naturalH: 1024,
      }),
      { width: 480, height: 480 }
    );
    assert.deepEqual(
      resolveParallaxDimensions({ attrW: 640, naturalW: 1280, naturalH: 720 }),
      { width: 640, height: 360 }
    );
    assert.deepEqual(
      resolveParallaxDimensions({ naturalW: 1920, naturalH: 1080 }),
      { width: 1280, height: 720 }
    );
    assert.deepEqual(resolveParallaxDimensions({}), {});
  });
});
