import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedOrgContext, isAdminRole } from "@/lib/supabase/org";
import { createAdminClient } from "@/lib/supabase/admin";
import { lookupPincode } from "@/lib/pricing/pincodeGeocoder";
import { normalizeIndianPhone } from "@/lib/phone";

const SettingsUpdateSchema = z.object({
  name: z.string().min(2).max(120),
  owner_name: z.string().min(2).max(100),
  owner_phone: z.string().min(8),
  base_pincode: z.string().regex(/^\d{6}$/),
  base_city: z.string().min(2).max(80),
  negotiation_regular_cap: z.number().min(0).max(50),
  negotiation_new_cap: z.number().min(0).max(50),
  negotiation_steps: z.number().int().min(1).max(6),
  radiusSlabs: z
    .array(
      z.object({
        min_km: z.number().nonnegative(),
        max_km: z.number().positive(),
        freight_fee_inr: z.number().nonnegative(),
        escalate_above_max: z.boolean(),
      })
    )
    .min(1),
});

export async function PATCH(request: Request) {
  const ctx = await getAuthenticatedOrgContext();
  if (!ctx?.organization) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isAdminRole(ctx.role)) {
    return NextResponse.json(
      { error: "Forbidden: owner or admin role required" },
      { status: 403 }
    );
  }

  const body = await request.json();
  const parsed = SettingsUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid settings", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const org = ctx.organization;
  const d = parsed.data;
  const geo = lookupPincode(d.base_pincode);
  const admin = createAdminClient();

  const { error: orgErr } = await admin
    .from("organizations")
    .update({
      name: d.name.trim(),
      owner_name: d.owner_name.trim(),
      owner_phone: normalizeIndianPhone(d.owner_phone),
      base_pincode: d.base_pincode,
      base_city: geo?.city ?? d.base_city.trim(),
      base_lat: geo?.lat ?? org.base_lat,
      base_lng: geo?.lng ?? org.base_lng,
      negotiation_regular_cap: d.negotiation_regular_cap,
      negotiation_new_cap: d.negotiation_new_cap,
      negotiation_steps: d.negotiation_steps,
    })
    .eq("id", org.id);

  if (orgErr) {
    return NextResponse.json({ error: orgErr.message }, { status: 500 });
  }

  await admin
    .from("delivery_radius_slabs")
    .delete()
    .eq("organization_id", org.id);

  const { error: slabErr } = await admin.from("delivery_radius_slabs").insert(
    d.radiusSlabs.map((s) => ({
      organization_id: org.id,
      min_km: s.min_km,
      max_km: s.max_km,
      freight_fee_inr: s.freight_fee_inr,
      escalate_above_max: s.escalate_above_max,
    }))
  );

  if (slabErr) {
    return NextResponse.json({ error: slabErr.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
