import { Suspense } from "react";
import { requireOrgContext, isAdminRole } from "@/lib/supabase/org";
import { createAdminClient } from "@/lib/supabase/admin";
import { CatalogManager } from "@/components/CatalogManager";
import type { CatalogItem } from "@/types/database";

async function CatalogPageLoader() {
  const ctx = await requireOrgContext({ allowBlockedBilling: true });
  const admin = createAdminClient();
  const { data } = await admin
    .from("catalog_items")
    .select("*")
    .eq("organization_id", ctx.organization.id)
    .order("updated_at", { ascending: false });

  return (
    <CatalogManager
      initialItems={(data ?? []) as CatalogItem[]}
      canEdit={isAdminRole(ctx.role)}
    />
  );
}

export default function CatalogPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-slate-500">Loading rate card...</div>}>
      <CatalogPageLoader />
    </Suspense>
  );
}
