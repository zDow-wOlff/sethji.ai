import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedOrgContext, isAdminRole } from "@/lib/supabase/org";
import { createAdminClient } from "@/lib/supabase/admin";
import { PRICING_PLANS } from "@/lib/lifecycle/subscription";

const CheckoutSchema = z.object({
  planId: z.enum(["growth", "scale"]),
  confirmTestActivation: z.boolean().optional(),
});

export async function POST(request: Request) {
  const ctx = await getAuthenticatedOrgContext();
  if (!ctx?.organization) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isAdminRole(ctx.role)) {
    return NextResponse.json(
      { error: "Only Owner or Admin can upgrade billing plan" },
      { status: 403 }
    );
  }

  const body = await request.json();
  const parsed = CheckoutSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid plan selection" },
      { status: 400 }
    );
  }

  const plan = PRICING_PLANS[parsed.data.planId];
  const rzpKeyId = process.env.RAZORPAY_KEY_ID;
  const rzpKeySecret = process.env.RAZORPAY_KEY_SECRET;
  const rzpPlanId =
    plan.id === "scale"
      ? process.env.RAZORPAY_PLAN_SCALE_ID
      : process.env.RAZORPAY_PLAN_GROWTH_ID;

  // 1. True Razorpay Subscriptions (UPI AutoPay) when plan IDs + keys are configured
  if (rzpKeyId && rzpKeySecret && !parsed.data.confirmTestActivation) {
    const auth = Buffer.from(`${rzpKeyId}:${rzpKeySecret}`).toString("base64");

    if (rzpPlanId) {
      const subRes = await fetch("https://api.razorpay.com/v1/subscriptions", {
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          plan_id: rzpPlanId,
          total_count: 12,
          quantity: 1,
          customer_notify: 1,
          notes: {
            organization_id: ctx.organization.id,
            plan_id: plan.id,
          },
        }),
      });

      const subJson = (await subRes.json()) as {
        id?: string;
        short_url?: string;
        status?: string;
        error?: { description?: string };
      };

      if (!subRes.ok || !subJson.id) {
        return NextResponse.json(
          {
            error:
              subJson.error?.description ??
              "Razorpay subscription creation failed",
          },
          { status: 502 }
        );
      }

      const admin = createAdminClient();
      try {
        await admin
          .from("organizations")
          .update({
            razorpay_subscription_id: subJson.id,
            razorpay_plan_id: rzpPlanId,
          })
          .eq("id", ctx.organization.id);
      } catch {
        // Ignore if 003 column not yet migrated
      }

      return NextResponse.json({
        mode: "razorpay_subscription",
        keyId: rzpKeyId,
        subscriptionId: subJson.id,
        shortUrl: subJson.short_url ?? null,
        plan,
      });
    }

    // Fallback to Razorpay Order if Plan IDs aren't configured yet
    const orderRes = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: plan.monthlyPriceInr * 100,
        currency: "INR",
        receipt: `sethji_${ctx.organization.id.slice(0, 8)}_${Date.now()}`,
        notes: {
          organization_id: ctx.organization.id,
          plan_id: plan.id,
        },
      }),
    });

    const orderJson = (await orderRes.json()) as {
      id?: string;
      amount?: number;
      currency?: string;
      error?: { description?: string };
    };

    if (!orderRes.ok || !orderJson.id) {
      return NextResponse.json(
        {
          error:
            orderJson.error?.description ?? "Razorpay order creation failed",
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      mode: "razorpay_live_test",
      keyId: rzpKeyId,
      orderId: orderJson.id,
      amountPaise: orderJson.amount,
      plan,
    });
  }

  // 2. Localhost Sandbox / Test Mode activation
  if (process.env.NODE_ENV !== "development" && !rzpKeyId) {
    return NextResponse.json(
      { error: "Razorpay credentials not configured" },
      { status: 503 }
    );
  }

  const admin = createAdminClient();
  const baseUpdate = {
    subscription_status: "ACTIVE_PAID" as const,
    plan_tier: plan.id,
  };

  const { error: extErr } = await admin
    .from("organizations")
    .update({
      ...baseUpdate,
      monthly_reply_limit: plan.includedReplies,
      billing_cycle_start: new Date().toISOString(),
    })
    .eq("id", ctx.organization.id);

  if (extErr) {
    const { error: baseErr } = await admin
      .from("organizations")
      .update(baseUpdate)
      .eq("id", ctx.organization.id);
    if (baseErr) {
      return NextResponse.json({ error: baseErr.message }, { status: 500 });
    }
  }

  return NextResponse.json({
    mode: "sandbox_activated",
    ok: true,
    plan,
    subscription_status: "ACTIVE_PAID",
  });
}
