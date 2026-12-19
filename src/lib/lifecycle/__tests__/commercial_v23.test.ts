import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { evaluateLifecycle } from "../subscription";
import { verifyHmacSha256 } from "../../security/webhook";

test("evaluateLifecycle computes 80% and 100% overage cap thresholds accurately", () => {
  const future = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

  // 2000 overage replies * 0.60 = ₹1,200 (80% of ₹1,500 cap)
  const at80 = evaluateLifecycle({
    subscription_status: "ACTIVE_PAID",
    trial_ends_at: future,
    grace_ends_at: future,
    monthly_reply_count: 3500,
    monthly_reply_limit: 1500,
  });
  assert.equal(at80.overageReplies, 2000);
  assert.equal(at80.estimatedOverageInr, 1200);

  // 2500 overage replies * 0.60 = ₹1,500 (100% of ₹1,500 cap)
  const at100 = evaluateLifecycle({
    subscription_status: "ACTIVE_PAID",
    trial_ends_at: future,
    grace_ends_at: future,
    monthly_reply_count: 4000,
    monthly_reply_limit: 1500,
  });
  assert.equal(at100.estimatedOverageInr, 1500);
});

test("Razorpay subscription webhook signature verification validates raw body", () => {
  const secret = "rzp_webhook_secret_test";
  const body = JSON.stringify({
    event: "subscription.charged",
    payload: {
      subscription: {
        entity: {
          id: "sub_Test123",
          notes: { organization_id: "org-1", plan_id: "scale" },
        },
      },
    },
  });
  const sig = crypto.createHmac("sha256", secret).update(body, "utf8").digest("hex");

  assert.equal(
    verifyHmacSha256({ rawBody: body, signatureHeader: sig, secret }),
    true
  );
  assert.equal(
    verifyHmacSha256({ rawBody: body + "x", signatureHeader: sig, secret }),
    false
  );
});
