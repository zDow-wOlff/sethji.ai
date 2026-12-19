import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { lookupPincode } from "@/lib/pricing/pincodeGeocoder";
import { normalizeIndianPhone } from "@/lib/phone";
import { BusinessPersonaSchema, StaffRoleSchema } from "@/types/database";

const OnboardingPayloadSchema = z.object({
  businessName: z.string().min(2).max(120),
  ownerName: z.string().min(2).max(100),
  ownerPhone: z.string().min(8),
  businessPersona: BusinessPersonaSchema.default("mid_20_50"),
  basePincode: z.string().regex(/^\d{6}$/, "Enter a valid 6-digit Indian pincode"),
  baseCity: z.string().min(2).max(80).optional(),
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
  negotiationRegularCap: z.number().min(0).max(50),
  negotiationNewCap: z.number().min(0).max(50),
  negotiationSteps: z.number().int().min(1).max(6),
  staffMembers: z.array(
    z.object({
      name: z.string().min(1),
      phone: z.string().min(8),
      role: StaffRoleSchema,
      department_pod: z.string().min(1).default("General"),
      notify_on_escalation: z.boolean().default(true),
    })
  ),
});

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser();

    if (authErr || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const parsed = OnboardingPayloadSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid onboarding payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const ownerPhone = normalizeIndianPhone(input.ownerPhone);
    const geo = lookupPincode(input.basePincode);
    const baseCity = geo?.city ?? input.baseCity ?? "Indore";
    const baseLat = geo?.lat ?? null;
    const baseLng = geo?.lng ?? null;

    const admin = createAdminClient();

    // Check if user already has an owned org
    const { data: existingOrg } = await admin
      .from("organizations")
      .select("id")
      .eq("owner_user_id", user.id)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    let orgId = (existingOrg?.id as string | undefined) ?? "";

    if (orgId) {
      const { error: updateErr } = await admin
        .from("organizations")
        .update({
          name: input.businessName.trim(),
          owner_name: input.ownerName.trim(),
          owner_phone: ownerPhone,
          business_persona: input.businessPersona,
          base_pincode: input.basePincode,
          base_city: baseCity,
          base_lat: baseLat,
          base_lng: baseLng,
          negotiation_regular_cap: input.negotiationRegularCap,
          negotiation_new_cap: input.negotiationNewCap,
          negotiation_steps: input.negotiationSteps,
          onboarding_completed: true,
        })
        .eq("id", orgId);

      if (updateErr) {
        return NextResponse.json({ error: updateErr.message }, { status: 500 });
      }
    } else {
      const { data: insertedOrg, error: insertErr } = await admin
        .from("organizations")
        .insert({
          owner_user_id: user.id,
          name: input.businessName.trim(),
          owner_name: input.ownerName.trim(),
          owner_phone: ownerPhone,
          business_persona: input.businessPersona,
          base_pincode: input.basePincode,
          base_city: baseCity,
          base_lat: baseLat,
          base_lng: baseLng,
          negotiation_regular_cap: input.negotiationRegularCap,
          negotiation_new_cap: input.negotiationNewCap,
          negotiation_steps: input.negotiationSteps,
          onboarding_completed: true,
        })
        .select("id")
        .single();

      if (insertErr || !insertedOrg) {
        return NextResponse.json(
          { error: insertErr?.message ?? "Failed to create organization" },
          { status: 500 }
        );
      }
      orgId = insertedOrg.id;
    }

    // Replace delivery radius slabs cleanly
    await admin.from("delivery_radius_slabs").delete().eq("organization_id", orgId);
    const slabRows = input.radiusSlabs.map((slab) => ({
      organization_id: orgId,
      min_km: slab.min_km,
      max_km: slab.max_km,
      freight_fee_inr: slab.freight_fee_inr,
      escalate_above_max: slab.escalate_above_max,
    }));
    const { error: slabErr } = await admin
      .from("delivery_radius_slabs")
      .insert(slabRows);
    if (slabErr) {
      return NextResponse.json({ error: slabErr.message }, { status: 500 });
    }

    // Deduplicate staff by normalized phone and ensure owner row exists
    const staffMap = new Map<
      string,
      {
        organization_id: string;
        user_id: string | null;
        name: string;
        phone: string;
        role: "owner" | "admin" | "employee";
        department_pod: string;
        notify_on_escalation: boolean;
        active: boolean;
      }
    >();

    staffMap.set(ownerPhone, {
      organization_id: orgId,
      user_id: user.id,
      name: input.ownerName.trim(),
      phone: ownerPhone,
      role: "owner",
      department_pod: "Management",
      notify_on_escalation: true,
      active: true,
    });

    for (const member of input.staffMembers) {
      const normPhone = normalizeIndianPhone(member.phone);
      if (!normPhone || staffMap.has(normPhone)) continue;
      staffMap.set(normPhone, {
        organization_id: orgId,
        user_id: null,
        name: member.name.trim(),
        phone: normPhone,
        role: member.role,
        department_pod: member.department_pod.trim() || "General",
        notify_on_escalation: member.notify_on_escalation,
        active: true,
      });
    }

    const { error: staffErr } = await admin
      .from("staff_members")
      .upsert(Array.from(staffMap.values()), {
        onConflict: "organization_id,phone",
      });

    if (staffErr) {
      return NextResponse.json({ error: staffErr.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true, organizationId: orgId });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Onboarding error" },
      { status: 500 }
    );
  }
}
