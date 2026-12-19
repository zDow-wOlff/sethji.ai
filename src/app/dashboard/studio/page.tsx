import { Suspense } from "react";
import { cookies } from "next/headers";
import { requireOrgContext, isAdminRole } from "@/lib/supabase/org";
import { createAdminClient } from "@/lib/supabase/admin";
import { LiveStudio } from "@/components/LiveStudio";
import type {
  Customer,
  Escalation,
  FailoverNotification,
  Message,
} from "@/types/database";

async function StudioPageLoader() {
  const cookieStore = await cookies();
  const devBypass =
    process.env.NODE_ENV === "development" &&
    cookieStore.get("sethji_dev_studio_bypass")?.value === "1";

  const ctx = await requireOrgContext({
    allowBlockedBilling: devBypass || process.env.NODE_ENV === "development",
  });

  const orgId = ctx.organization.id;
  const admin = createAdminClient();

  const [
    { data: customers },
    { data: escalations },
    { data: nattuConv },
    { data: failovers },
  ] = await Promise.all([
    admin
      .from("customers")
      .select("*")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: true }),
    admin
      .from("escalations")
      .select("*")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false })
      .limit(20),
    admin
      .from("conversations")
      .select("id")
      .eq("organization_id", orgId)
      .eq("chathead", "nattu_kaka")
      .is("customer_id", null)
      .limit(1)
      .maybeSingle(),
    admin
      .from("failover_notifications")
      .select("*")
      .eq("organization_id", orgId)
      .order("delivered_at", { ascending: false })
      .limit(5),
  ]);

  const customerList = (customers ?? []) as Customer[];
  let initialBaghaMessages: Message[] = [];
  if (customerList[0]) {
    const { data: baghaConv } = await admin
      .from("conversations")
      .select("id")
      .eq("organization_id", orgId)
      .eq("customer_id", customerList[0].id)
      .eq("chathead", "bagha")
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (baghaConv?.id) {
      const { data: msgs } = await admin
        .from("messages")
        .select("*")
        .eq("conversation_id", baghaConv.id)
        .order("created_at", { ascending: true });
      initialBaghaMessages = (msgs ?? []) as Message[];
    }
  }

  let initialNattuMessages: Message[] = [];
  if (nattuConv?.id) {
    const { data: msgs } = await admin
      .from("messages")
      .select("*")
      .eq("conversation_id", nattuConv.id)
      .order("created_at", { ascending: true });
    initialNattuMessages = (msgs ?? []) as Message[];
  }

  return (
    <LiveStudio
      organizationId={orgId}
      canResolveEscalations={isAdminRole(ctx.role)}
      role={ctx.role}
      initialCustomers={customerList}
      initialEscalations={(escalations ?? []) as Escalation[]}
      initialBaghaMessages={initialBaghaMessages}
      initialNattuMessages={initialNattuMessages}
      initialFailovers={(failovers ?? []) as FailoverNotification[]}
      lifecycle={ctx.lifecycle}
    />
  );
}

export default function StudioPage() {
  return (
    <Suspense
      fallback={
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-500">
          Loading Live WhatsApp Studio...
        </div>
      }
    >
      <StudioPageLoader />
    </Suspense>
  );
}
