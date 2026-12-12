const assert = require("node:assert/strict");
const { getDailyCollectionSummary } = require("../src/dashboard");
const { getFinanceDailySummary } = require("../src/financeReport");

// Fixed reference day: 2026-12-13T12:00:00+05:30 (2026-12-13T06:30:00Z)
const NOW_ISO = "2026-12-13T06:30:00.000Z";

const SAMPLE_PAYMENTS = [
  // Yesterday 23:00 IST = 2026-12-12T17:30:00Z (must be EXCLUDED)
  { id: 1, amount_inr: 4000, status: "SUCCESS", channel: "UPI", paid_at: "2026-12-12T17:30:00.000Z" },
  // Today 02:00 IST = 2026-12-12T20:30:00Z (NACH autopay batch, must be INCLUDED)
  { id: 2, amount_inr: 7000, status: "SUCCESS", channel: "NACH", paid_at: "2026-12-12T20:30:00.000Z" },
  // Today 10:00 IST = 2026-12-13T04:30:00Z (SUCCESS, must be INCLUDED)
  { id: 3, amount_inr: 3000, status: "SUCCESS", channel: "UPI", paid_at: "2026-12-13T04:30:00.000Z" },
  // Today 10:30 IST = REVERSED (must be EXCLUDED)
  { id: 4, amount_inr: 2500, status: "REVERSED", channel: "UPI", paid_at: "2026-12-13T05:00:00.000Z" },
  // Today 11:00 IST = PENDING (must be EXCLUDED)
  { id: 5, amount_inr: 1500, status: "PENDING", channel: "CASH", paid_at: "2026-12-13T05:30:00.000Z" },
  // Today 11:30 IST = FAILED (must be EXCLUDED)
  { id: 6, amount_inr: 1000, status: "FAILED", channel: "UPI", paid_at: "2026-12-13T06:00:00.000Z" },
];

const tests = [
  {
    name: "excludes REVERSED payments",
    fn: () => {
      const res = getDailyCollectionSummary(
        [
          { id: 1, amount_inr: 3000, status: "SUCCESS", paid_at: "2026-12-13T04:30:00.000Z" },
          { id: 2, amount_inr: 2500, status: "REVERSED", paid_at: "2026-12-13T05:00:00.000Z" },
        ],
        NOW_ISO
      );
      assert.equal(res.collected, 3000);
    },
  },
  {
    name: "excludes PENDING payments",
    fn: () => {
      const res = getDailyCollectionSummary(
        [
          { id: 1, amount_inr: 3000, status: "SUCCESS", paid_at: "2026-12-13T04:30:00.000Z" },
          { id: 2, amount_inr: 1500, status: "PENDING", paid_at: "2026-12-13T05:30:00.000Z" },
        ],
        NOW_ISO
      );
      assert.equal(res.collected, 3000);
    },
  },
  {
    name: "includes payments made between 00:00 and 05:30 IST (autopay batch)",
    fn: () => {
      const res = getDailyCollectionSummary(
        [
          { id: 1, amount_inr: 7000, status: "SUCCESS", paid_at: "2026-12-12T20:30:00.000Z" },
        ],
        NOW_ISO
      );
      assert.equal(res.collected, 7000);
    },
  },
  {
    name: "excludes yesterday's payments made at 23:00 IST",
    fn: () => {
      const res = getDailyCollectionSummary(
        [
          { id: 1, amount_inr: 4000, status: "SUCCESS", paid_at: "2026-12-12T17:30:00.000Z" },
          { id: 2, amount_inr: 3000, status: "SUCCESS", paid_at: "2026-12-13T04:30:00.000Z" },
        ],
        NOW_ISO
      );
      assert.equal(res.collected, 3000);
    },
  },
  {
    name: "matches financeReport for the seeded day",
    fn: () => {
      const dash = getDailyCollectionSummary(SAMPLE_PAYMENTS, NOW_ISO);
      const fin = getFinanceDailySummary(SAMPLE_PAYMENTS, NOW_ISO);
      assert.equal(dash.collected, fin.collected);
    },
  },
];

module.exports = { tests };
