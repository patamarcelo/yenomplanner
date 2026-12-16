import test from "node:test";
import assert from "node:assert/strict";
import { monthlySeriesLastDay, monthlySeriesValue } from "../src/utils/monthlySeriesRange.js";

const today = new Date(2026, 11, 16, 12);
test("open, closed and future months have independent endpoints", () => {
  assert.equal(monthlySeriesLastDay("2026-12", today), 16);
  assert.equal(monthlySeriesLastDay("2026-11", today), 30);
  assert.equal(monthlySeriesLastDay("2026-10", today), 31);
  assert.equal(monthlySeriesLastDay("2027-01", today), 0);
  assert.equal(monthlySeriesLastDay("2026-02", today), 28);
  assert.equal(monthlySeriesLastDay("2024-02", today), 29);
});
test("valid days retain zero and cumulative value; future or nonexistent days are null", () => {
  const days = Array.from({length:31}, (_, i) => ({value:i === 7 ? 300 : 0, cumulative:i >= 7 ? 300 : 0}));
  assert.equal(monthlySeriesValue(days, 7, 16, "value"), 0);
  assert.equal(monthlySeriesValue(days, 8, 16, "value"), 300);
  assert.equal(monthlySeriesValue(days, 16, 16), 300);
  assert.equal(monthlySeriesValue(days, 17, 16), null);
  assert.equal(monthlySeriesValue(days, 17, 16, "value"), null);
  assert.equal(monthlySeriesValue(days, 31, 30), null);
  assert.equal(monthlySeriesValue(days, 1, 0), null);
  assert.equal(monthlySeriesValue([], 1, 30), null);
});
