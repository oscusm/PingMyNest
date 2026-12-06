import { test } from "node:test";
import assert from "node:assert/strict";
import { checksToDuration, dayLevel, formatUptime, headline, incidentDuration, uptimeOver } from "./status.ts";

test("day levels", () => {
  assert.equal(dayLevel({ up: 0, degraded: 0, down: 0, uptime: null }), "none");
  assert.equal(dayLevel({ up: 1440, degraded: 0, down: 0, uptime: 1 }), "ok");
  assert.equal(dayLevel({ up: 1400, degraded: 40, down: 0, uptime: 1 }), "minor");
  assert.equal(dayLevel({ up: 1435, degraded: 0, down: 5, uptime: 1435 / 1440 }), "minor");
  assert.equal(dayLevel({ up: 1340, degraded: 0, down: 100, uptime: 1340 / 1440 }), "major");
});

test("uptime never rounds up to 100%", () => {
  assert.equal(formatUptime(1), "100%");
  assert.equal(formatUptime(0.99999), "99.99%");
  assert.equal(formatUptime(0.5), "50.00%");
  assert.equal(formatUptime(null), "No data");
});

test("durations", () => {
  assert.equal(checksToDuration(3, 300), "15 min");
  assert.equal(checksToDuration(125, 60), "2 h 5 min");
  assert.equal(checksToDuration(0, 60), "under a minute");
  assert.equal(incidentDuration("2026-12-01T00:00:00Z", "2026-12-01T01:00:00Z"), "1 h");
  assert.equal(incidentDuration("2026-12-01T00:00:00Z", null), "ongoing");
});

test("uptime over the last n days", () => {
  const days = [
    { up: 0, degraded: 0, down: 10, uptime: 0 },
    { up: 9, degraded: 0, down: 1, uptime: 0.9 },
  ];
  assert.equal(uptimeOver(days, 1), 0.9);
  assert.equal(uptimeOver(days, 2), 0.45);
  assert.equal(uptimeOver([], 30), null);
});

test("headline", () => {
  assert.equal(headline("up", []), "All systems operational");
  assert.equal(headline("down", ["Class Search"]), "Outage: Class Search");
  assert.equal(headline("degraded", ["A", "B", "C"]), "Degraded performance: A, B, and C");
});
