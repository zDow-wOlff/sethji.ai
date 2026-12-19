import { Suspense } from "react";
import { requireOrgContext, isAdminRole } from "@/lib/supabase/org";
import { createAdminClient } from "@/lib/supabase/admin";
import { WhatsAppSettingsClient } from "@/components/WhatsAppSettingsClient";

async function WhatsAppSettingsLoader() {
  const ctx = await requireOrgContext({ allowBlockedBilling: true });
  const admin = createAdminClient();

  const { data, error } = await admin
    .from("organization_integrations")
    .select(
      "whatsapp_phone_number_id, whatsapp_waba_id, whatsapp_display_phone, whatsapp_verify_token, whatsapp_access_token, whatsapp_app_secret, indiamart_webhook_secret"
    )
    .eq("organization_id", ctx.organization.id)
    .maybeSingle();

  return (
    <WhatsAppSettingsClient
      orgName={ctx.organization.name}
      appUrl={process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"}
      liveWhatsAppEnabled={process.env.ENABLE_LIVE_WHATSAPP === "true"}
      canEdit={isAdminRole(ctx.role)}
      initialConfig={{
        migrationRequired: Boolean(error),
        whatsapp_phone_number_id: data?.whatsapp_phone_number_id ?? "",
        whatsapp_waba_id: data?.whatsapp_waba_id ?? "",
        whatsapp_display_phone:
          data?.whatsapp_display_phone ?? ctx.organization.owner_phone,
        whatsapp_verify_token: data?.whatsapp_verify_token ?? "",
        hasAccessToken: Boolean(data?.whatsapp_access_token),
        hasAppSecret: Boolean(data?.whatsapp_app_secret),
        hasIndiaMartSecret: Boolean(data?.indiamart_webhook_secret),
      }}
    />
  );
}

export default function WhatsAppSettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 text-sm text-slate-500">
          Loading WhatsApp integration settings...
        </div>
      }
    >
      <WhatsAppSettingsLoader />
    </Suspense>
  );
}
