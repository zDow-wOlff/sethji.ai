import { NextResponse } from "next/server";
import { getAuthenticatedOrgContext, isAdminRole } from "@/lib/supabase/org";
import { createAdminClient } from "@/lib/supabase/admin";
import { generateEmbedding768 } from "@/lib/ai/geminiClient";
import type { CatalogItem } from "@/types/database";

export async function POST() {
  const ctx = await getAuthenticatedOrgContext();
  if (!ctx?.organization) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isAdminRole(ctx.role)) {
    return NextResponse.json(
      { error: "Forbidden: Owner or Admin role required" },
      { status: 403 }
    );
  }

  const admin = createAdminClient();
  const { data: missingRows, error } = await admin
    .from("catalog_items")
    .select("*")
    .eq("organization_id", ctx.organization.id)
    .eq("status", "live")
    .is("embedding", null);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const items = (missingRows ?? []) as CatalogItem[];
  let embeddedCount = 0;

  for (const item of items) {
    const text = `${item.sku_code} ${item.name} ${(item.synonyms ?? []).join(" ")} per ${item.unit}`;
    const embedding = await generateEmbedding768(text);
    if (!embedding) continue;

    const { error: updErr } = await admin
      .from("catalog_items")
      .update({ embedding })
      .eq("id", item.id)
      .eq("organization_id", ctx.organization.id);

    if (!updErr) {
      embeddedCount++;
    }
  }

  return NextResponse.json({
    ok: true,
    totalMissing: items.length,
    embeddedCount,
    geminiKeyHealthy: items.length === 0 || embeddedCount > 0,
  });
}
