import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { claimWebhookEvent, verifyHmacSha256 } from "@/lib/security/webhook";
import { PRICING_PLANS } from "@/lib/lifecycle/subscription";

export async function POST(request: Request) {
  const rawBody = await request.text();
  const signature = request.headers.get("x-razorpay-signature");
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET ?? "";

  if (!secret) {
    return NextResponse.json(
      { error: "RAZORPAY_WEBHOOK_SECRET is not configured" },
      { status: 503 }
    );
  }

  const valid = verifyHmacSha256({
    rawBody,
    signatureHeader: signature,
    secret,
  });

  if (!valid) {
    return NextResponse.json(
      { error: "Invalid Razorpay signature" },
      { status: 401 }
    );
  }

  let payload: {
    event?: string;
    payload?: {
      payment?: {
        entity?: {
          id?: string;
          notes?: { organization_id?: string; plan_id?: string };
        };
      };
      subscription?: {
        entity?: {
          id?: string;
          plan_id?: string;
          notes?: { organization_id?: string; plan_id?: string };
        };
      };
    };
  };

  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Malformed JSON" }, { status: 400 });
  }

  const subEntity = payload.payload?.subscription?.entity;
  const payEntity = payload.payload?.payment?.entity;
  const entity = subEntity ?? payEntity;
  let orgId = entity?.notes?.organization_id;
  const planId = entity?.notes?.plan_id === "scale" ? "scale" : "growth";
  const eventId = `${payload.event ?? "unknown"}:${entity?.id ?? Date.now()}`;

  const admin = createAdminClient();

  if (!orgId && subEntity?.id) {
    const { data: orgBySub } = await admin
      .from("organizations")
      .select("id")
      .eq("razorpay_subscription_id", subEntity.id)
      .maybeSingle();
    orgId = orgBySub?.id;
  }

  const fresh = await claimWebhookEvent({
    provider: "razorpay",
    eventId,
    organizationId: orgId ?? null,
  });
  if (!fresh) {
    return NextResponse.json({ ok: true, deduplicated: true });
  }

  if (!orgId) {
    return NextResponse.json({ ok: true, ignored: "No organization_id mapped" });
  }

  const eventName = payload.event ?? "";

  if (
    eventName === "payment.captured" ||
    eventName === "subscription.authenticated" ||
    eventName === "subscription.activated"
  ) {
    const plan = PRICING_PLANS[planId];
    await admin
      .from("organizations")
      .update({
        subscription_status: "ACTIVE_PAID",
        plan_tier: plan.id,
        monthly_reply_limit: plan.includedReplies,
        ...(subEntity?.id ? { razorpay_subscription_id: subEntity.id } : {}),
        ...(subEntity?.plan_id ? { razorpay_plan_id: subEntity.plan_id } : {}),
      })
      .eq("id", orgId);
  } else if (eventName === "subscription.charged") {
    const plan = PRICING_PLANS[planId];
    await admin
      .from("organizations")
      .update({
        subscription_status: "ACTIVE_PAID",
        plan_tier: plan.id,
        monthly_reply_limit: plan.includedReplies,
        monthly_reply_count: 0,
        billing_cycle_start: new Date().toISOString(),
        ...(subEntity?.id ? { razorpay_subscription_id: subEntity.id } : {}),
      })
      .eq("id", orgId);
  } else if (
    eventName === "subscription.halted" ||
    eventName === "subscription.pending" ||
    eventName === "subscription.cancelled"
  ) {
    const now = Date.now();
    const DAY = 24 * 60 * 60 * 1000;
    await admin
      .from("organizations")
      .update({
        subscription_status: "GRACE_FAILOVER",
        trial_ends_at: new Date(now - DAY).toISOString(),
        grace_ends_at: new Date(now + 15 * DAY).toISOString(),
      })
      .eq("id", orgId);
  }

  return NextResponse.json({ ok: true });
}
