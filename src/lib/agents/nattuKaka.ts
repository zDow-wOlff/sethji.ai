import { createAdminClient } from "@/lib/supabase/admin";
import { normalizeIndianPhone } from "@/lib/phone";
import { generateEmbedding768, generateTextWithFallback } from "@/lib/ai/geminiClient";
import { sendWhatsAppTextMessage } from "@/lib/whatsapp/sender";
import type {
  CatalogItem,
  Customer,
  Escalation,
  Organization,
  StaffMember,
  StaffRole,
} from "@/types/database";

function isApprovalToken(text: string): boolean {
  const trimmed = text.trim();
  return /^(ok|okay|👍|yes|haan|ha|approve|approved|done|thik hai|theek hai)$/i.test(
    trimmed
  );
}

export async function processNattuKakaCommand(params: {
  organization: Organization;
  senderPhone?: string | null;
  senderRole?: StaffRole;
  senderUserId?: string | null;
  senderName?: string | null;
  messageBody: string;
}): Promise<{
  conversationId: string;
  replyBody: string;
  approvedSkuCount: number;
  ignoredAsEmployeeChatter: boolean;
}> {
  const admin = createAdminClient();

  // Resolve sender role from staff_members if phone provided
  let effectiveRole: StaffRole = params.senderRole ?? "employee";
  let effectiveUserId = params.senderUserId ?? null;
  let effectiveName = params.senderName ?? "Team Member";

  if (params.senderPhone) {
    const normPhone = normalizeIndianPhone(params.senderPhone);
    if (normPhone === normalizeIndianPhone(params.organization.owner_phone)) {
      effectiveRole = "owner";
      effectiveName = params.organization.owner_name;
      effectiveUserId = params.organization.owner_user_id;
    } else {
      const { data: staffRow } = await admin
        .from("staff_members")
        .select("*")
        .eq("organization_id", params.organization.id)
        .eq("phone", normPhone)
        .eq("active", true)
        .maybeSingle();

      if (staffRow) {
        const member = staffRow as StaffMember;
        effectiveRole = member.role;
        effectiveName = member.name;
        effectiveUserId = member.user_id;
      }
    }
  }

  // Ensure internal nattu_kaka conversation exists
  const { data: existingConv } = await admin
    .from("conversations")
    .select("id")
    .eq("organization_id", params.organization.id)
    .eq("chathead", "nattu_kaka")
    .is("customer_id", null)
    .limit(1)
    .maybeSingle();

  let conversationId: string;
  if (existingConv?.id) {
    conversationId = String(existingConv.id);
  } else {
    const { data: created, error: convCreateErr } = await admin
      .from("conversations")
      .insert({
        organization_id: params.organization.id,
        customer_id: null,
        chathead: "nattu_kaka",
        status: "open",
      })
      .select("id")
      .single();
    if (convCreateErr || !created) {
      throw new Error(
        convCreateErr?.message ?? "Failed to create Nattu Kaka conversation"
      );
    }
    conversationId = String(created.id);
  }

  await admin.from("messages").insert({
    organization_id: params.organization.id,
    conversation_id: conversationId,
    chathead: "nattu_kaka",
    sender_type: effectiveRole === "owner" ? "owner" : "staff",
    sender_name: effectiveName,
    sender_phone: params.senderPhone ?? null,
    body: params.messageBody,
    metadata: { role: effectiveRole },
  });

  // Anti-Noise Poisoning Gate: ignore employee chatter for approvals/mutations
  if (effectiveRole === "employee") {
    const replyBody = `Ji ${effectiveName}, noted. (Employee accounts cannot approve rate cards or override quotes—only Owner/Admin can reply OK 👍).`;
    await admin.from("messages").insert({
      organization_id: params.organization.id,
      conversation_id: conversationId,
      chathead: "nattu_kaka",
      sender_type: "nattu_kaka",
      sender_name: "Nattu Kaka",
      body: replyBody,
      metadata: { ignoredAsEmployeeChatter: true },
    });
    return {
      conversationId,
      replyBody,
      approvedSkuCount: 0,
      ignoredAsEmployeeChatter: true,
    };
  }

  // Verified Owner/Admin replying OK / 👍 approves pending drafts
  if (isApprovalToken(params.messageBody)) {
    const { data: drafts } = await admin
      .from("catalog_items")
      .select("*")
      .eq("organization_id", params.organization.id)
      .eq("status", "draft_pending_approval");

    const pending = (drafts ?? []) as CatalogItem[];
    if (pending.length === 0) {
      const replyBody =
        "Sethji, there are no pending draft rate cards right now. All SKUs are already live.";
      await admin.from("messages").insert({
        organization_id: params.organization.id,
        conversation_id: conversationId,
        chathead: "nattu_kaka",
        sender_type: "nattu_kaka",
        sender_name: "Nattu Kaka",
        body: replyBody,
        metadata: {},
      });
      return {
        conversationId,
        replyBody,
        approvedSkuCount: 0,
        ignoredAsEmployeeChatter: false,
      };
    }

    let approvedCount = 0;
    for (const item of pending) {
      const emb = await generateEmbedding768(
        `${item.sku_code} ${item.name} ${(item.synonyms ?? []).join(" ")} per ${item.unit}`
      );
      const { error } = await admin
        .from("catalog_items")
        .update({
          status: "live",
          approved_by: effectiveUserId,
          ...(emb ? { embedding: emb } : {}),
        })
        .eq("id", item.id);
      if (!error) approvedCount++;
    }

    const replyBody = `Done Sethji! Approved & embedded ${approvedCount} SKU(s) into Bagha's live catalog.`;
    await admin.from("messages").insert({
      organization_id: params.organization.id,
      conversation_id: conversationId,
      chathead: "nattu_kaka",
      sender_type: "nattu_kaka",
      sender_name: "Nattu Kaka",
      body: replyBody,
      metadata: { approvedSkuCount: approvedCount },
    });

    return {
      conversationId,
      replyBody,
      approvedSkuCount: approvedCount,
      ignoredAsEmployeeChatter: false,
    };
  }

  // Otherwise summarize current pending drafts & escalations
  const [{ count: draftCount }, { count: escCount }] = await Promise.all([
    admin
      .from("catalog_items")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", params.organization.id)
      .eq("status", "draft_pending_approval"),
    admin
      .from("escalations")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", params.organization.id)
      .eq("status", "pending"),
  ]);

  const replyBody = `Ji Sethji (${effectiveName})! You have ${draftCount ?? 0} draft SKU(s) awaiting "OK" and ${escCount ?? 0} pending escalation(s). Use the Escalation Cards to Approve, Counter ₹X, or Reject.`;

  await admin.from("messages").insert({
    organization_id: params.organization.id,
    conversation_id: conversationId,
    chathead: "nattu_kaka",
    sender_type: "nattu_kaka",
    sender_name: "Nattu Kaka",
    body: replyBody,
    metadata: {},
  });

  return {
    conversationId,
    replyBody,
    approvedSkuCount: 0,
    ignoredAsEmployeeChatter: false,
  };
}

export async function resolveEscalationBridge(params: {
  organization: Organization;
  escalationId: string;
  decision: "approved" | "countered" | "rejected";
  counterPriceInr?: number | null;
  note?: string | null;
  resolvedByUserId: string;
}): Promise<{
  escalation: Escalation;
  baghaReplyBody: string;
}> {
  const admin = createAdminClient();
  const { data: escRow, error: escFetchErr } = await admin
    .from("escalations")
    .select("*")
    .eq("id", params.escalationId)
    .eq("organization_id", params.organization.id)
    .single();

  if (escFetchErr || !escRow) {
    throw new Error("Escalation not found");
  }

  const esc = escRow as Escalation;
  const { data: updatedEsc, error: updErr } = await admin
    .from("escalations")
    .update({
      status: params.decision,
      counter_price_inr:
        params.decision === "countered" ? params.counterPriceInr ?? null : null,
      owner_decision_note: params.note ?? null,
      resolved_by: params.resolvedByUserId,
      resolved_at: new Date().toISOString(),
    })
    .eq("id", esc.id)
    .select("*")
    .single();

  if (updErr || !updatedEsc) {
    throw new Error(updErr?.message ?? "Failed to update escalation");
  }

  const { data: customerRow } = await admin
    .from("customers")
    .select("*")
    .eq("id", esc.customer_id)
    .single();
  const customer = customerRow as Customer;

  // Compose language-matched Bagha follow-up message
  let baghaReplyBody: string;
  try {
    const { text } = await generateTextWithFallback({
      systemInstruction: [
        `You are Bagha from "${params.organization.name}".`,
        `Reply strictly in buyer's language "${customer.detected_language}".`,
        `Sethji (the owner) has just resolved the buyer's escalated request with decision="${params.decision}"${
          params.counterPriceInr
            ? ` and counter rate ₹${params.counterPriceInr}`
            : ""
        }${params.note ? ` and note "${params.note}"` : ""}.`,
        "Write a polite, clear 2-3 sentence WhatsApp reply delivering Sethji's decision.",
      ].join(" "),
      contents: [
        {
          role: "user",
          parts: [
            {
              text: JSON.stringify({
                buyerName: customer.name ?? customer.shop_name,
                decision: params.decision,
                counterPriceInr: params.counterPriceInr,
                note: params.note,
                requestedSummary: esc.requested_summary,
              }),
            },
          ],
        },
      ],
      temperature: 0.25,
    });
    baghaReplyBody = text.trim();
  } catch {
    if (params.decision === "approved") {
      baghaReplyBody =
        customer.detected_language === "english"
          ? `Good news! Sethji has approved your request${params.note ? ` (${params.note})` : ""}. Please confirm so we can schedule dispatch.`
          : `Badhai ho ji! Sethji ne aapki request approve kar di hai${params.note ? ` (${params.note})` : ""}. Dispatch confirm karein?`;
    } else if (params.decision === "countered") {
      baghaReplyBody =
        customer.detected_language === "english"
          ? `Sethji reviewed your order and offered a special final rate of ₹${params.counterPriceInr}${params.note ? ` (${params.note})` : ""}. Shall we lock this order?`
          : `Sethji se baat ho gayi hai—aapke liye special final rate ₹${params.counterPriceInr} approve hua hai${params.note ? ` (${params.note})` : ""}. Order lock karein?`;
    } else {
      baghaReplyBody =
        customer.detected_language === "english"
          ? `Thank you for your patience. Unfortunately Sethji cannot accept these terms${params.note ? ` (${params.note})` : ""}, though our standard rate card remains open.`
          : `Maaf kijiye ji, Sethji is shart par dispatch approve nahi kar paaye${params.note ? ` (${params.note})` : ""}. Standard rate par order lagana ho to batayein.`;
    }
  }

  // Push Bagha reply into buyer conversation (triggers Supabase Realtime)
  await admin.from("messages").insert({
    organization_id: params.organization.id,
    conversation_id: esc.conversation_id,
    chathead: "bagha",
    sender_type: "bagha",
    sender_name: "Bagha",
    body: baghaReplyBody,
    metadata: {
      escalationResolvedId: esc.id,
      decision: params.decision,
      counterPriceInr: params.counterPriceInr ?? null,
    },
  });

  await admin
    .from("conversations")
    .update({ status: "open" })
    .eq("id", esc.conversation_id);

  // Also log resolution in Nattu Kaka chat
  const { data: nattuConv } = await admin
    .from("conversations")
    .select("id")
    .eq("organization_id", params.organization.id)
    .eq("chathead", "nattu_kaka")
    .is("customer_id", null)
    .limit(1)
    .maybeSingle();

  if (nattuConv?.id) {
    await admin.from("messages").insert({
      organization_id: params.organization.id,
      conversation_id: nattuConv.id,
      chathead: "nattu_kaka",
      sender_type: "nattu_kaka",
      sender_name: "Nattu Kaka",
      body: `Escalation resolved (${params.decision.toUpperCase()})${
        params.counterPriceInr ? ` @ ₹${params.counterPriceInr}` : ""
      }. Bagha has replied to ${customer.name ?? customer.phone} in ${customer.detected_language}.`,
      metadata: { escalationId: esc.id },
    });
  }

  if (process.env.ENABLE_LIVE_WHATSAPP === "true") {
    await sendWhatsAppTextMessage({
      organizationId: params.organization.id,
      toPhone: customer.phone,
      body: baghaReplyBody,
      lastInboundAt: customer.last_inbound_at,
      templateFallback: {
        name: "sethji_escalation_resolution",
        bodyParams: [
          params.organization.name,
          esc.reason.replace(/_/g, " "),
          baghaReplyBody.slice(0, 300),
        ],
      },
    });
  }

  return {
    escalation: updatedEsc as Escalation,
    baghaReplyBody,
  };
}
