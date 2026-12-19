import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedOrgContext, isAdminRole } from "@/lib/supabase/org";
import { createAdminClient } from "@/lib/supabase/admin";

const WhatsAppConfigSchema = z.object({
  whatsapp_phone_number_id: z.string().min(3).max(80),
  whatsapp_waba_id: z.string().max(80).optional().default(""),
  whatsapp_display_phone: z.string().min(8).max(24),
  whatsapp_verify_token: z.string().min(6).max(120),
  whatsapp_access_token: z.string().optional().default(""),
  whatsapp_app_secret: z.string().optional().default(""),
  indiamart_webhook_secret: z.string().optional().default(""),
});

export async function GET() {
  const ctx = await getAuthenticatedOrgContext();
  if (!ctx?.organization) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("organization_integrations")
    .select(
      "whatsapp_phone_number_id, whatsapp_waba_id, whatsapp_display_phone, whatsapp_verify_token, webhook_connected, whatsapp_access_token, whatsapp_app_secret, indiamart_webhook_secret, updated_at"
    )
    .eq("organization_id", ctx.organization.id)
    .maybeSingle();

  if (error) {
    return NextResponse.json({
      migrationRequired: true,
      configured: false,
    });
  }

  return NextResponse.json({
    migrationRequired: false,
    configured: Boolean(data?.whatsapp_phone_number_id),
    whatsapp_phone_number_id: data?.whatsapp_phone_number_id ?? "",
    whatsapp_waba_id: data?.whatsapp_waba_id ?? "",
    whatsapp_display_phone:
      data?.whatsapp_display_phone ?? ctx.organization.owner_phone,
    whatsapp_verify_token: data?.whatsapp_verify_token ?? "",
    hasAccessToken: Boolean(data?.whatsapp_access_token),
    hasAppSecret: Boolean(data?.whatsapp_app_secret),
    hasIndiaMartSecret: Boolean(data?.indiamart_webhook_secret),
    webhook_connected: Boolean(data?.webhook_connected),
  });
}

export async function POST(request: Request) {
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

  const body = await request.json();
  const parsed = WhatsAppConfigSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid WhatsApp configuration", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const payload: Record<string, unknown> = {
    organization_id: ctx.organization.id,
    whatsapp_phone_number_id: parsed.data.whatsapp_phone_number_id.trim(),
    whatsapp_waba_id: parsed.data.whatsapp_waba_id.trim() || null,
    whatsapp_display_phone: parsed.data.whatsapp_display_phone.trim(),
    whatsapp_verify_token: parsed.data.whatsapp_verify_token.trim(),
    webhook_connected: true,
  };

  if (parsed.data.whatsapp_access_token.trim()) {
    payload.whatsapp_access_token = parsed.data.whatsapp_access_token.trim();
  }
  if (parsed.data.whatsapp_app_secret.trim()) {
    payload.whatsapp_app_secret = parsed.data.whatsapp_app_secret.trim();
  }
  if (parsed.data.indiamart_webhook_secret.trim()) {
    payload.indiamart_webhook_secret = parsed.data.indiamart_webhook_secret.trim();
  }

  const { error } = await admin
    .from("organization_integrations")
    .upsert(payload, { onConflict: "organization_id" });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
