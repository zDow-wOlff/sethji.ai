import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedOrgContext, isAdminRole } from "@/lib/supabase/org";
import { createAdminClient } from "@/lib/supabase/admin";
import { generateJsonWithFallback } from "@/lib/ai/geminiClient";
import { ConsignmentSlabSchema } from "@/types/database";

const ExtractedCatalogSchema = z.object({
  items: z
    .array(
      z.object({
        sku_code: z.string().min(1),
        name: z.string().min(1),
        synonyms: z.array(z.string()).default([]),
        unit: z.string().min(1).default("unit"),
        base_price_inr: z.number().nonnegative(),
        consignment_slabs: z.array(ConsignmentSlabSchema).default([]),
      })
    )
    .min(1),
  notes: z.string().optional(),
});

export async function POST(request: Request) {
  const ctx = await getAuthenticatedOrgContext();
  if (!ctx?.organization) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isAdminRole(ctx.role)) {
    return NextResponse.json(
      { error: "Only Owner or Admin can ingest rate sheets" },
      { status: 403 }
    );
  }

  try {
    const formData = await request.formData();
    const file = formData.get("file") as File | null;
    const rawText = (formData.get("textNote") as string | null) ?? "";

    if (!file && !rawText.trim()) {
      return NextResponse.json(
        { error: "Upload a rate sheet image/PDF or enter rate text" },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    let sourceFileUrl: string | null = null;
    const parts: Array<
      | { text: string }
      | { inlineData: { mimeType: string; data: string } }
    > = [];

    if (file) {
      const arrayBuf = await file.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);
      const mimeType = file.type || "image/jpeg";
      const filePath = `${ctx.organization.id}/${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;

      // Best-effort upload to catalog-uploads bucket
      const { error: uploadErr } = await admin.storage
        .from("catalog-uploads")
        .upload(filePath, buffer, { contentType: mimeType, upsert: false });

      if (!uploadErr) {
        sourceFileUrl = filePath;
      } else {
        // Attempt bucket creation once if missing
        await admin.storage.createBucket("catalog-uploads", { public: false });
        const { error: retryErr } = await admin.storage
          .from("catalog-uploads")
          .upload(filePath, buffer, { contentType: mimeType, upsert: false });
        if (!retryErr) {
          sourceFileUrl = filePath;
        }
      }

      parts.push({
        inlineData: {
          mimeType,
          data: buffer.toString("base64"),
        },
      });
    }

    parts.push({
      text: [
        "Extract every B2B product SKU, Indian market synonyms/slang (e.g. '12mm sariya', 'bori', 'patra'), unit (kg/bag/piece/sheet/ton), base price in INR, and any bulk consignment quantity slabs from this rough rate card / handwritten parcha.",
        rawText.trim() ? `Additional owner text note:\n${rawText.trim()}` : "",
        'Return strictly JSON: { "items": [{ "sku_code": "...", "name": "...", "synonyms": ["..."], "unit": "kg", "base_price_inr": 56, "consignment_slabs": [{ "min_qty": 100, "max_qty": 499, "unit_price_inr": 54 }] }], "notes": "..." }',
      ]
        .filter(Boolean)
        .join("\n\n"),
    });

    const { data: extracted, telemetry } = await generateJsonWithFallback(
      {
        contents: [{ role: "user", parts }],
        systemInstruction:
          "You are Nattu Kaka, an expert Indian B2B mandi rate-card parser. Never invent prices not present; normalize SKU codes to uppercase hyphenated tokens.",
        temperature: 0.1,
      },
      ExtractedCatalogSchema
    );

    // Anti-Noise Poisoning Gate: ALWAYS insert as draft_pending_approval
    const rowsToInsert = extracted.items.map((item) => ({
      organization_id: ctx.organization!.id,
      sku_code: item.sku_code.trim().toUpperCase(),
      name: item.name.trim(),
      synonyms: item.synonyms,
      unit: item.unit.trim(),
      base_price_inr: item.base_price_inr,
      consignment_slabs: item.consignment_slabs,
      status: "draft_pending_approval" as const,
      source_file_url: sourceFileUrl,
      approved_by: null,
    }));

    const { data: draftedItems, error: insertErr } = await admin
      .from("catalog_items")
      .upsert(rowsToInsert, { onConflict: "organization_id,sku_code" })
      .select("*");

    if (insertErr) {
      return NextResponse.json({ error: insertErr.message }, { status: 500 });
    }

    // Ensure Nattu Kaka internal conversation exists & post approval summary card
    const { data: existingConv } = await admin
      .from("conversations")
      .select("id")
      .eq("organization_id", ctx.organization.id)
      .eq("chathead", "nattu_kaka")
      .is("customer_id", null)
      .limit(1)
      .maybeSingle();

    let convId = existingConv?.id as string | undefined;
    if (!convId) {
      const { data: newConv } = await admin
        .from("conversations")
        .insert({
          organization_id: ctx.organization.id,
          customer_id: null,
          chathead: "nattu_kaka",
          status: "open",
        })
        .select("id")
        .single();
      convId = newConv?.id;
    }

    if (convId) {
      const summaryLines = extracted.items
        .map(
          (i) =>
            `• ${i.sku_code}: ${i.name} — ₹${i.base_price_inr}/${i.unit}`
        )
        .join("\n");

      await admin.from("messages").insert({
        organization_id: ctx.organization.id,
        conversation_id: convId,
        chathead: "nattu_kaka",
        sender_type: "nattu_kaka",
        sender_name: "Nattu Kaka",
        body: `Sethji, I parsed ${extracted.items.length} draft rate(s) into staging (NOT live yet):\n${summaryLines}\n\nReply "OK" or "👍" (or click Approve in Rate Card) to publish & embed.`,
        metadata: {
          type: "catalog_draft_approval",
          draftCount: extracted.items.length,
          skuCodes: extracted.items.map((i) => i.sku_code.toUpperCase()),
          modelUsed: telemetry.modelUsed,
          latencyMs: telemetry.latencyMs,
        },
      });
    }

    return NextResponse.json({
      ok: true,
      drafts: draftedItems ?? [],
      telemetry,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Vision ingestion failed" },
      { status: 500 }
    );
  }
}
