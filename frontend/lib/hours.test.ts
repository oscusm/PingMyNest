import { test } from "node:test";
import assert from "node:assert/strict";
import { centralMinutes, formatSpan, segments, toMinutes } from "./hours.ts";

test("toMinutes", () => {
  assert.equal(toMinutes("06:00"), 360);
  assert.equal(toMinutes("22:30"), 1350);
});

test("centralMinutes reads campus time, not the device's", () => {
  // 2026-12-20 18:30 UTC is 12:30 PM in Hattiesburg (CST, UTC-6)
  assert.equal(centralMinutes(Date.UTC(2026, 11, 20, 18, 30)), 12 * 60 + 30);
});

test("formatSpan", () => {
  assert.equal(formatSpan(45), "45 min");
  assert.equal(formatSpan(80), "1 hr 20 min");
  assert.equal(formatSpan(180), "3 hr");
});

test("segments place windows on a 5 AM to midnight bar", () => {
  const span = 19 * 60;
  assert.deepEqual(segments([{ opens: "05:00", closes: "00:00" }]), [{ left: 0, width: 1 }]);
  const [s] = segments([{ opens: "14:00", closes: "18:00" }]);
  assert.equal(s.left, (14 * 60 - 300) / span);
  assert.equal(s.width, 240 / span);
  // overnight runs to the end; before 5 AM is clipped
  const [late] = segments([{ opens: "22:00", closes: "02:00" }]);
  assert.equal(late.left + late.width, 1);
  assert.deepEqual(segments([{ opens: "01:00", closes: "04:00" }]), []);
});
