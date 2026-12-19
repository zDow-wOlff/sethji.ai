import { after, NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { normalizeIndianPhone } from "@/lib/phone";
import { checkRateLimit, claimWebhookEvent } from "@/lib/security/webhook";
import { processBaghaInboundMessage } from "@/lib/agents/bagha";
import { getTestOverrides } from "@/lib/testing/runtimeOverrides";
import type { Organization } from "@/types/database";

const IndiaMartLeadSchema = z.object({
  UNIQUE_QUERY_ID: z.string().min(1),
  SENDER_MOBILE: z.string().min(8),
  SENDER_NAME: z.string().optional().nullable(),
  SENDER_COMPANY: z.string().optional().nullable(),
  SENDER_CITY: z.string().optional().nullable(),
  SENDER_PINCODE: z.string().optional().nullable(),
  QUERY_PRODUCT_NAME: z.string().optional().nullable(),
  QUERY_MESSAGE: z.string().optional().nullable(),
});

export async function POST(request: Request) {
  const ip = request.headers.get("x-forwarded-for") ?? "local";
  const rl = await checkRateLimit(`indiamart_webhook:${ip}`, 120);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const { searchParams } = new URL(request.url);
  const providedSecret =
    request.headers.get("x-indiamart-secret") ??
    searchParams.get("key") ??
    "";

  const admin = createAdminClient();
  let org: Organization | null = null;

  if (providedSecret) {
    try {
      const { data: integration } = await admin
        .from("organization_integrations")
        .select("organization_id")
        .eq("indiamart_webhook_secret", providedSecret)
        .maybeSingle();

      if (integration?.organization_id) {
        const { data: orgRow } = await admin
          .from("organizations")
          .select("*")
          .eq("id", integration.organization_id)
          .maybeSingle();
        org = (orgRow as Organization | null) ?? null;
      }
    } catch {
      // Fallback if 004 column not yet migrated
    }
  }

  if (!org) {
    const globalSecret = process.env.INDIAMART_WEBHOOK_SECRET;
    if (globalSecret && providedSecret === globalSecret) {
      const { data: firstOrg } = await admin
        .from("organizations")
        .select("*")
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle();
      org = (firstOrg as Organization | null) ?? null;
    }
  }

  if (!org) {
    return NextResponse.json(
      { error: "Unauthorized IndiaMART webhook key" },
      { status: 401 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const rawLead =
    typeof body === "object" && body !== null && "RESPONSE" in body
      ? (body as { RESPONSE: unknown }).RESPONSE
      : body;

  const parsed = IndiaMartLeadSchema.safeParse(rawLead);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid IndiaMART lead payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const lead = parsed.data;
  const fresh = await claimWebhookEvent({
    provider: "indiamart",
    eventId: lead.UNIQUE_QUERY_ID,
    organizationId: org.id,
  });
  if (!fresh) {
    return NextResponse.json({ ok: true, deduplicated: true });
  }

  const phone = normalizeIndianPhone(lead.SENDER_MOBILE);
  const messageBody = [
    lead.QUERY_PRODUCT_NAME ? `IndiaMART Inquiry: ${lead.QUERY_PRODUCT_NAME}.` : "",
    lead.QUERY_MESSAGE ?? "",
    lead.SENDER_PINCODE ? `Delivery Pincode: ${lead.SENDER_PINCODE}` : "",
    lead.SENDER_CITY ? `City: ${lead.SENDER_CITY}` : "",
  ]
    .filter(Boolean)
    .join(" ")
    .trim();

  // Upsert customer with source_channel = 'indiamart'
  await admin.from("customers").upsert(
    {
      organization_id: org.id,
      phone,
      name: lead.SENDER_NAME ?? null,
      shop_name: lead.SENDER_COMPANY ?? null,
      city: lead.SENDER_CITY ?? null,
      pincode: lead.SENDER_PINCODE ?? null,
      is_registered_regular: false,
      source_channel: "indiamart",
      detected_language: "hinglish",
    },
    { onConflict: "organization_id,phone" }
  );

  const runSync = searchParams.get("sync") === "1";
  if (runSync) {
    const result = await processBaghaInboundMessage({
      organization: org,
      customerPhone: phone,
      customerName: lead.SENDER_NAME ?? null,
      shopName: lead.SENDER_COMPANY ?? null,
      sourceChannel: "indiamart",
      messageBody: messageBody || "Namaste, rate list chahiye from IndiaMART",
    });
    return NextResponse.json({ ok: true, result });
  }

  const targetOrg = org;
  const runDeferred = async () => {
    try {
      await processBaghaInboundMessage({
        organization: targetOrg,
        customerPhone: phone,
        customerName: lead.SENDER_NAME ?? null,
        shopName: lead.SENDER_COMPANY ?? null,
        sourceChannel: "indiamart",
        messageBody: messageBody || "Namaste, rate list chahiye from IndiaMART",
      });
    } catch (err) {
      console.error("Deferred IndiaMART lead processing error:", err);
    }
  };

  const afterHook = getTestOverrides()?.afterHook;
  if (afterHook) {
    afterHook(runDeferred);
  } else {
    after(runDeferred);
  }

  return NextResponse.json({ ok: true, queued: true, queryId: lead.UNIQUE_QUERY_ID });
}
