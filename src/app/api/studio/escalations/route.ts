import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedOrgContext, isAdminRole } from "@/lib/supabase/org";
import { resolveEscalationBridge } from "@/lib/agents/nattuKaka";

const ResolveSchema = z.object({
  escalationId: z.string().uuid(),
  decision: z.enum(["approved", "countered", "rejected"]),
  counterPriceInr: z.number().nonnegative().nullable().optional(),
  note: z.string().nullable().optional(),
});

export async function POST(request: Request) {
  const ctx = await getAuthenticatedOrgContext();
  if (!ctx?.organization) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isAdminRole(ctx.role)) {
    return NextResponse.json(
      { error: "Forbidden: Only Owner or Admin can resolve escalations" },
      { status: 403 }
    );
  }

  const body = await request.json();
  const parsed = ResolveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid decision payload" }, { status: 400 });
  }

  try {
    const result = await resolveEscalationBridge({
      organization: ctx.organization,
      escalationId: parsed.data.escalationId,
      decision: parsed.data.decision,
      counterPriceInr: parsed.data.counterPriceInr,
      note: parsed.data.note,
      resolvedByUserId: ctx.user.id,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Resolution error" },
      { status: 500 }
    );
  }
}
