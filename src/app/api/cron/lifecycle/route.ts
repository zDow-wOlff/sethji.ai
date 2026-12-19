import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { computeEffectiveStatus } from "@/lib/lifecycle/subscription";
import type { Organization } from "@/types/database";

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = request.headers.get("authorization");
  const headerSecret = request.headers.get("x-cron-secret");

  if (
    cronSecret &&
    authHeader !== `Bearer ${cronSecret}` &&
    headerSecret !== cronSecret
  ) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const admin = createAdminClient();
  const { data: orgs, error } = await admin
    .from("organizations")
    .select("id, subscription_status, trial_ends_at, grace_ends_at")
    .neq("subscription_status", "ACTIVE_PAID");

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const now = new Date();
  let updated = 0;

  for (const row of (orgs ?? []) as Pick<
    Organization,
    "id" | "subscription_status" | "trial_ends_at" | "grace_ends_at"
  >[]) {
    const effective = computeEffectiveStatus(
      { ...row, monthly_reply_count: 0, monthly_reply_limit: 1500 },
      now
    );
    if (effective !== row.subscription_status) {
      await admin
        .from("organizations")
        .update({ subscription_status: effective })
        .eq("id", row.id);
      updated++;
    }
  }

  return NextResponse.json({
    ok: true,
    checked: (orgs ?? []).length,
    updated,
    ranAt: now.toISOString(),
  });
}
