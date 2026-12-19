import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedOrgContext } from "@/lib/supabase/org";
import { createAdminClient } from "@/lib/supabase/admin";

const TimeTravelSchema = z.object({
  mode: z.enum(["day_3", "day_10", "day_23", "paid"]),
});

export async function POST(request: Request) {
  if (process.env.NODE_ENV !== "development") {
    return NextResponse.json(
      { error: "Dev time-travel is disabled outside development" },
      { status: 403 }
    );
  }

  const ctx = await getAuthenticatedOrgContext();
  if (!ctx?.organization) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json();
  const parsed = TimeTravelSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid mode" }, { status: 400 });
  }

  const now = Date.now();
  const DAY = 24 * 60 * 60 * 1000;
  const admin = createAdminClient();

  let updates: Record<string, unknown>;
  switch (parsed.data.mode) {
    case "day_3":
      updates = {
        subscription_status: "TRIAL_ACTIVE",
        trial_starts_at: new Date(now - 3 * DAY).toISOString(),
        trial_ends_at: new Date(now + 4 * DAY).toISOString(),
        grace_ends_at: new Date(now + 19 * DAY).toISOString(),
        plan_tier: "trial",
      };
      break;
    case "day_10":
      updates = {
        subscription_status: "GRACE_FAILOVER",
        trial_starts_at: new Date(now - 10 * DAY).toISOString(),
        trial_ends_at: new Date(now - 3 * DAY).toISOString(),
        grace_ends_at: new Date(now + 12 * DAY).toISOString(),
        plan_tier: "trial",
      };
      break;
    case "day_23":
      updates = {
        subscription_status: "SUSPENDED",
        trial_starts_at: new Date(now - 23 * DAY).toISOString(),
        trial_ends_at: new Date(now - 16 * DAY).toISOString(),
        grace_ends_at: new Date(now - 1 * DAY).toISOString(),
        plan_tier: "trial",
      };
      break;
    case "paid":
      updates = {
        subscription_status: "ACTIVE_PAID",
        trial_starts_at: new Date(now - 15 * DAY).toISOString(),
        trial_ends_at: new Date(now - 8 * DAY).toISOString(),
        grace_ends_at: new Date(now + 7 * DAY).toISOString(),
        plan_tier: "growth",
      };
      break;
  }

  const { error } = await admin
    .from("organizations")
    .update(updates)
    .eq("id", ctx.organization.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, mode: parsed.data.mode });
}
