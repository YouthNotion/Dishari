import assert from "node:assert/strict";
import { test } from "node:test";
import { dhakaYear } from "../src/lib/date.ts";

test("returns the current year in Bangladesh", () => {
  const date = new Date("2026-06-15T12:00:00.000Z");

  assert.equal(dhakaYear(date), 2026);
});

test("uses the Bangladesh timezone when UTC and Bangladesh have different years", () => {
  const date = new Date("2026-12-31T20:00:00.000Z");

  assert.equal(dhakaYear(date), 2027);
});

test("accepts a date argument for deterministic testing", () => {
  const date = new Date("2025-12-31T17:59:59.000Z");

  assert.equal(dhakaYear(date), 2025);
});
