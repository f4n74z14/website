import test from "node:test";
import assert from "node:assert/strict";
import {
  getOrthodoxEaster,
  getSeasonalParticleCount,
  getWesternEaster,
  isSeasonId,
  resolveSeason,
} from "./season";

test("getOrthodoxEaster matches known Orthodox Easter dates", () => {
  assert.deepEqual(getOrthodoxEaster(2024), { month: 5, day: 5 });
  assert.deepEqual(getOrthodoxEaster(2025), { month: 4, day: 20 });
  assert.deepEqual(getOrthodoxEaster(2026), { month: 4, day: 12 });
  assert.deepEqual(getOrthodoxEaster(2027), { month: 5, day: 2 });
});

test("getWesternEaster matches known Western Easter dates", () => {
  assert.deepEqual(getWesternEaster(2024), { month: 3, day: 31 });
  assert.deepEqual(getWesternEaster(2025), { month: 4, day: 20 });
  assert.deepEqual(getWesternEaster(2026), { month: 4, day: 5 });
  assert.deepEqual(getWesternEaster(2027), { month: 3, day: 28 });
});

test("resolveSeason matches popular holiday windows", () => {
  assert.equal(resolveSeason(new Date(2026, 11, 20), "ru"), "new-year");
  assert.equal(resolveSeason(new Date(2027, 0, 7), "ru"), "new-year");
  assert.equal(resolveSeason(new Date(2027, 0, 11), "ru"), null);

  assert.equal(resolveSeason(new Date(2026, 1, 14), "en"), "valentine");
  assert.equal(resolveSeason(new Date(2026, 2, 8), "ru"), "spring");
  assert.equal(resolveSeason(new Date(2026, 9, 31), "en"), "halloween");
  assert.equal(resolveSeason(new Date(2026, 10, 1), "ru"), "halloween");
  assert.equal(resolveSeason(new Date(2026, 10, 2), "ru"), null);

  // Orthodox Easter (2026-04-12) vs Western Easter (2026-04-05)
  assert.equal(resolveSeason(new Date(2026, 3, 12), "ru"), "easter");
  assert.equal(resolveSeason(new Date(2026, 3, 5), "ru"), null);
  assert.equal(resolveSeason(new Date(2026, 3, 5), "en"), "easter");
  assert.equal(resolveSeason(new Date(2026, 3, 12), "en"), null);
});

test("resolveSeason honors explicit overrides and ignores invalid values", () => {
  const ordinary = new Date(2026, 5, 15);
  assert.equal(resolveSeason(ordinary, "ru"), null);
  assert.equal(resolveSeason(ordinary, "ru", "halloween"), "halloween");
  assert.equal(resolveSeason(ordinary, "ru", "spark"), "spark");
  assert.equal(resolveSeason(new Date(2026, 11, 25), "ru", "none"), null);
  assert.equal(resolveSeason(ordinary, "ru", "unknown-id"), null);
  assert.equal(isSeasonId("easter"), true);
  assert.equal(isSeasonId("invalid"), false);
});

test("getSeasonalParticleCount scales down cleanly on mobile viewports", () => {
  assert.equal(getSeasonalParticleCount("new-year", false), 24);
  assert.equal(getSeasonalParticleCount("new-year", true), 14);
  assert.ok(
    getSeasonalParticleCount("halloween", true) <
      getSeasonalParticleCount("halloween", false)
  );
  assert.ok(
    getSeasonalParticleCount("spark", true) <
      getSeasonalParticleCount("spark", false)
  );
});
