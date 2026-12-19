import { Suspense } from "react";
import { requireOrgContext, isAdminRole } from "@/lib/supabase/org";
import { createAdminClient } from "@/lib/supabase/admin";
import { StaffManager } from "@/components/StaffManager";
import type { StaffMember } from "@/types/database";

async function StaffPageLoader() {
  const ctx = await requireOrgContext({ allowBlockedBilling: true });
  const admin = createAdminClient();
  const { data } = await admin
    .from("staff_members")
    .select("*")
    .eq("organization_id", ctx.organization.id)
    .order("created_at", { ascending: true });

  return (
    <StaffManager
      initialStaff={(data ?? []) as StaffMember[]}
      canEdit={isAdminRole(ctx.role)}
    />
  );
}

export default function StaffPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-slate-500">Loading staff...</div>}>
      <StaffPageLoader />
    </Suspense>
  );
}
