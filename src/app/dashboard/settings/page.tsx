import { Suspense } from "react";
import { requireOrgContext, isAdminRole } from "@/lib/supabase/org";
import { createAdminClient } from "@/lib/supabase/admin";
import { SettingsManager } from "@/components/SettingsManager";
import type { DeliveryRadiusSlab } from "@/types/database";

async function SettingsPageLoader() {
  const ctx = await requireOrgContext({ allowBlockedBilling: true });
  const admin = createAdminClient();
  const { data } = await admin
    .from("delivery_radius_slabs")
    .select("*")
    .eq("organization_id", ctx.organization.id)
    .order("min_km", { ascending: true });

  return (
    <SettingsManager
      org={ctx.organization}
      initialSlabs={(data ?? []) as DeliveryRadiusSlab[]}
      canEdit={isAdminRole(ctx.role)}
    />
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-slate-500">Loading settings...</div>}>
      <SettingsPageLoader />
    </Suspense>
  );
}
