import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedOrgContext, isAdminRole } from "@/lib/supabase/org";
import { createAdminClient } from "@/lib/supabase/admin";
import { normalizeIndianPhone } from "@/lib/phone";
import { StaffRoleSchema } from "@/types/database";

const StaffUpsertSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().min(1).max(100),
  phone: z.string().min(8),
  role: StaffRoleSchema,
  department_pod: z.string().min(1).max(60).default("General"),
  notify_on_escalation: z.boolean().default(true),
  active: z.boolean().default(true),
});

export async function POST(request: Request) {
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
  const parsed = StaffUpsertSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid staff payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const phone = normalizeIndianPhone(parsed.data.phone);
  const admin = createAdminClient();

  const { data, error } = await admin
    .from("staff_members")
    .upsert(
      {
        organization_id: ctx.organization.id,
        name: parsed.data.name.trim(),
        phone,
        role: parsed.data.role,
        department_pod: parsed.data.department_pod.trim(),
        notify_on_escalation: parsed.data.notify_on_escalation,
        active: parsed.data.active,
      },
      { onConflict: "organization_id,phone" }
    )
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ staff: data });
}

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
  const parsed = StaffUpsertSchema.extend({ id: z.string().uuid() }).safeParse(
    body
  );
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("staff_members")
    .update({
      name: parsed.data.name.trim(),
      phone: normalizeIndianPhone(parsed.data.phone),
      role: parsed.data.role,
      department_pod: parsed.data.department_pod.trim(),
      notify_on_escalation: parsed.data.notify_on_escalation,
      active: parsed.data.active,
    })
    .eq("id", parsed.data.id)
    .eq("organization_id", ctx.organization.id)
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ staff: data });
}

export async function DELETE(request: Request) {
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

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Missing id" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from("staff_members")
    .delete()
    .eq("id", id)
    .eq("organization_id", ctx.organization.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
