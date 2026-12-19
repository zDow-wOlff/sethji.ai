import { NextResponse } from "next/server";
import { getAuthenticatedOrgContext } from "@/lib/supabase/org";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET(request: Request) {
  const ctx = await getAuthenticatedOrgContext();
  if (!ctx?.organization) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const customerId = searchParams.get("customerId");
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

  let baghaMessages: unknown[] = [];
  if (customerId) {
    const { data: baghaConv } = await admin
      .from("conversations")
      .select("id")
      .eq("organization_id", orgId)
      .eq("customer_id", customerId)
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
      baghaMessages = msgs ?? [];
    }
  }

  let nattuMessages: unknown[] = [];
  if (nattuConv?.id) {
    const { data: msgs } = await admin
      .from("messages")
      .select("*")
      .eq("conversation_id", nattuConv.id)
      .order("created_at", { ascending: true });
    nattuMessages = msgs ?? [];
  }

  return NextResponse.json({
    customers: customers ?? [],
    escalations: escalations ?? [],
    baghaMessages,
    nattuMessages,
    failovers: failovers ?? [],
    lifecycle: ctx.lifecycle,
  });
}
