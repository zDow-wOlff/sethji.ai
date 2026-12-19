import test from "node:test";
import assert from "node:assert/strict";
import { computeEffectiveStatus, evaluateLifecycle } from "../subscription";
import { normalizeIndianPhone } from "../../phone";

const DAY = 24 * 60 * 60 * 1000;

test("computeEffectiveStatus enforces Day 1-7 Trial, Day 8-22 Grace Failover, Day 23+ Suspended, and Active Paid", () => {
  const now = new Date("2026-12-18T12:00:00Z");
  const base = {
    subscription_status: "TRIAL_ACTIVE" as const,
    monthly_reply_count: 1600,
    monthly_reply_limit: 1500,
  };

  // Trial active
  assert.equal(
    computeEffectiveStatus(
      {
        ...base,
        trial_ends_at: new Date(now.getTime() + 2 * DAY).toISOString(),
        grace_ends_at: new Date(now.getTime() + 17 * DAY).toISOString(),
      },
      now
    ),
    "TRIAL_ACTIVE"
  );

  // Grace failover
  const graceEval = evaluateLifecycle(
    {
      ...base,
      trial_ends_at: new Date(now.getTime() - 2 * DAY).toISOString(),
      grace_ends_at: new Date(now.getTime() + 13 * DAY).toISOString(),
    },
    now
  );
  assert.equal(graceEval.effectiveStatus, "GRACE_FAILOVER");
  assert.equal(graceEval.isFailoverActive, true);
  assert.equal(graceEval.isDashboardBlocked, true);
  assert.equal(graceEval.graceDaysLeft, 13);
  assert.equal(graceEval.overageReplies, 100);
  assert.equal(graceEval.estimatedOverageInr, 60);

  // Suspended cutoff
  const suspendedEval = evaluateLifecycle(
    {
      ...base,
      trial_ends_at: new Date(now.getTime() - 20 * DAY).toISOString(),
      grace_ends_at: new Date(now.getTime() - 1 * DAY).toISOString(),
    },
    now
  );
  assert.equal(suspendedEval.effectiveStatus, "SUSPENDED");
  assert.equal(suspendedEval.isCompletelySuspended, true);
  assert.equal(suspendedEval.isFailoverActive, false);

  // Active paid overrides dates
  assert.equal(
    computeEffectiveStatus(
      {
        ...base,
        subscription_status: "ACTIVE_PAID",
        trial_ends_at: new Date(now.getTime() - 20 * DAY).toISOString(),
        grace_ends_at: new Date(now.getTime() - 1 * DAY).toISOString(),
      },
      now
    ),
    "ACTIVE_PAID"
  );
});

test("normalizeIndianPhone deduplicates 10-digit, 0-prefixed, 91-prefixed, and +91 numbers", () => {
  assert.equal(normalizeIndianPhone("9826011001"), "+919826011001");
  assert.equal(normalizeIndianPhone("09826011001"), "+919826011001");
  assert.equal(normalizeIndianPhone("91 98260-11001"), "+919826011001");
  assert.equal(normalizeIndianPhone("+919826011001"), "+919826011001");
});
