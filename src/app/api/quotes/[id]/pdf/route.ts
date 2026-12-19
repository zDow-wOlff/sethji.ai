import { NextResponse } from "next/server";
import { getAuthenticatedOrgContext } from "@/lib/supabase/org";
import { createAdminClient } from "@/lib/supabase/admin";
import { generateProformaPdfBytes } from "@/lib/quotes/renderProformaPdf";
import type { Customer, Quote } from "@/types/database";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const ctx = await getAuthenticatedOrgContext();
  if (!ctx?.organization) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const admin = createAdminClient();

  let quote: Quote | null = null;
  let customer: Customer | null = null;

  // 1. Primary lookup in `quotes` ledger table (Migration 003)
  try {
    const { data: quoteRow } = await admin
      .from("quotes")
      .select("*")
      .eq("id", id)
      .eq("organization_id", ctx.organization.id)
      .maybeSingle();

    if (quoteRow) {
      quote = quoteRow as Quote;
      if (quote.customer_id) {
        const { data: custRow } = await admin
          .from("customers")
          .select("*")
          .eq("id", quote.customer_id)
          .maybeSingle();
        customer = (custRow as Customer | null) ?? null;
      }
    }
  } catch {
    // Table may not exist if 003 migration wasn't run yet
  }

  // 2. Fallback lookup via message metadata snapshot when `quotes` table is absent
  if (!quote) {
    const { data: msgRows } = await admin
      .from("messages")
      .select("conversation_id, metadata, created_at")
      .eq("organization_id", ctx.organization.id)
      .eq("chathead", "bagha")
      .order("created_at", { ascending: false })
      .limit(100);

    const matchedMsg = (msgRows ?? []).find((m) => {
      const meta = m.metadata as Record<string, unknown> | null;
      return meta?.quoteId === id;
    });

    const snapshot = (matchedMsg?.metadata as Record<string, unknown> | null)
      ?.quoteSnapshot as Quote | undefined;
    if (snapshot) {
      quote = snapshot;
    }
  }

  if (!quote) {
    return NextResponse.json({ error: "Quote not found" }, { status: 404 });
  }

  const pdfBytes = await generateProformaPdfBytes({
    organization: ctx.organization,
    customer,
    quote,
  });

  return new Response(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${quote.quote_number}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}
