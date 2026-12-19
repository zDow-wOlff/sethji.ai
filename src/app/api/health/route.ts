import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET() {
  const started = Date.now();
  let dbHealthy = false;
  let migration002Applied = false;
  let migration003Applied = false;
  let migration004Applied = false;
  let migration005Applied = false;

  try {
    const admin = createAdminClient();

    const [orgRes, intRes, quotesRes, pincodeRes, imRes, rlRes] =
      await Promise.all([
        admin.from("organizations").select("id").limit(1),
        admin.from("organization_integrations").select("id").limit(1),
        admin.from("quotes").select("id").limit(1),
        admin.from("pincode_cache").select("pincode").limit(1),
        admin
          .from("organization_integrations")
          .select("indiamart_webhook_secret")
          .limit(1),
        admin.from("api_rate_limits").select("key").limit(1),
      ]);

    dbHealthy = !orgRes.error;
    migration002Applied = !intRes.error;
    migration003Applied = !quotesRes.error && !pincodeRes.error;
    migration004Applied = !imRes.error;
    migration005Applied = !rlRes.error;
  } catch {
    dbHealthy = false;
  }

  return NextResponse.json(
    {
      status: dbHealthy ? "ok" : "degraded",
      service: "seth.ji (sethji.ai)",
      timestamp: new Date().toISOString(),
      latencyMs: Date.now() - started,
      checks: {
        supabaseDb: dbHealthy,
        migration002Applied,
        migration003Applied,
        migration004Applied,
        migration005Applied,
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
        liveWhatsAppEnabled: process.env.ENABLE_LIVE_WHATSAPP === "true",
        razorpayConfigured: Boolean(
          process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_WEBHOOK_SECRET
        ),
      },
    },
    { status: dbHealthy ? 200 : 503 }
  );
}
