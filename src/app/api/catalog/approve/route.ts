import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedOrgContext, isAdminRole } from "@/lib/supabase/org";
import { createAdminClient } from "@/lib/supabase/admin";
import { generateEmbedding768 } from "@/lib/ai/geminiClient";
import type { CatalogItem } from "@/types/database";

const ApproveSchema = z.object({
  itemIds: z.array(z.string().uuid()).optional(),
  approveAllDrafts: z.boolean().optional(),
});

export async function POST(request: Request) {
  const ctx = await getAuthenticatedOrgContext();
  if (!ctx?.organization) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isAdminRole(ctx.role)) {
    return NextResponse.json(
      {
        error:
          "Forbidden: Only verified Owner or Admin accounts can push rates live",
      },
      { status: 403 }
    );
  }

  const body = await request.json();
  const parsed = ApproveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const admin = createAdminClient();
  let query = admin
    .from("catalog_items")
    .select("*")
    .eq("organization_id", ctx.organization.id)
    .eq("status", "draft_pending_approval");

  if (parsed.data.itemIds && parsed.data.itemIds.length > 0) {
    query = query.in("id", parsed.data.itemIds);
  } else if (!parsed.data.approveAllDrafts) {
    return NextResponse.json(
      { error: "Specify itemIds or approveAllDrafts: true" },
      { status: 400 }
    );
  }

  const { data: drafts, error: fetchErr } = await query;
  if (fetchErr) {
    return NextResponse.json({ error: fetchErr.message }, { status: 500 });
  }

  const approvedItems: CatalogItem[] = [];
  for (const item of (drafts ?? []) as CatalogItem[]) {
    const embedText = `${item.sku_code} ${item.name} ${(item.synonyms ?? []).join(" ")} per ${item.unit}`;
    const embedding = await generateEmbedding768(embedText);

    const { data: updated, error: updErr } = await admin
      .from("catalog_items")
      .update({
        status: "live",
        approved_by: ctx.user.id,
        ...(embedding ? { embedding } : {}),
      })
      .eq("id", item.id)
      .eq("organization_id", ctx.organization.id)
      .select("*")
      .single();

    if (!updErr && updated) {
      approvedItems.push(updated as CatalogItem);
    }
  }

  return NextResponse.json({
    ok: true,
    approvedCount: approvedItems.length,
    items: approvedItems,
  });
}
