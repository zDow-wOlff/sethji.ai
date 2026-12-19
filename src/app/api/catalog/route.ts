import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedOrgContext, isAdminRole } from "@/lib/supabase/org";
import { createAdminClient } from "@/lib/supabase/admin";
import { ConsignmentSlabSchema } from "@/types/database";

const CreateItemSchema = z.object({
  sku_code: z.string().min(1).max(64),
  name: z.string().min(1).max(160),
  synonyms: z.array(z.string()).default([]),
  unit: z.string().min(1).default("unit"),
  base_price_inr: z.number().nonnegative(),
  consignment_slabs: z.array(ConsignmentSlabSchema).default([]),
  status: z.enum(["draft_pending_approval", "live"]).default("live"),
});

const UpdateItemSchema = z.object({
  id: z.string().uuid(),
  sku_code: z.string().min(1).max(64).optional(),
  name: z.string().min(1).max(160).optional(),
  synonyms: z.array(z.string()).optional(),
  unit: z.string().min(1).optional(),
  base_price_inr: z.number().nonnegative().optional(),
  consignment_slabs: z.array(ConsignmentSlabSchema).optional(),
  status: z.enum(["draft_pending_approval", "live"]).optional(),
});

export async function GET() {
  const ctx = await getAuthenticatedOrgContext();
  if (!ctx?.organization) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("catalog_items")
    .select("*")
    .eq("organization_id", ctx.organization.id)
    .order("updated_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ items: data ?? [] });
}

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
  const parsed = CreateItemSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid SKU payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("catalog_items")
    .upsert(
      {
        organization_id: ctx.organization.id,
        sku_code: parsed.data.sku_code.trim().toUpperCase(),
        name: parsed.data.name.trim(),
        synonyms: parsed.data.synonyms,
        unit: parsed.data.unit.trim(),
        base_price_inr: parsed.data.base_price_inr,
        consignment_slabs: parsed.data.consignment_slabs,
        status: parsed.data.status,
        approved_by: parsed.data.status === "live" ? ctx.user.id : null,
      },
      { onConflict: "organization_id,sku_code" }
    )
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ item: data });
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
  const parsed = UpdateItemSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid update payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { id, ...fields } = parsed.data;
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("catalog_items")
    .update({
      ...fields,
      ...(fields.status === "live" ? { approved_by: ctx.user.id } : {}),
    })
    .eq("id", id)
    .eq("organization_id", ctx.organization.id)
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ item: data });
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
    .from("catalog_items")
    .delete()
    .eq("id", id)
    .eq("organization_id", ctx.organization.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
