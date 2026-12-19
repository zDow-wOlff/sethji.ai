import crypto from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  BaghaIntentSchema,
  fallbackParseIntent,
  type BaghaIntent,
} from "@/lib/agents/intentParser";
import { normalizeIndianPhone } from "@/lib/phone";
import { evaluateLifecycle } from "@/lib/lifecycle/subscription";
import { triggerZeroSecondFailover } from "@/lib/lifecycle/failover";
import {
  generateJsonWithFallback,
  generateTextWithFallback,
} from "@/lib/ai/geminiClient";
import { hybridCatalogSearch } from "@/lib/ai/hybridCatalog";
import {
  computeBasketQuote,
  type BasketItemInput,
  type BasketQuoteResult,
  type DeterministicQuoteResult,
} from "@/lib/pricing/quoteEngine";
import { lookupPincode } from "@/lib/pricing/pincodeGeocoder";
import { resolvePincodeAsync } from "@/lib/pricing/pincodeResolver.server";
import {
  sendMultiPodStaffAlert,
  sendWhatsAppTextMessage,
} from "@/lib/whatsapp/sender";
import type {
  CatalogItem,
  Conversation,
  Customer,
  DeliveryRadiusSlab,
  EscalationReason,
  Organization,
  Quote,
} from "@/types/database";

// Intent schema and fallback parser imported from @/lib/agents/intentParser

function buildQuoteNumber(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const suffix = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `SJ-${datePart}-${suffix}`;
}

function basketToLegacyQuote(
  basket: BasketQuoteResult
): DeterministicQuoteResult | null {
  const first = basket.lineItems[0];
  if (!first) return null;
  return {
    skuCode:
      basket.lineItems.length > 1
        ? `${first.sku_code} (+${basket.lineItems.length - 1})`
        : first.sku_code,
    itemName:
      basket.lineItems.length > 1
        ? basket.lineItems.map((l) => l.name).join(" + ")
        : first.name,
    unit: first.unit,
    quantity: first.quantity,
    basePriceInr: first.unit_price_inr,
    unitPriceInr: first.unit_price_inr,
    appliedSlab: null,
    lineSubtotalInr: basket.subtotalInr,
    customerTier: basket.customerTier,
    maxAllowedDiscountPct: basket.maxAllowedDiscountPct,
    negotiationLadderPct: basket.negotiationLadderPct,
    appliedStepIndex: basket.appliedStepIndex,
    appliedDiscountPct: basket.appliedDiscountPct,
    discountAmountInr: basket.discountAmountInr,
    discountedSubtotalInr: basket.discountedSubtotalInr,
    marginProtectedInr: basket.marginProtectedInr,
    distanceKm: basket.distanceKm,
    deliveryCity: basket.deliveryCity,
    freightFeeInr: basket.freightFeeInr,
    taxableAmountInr: Math.round(
      (basket.discountedSubtotalInr + basket.freightFeeInr + Number.EPSILON) * 100
    ) / 100,
    gstPercent: basket.freightGstRatePct,
    taxType: basket.taxType,
    cgstInr: basket.cgstInr,
    sgstInr: basket.sgstInr,
    igstInr: basket.igstInr,
    gstAmountInr: basket.totalGstInr,
    grandTotalInr: basket.grandTotalInr,
    escalationRequired: basket.escalationRequired,
    escalationReason: basket.escalationReason,
    escalationDetail: basket.escalationDetail,
  };
}

async function ensureNattuKakaConversation(orgId: string): Promise<string> {
  const admin = createAdminClient();
  const { data: existing } = await admin
    .from("conversations")
    .select("id")
    .eq("organization_id", orgId)
    .eq("chathead", "nattu_kaka")
    .is("customer_id", null)
    .limit(1)
    .maybeSingle();

  if (existing?.id) return existing.id;

  const { data: created, error } = await admin
    .from("conversations")
    .insert({
      organization_id: orgId,
      customer_id: null,
      chathead: "nattu_kaka",
      status: "open",
    })
    .select("id")
    .single();

  if (error || !created) {
    throw new Error(error?.message ?? "Failed to create Nattu Kaka conversation");
  }
  return created.id;
}

export interface BaghaOrchestrationResult {
  status:
    | "replied"
    | "escalated"
    | "confirmed"
    | "grace_failover"
    | "suspended_cutoff";
  conversationId: string;
  customerId: string;
  replyBody: string | null;
  escalationId?: string;
  quoteId?: string;
  quoteNumber?: string;
  inspector: {
    lifecycleStatus: string;
    detectedLanguage: string;
    customerTier: "regular" | "new_welcome";
    ragTopSku: string | null;
    ragConfidence: number | null;
    negotiationStep: number;
    quote: DeterministicQuoteResult | null;
    basketQuote: BasketQuoteResult | null;
    quoteId?: string | null;
    quoteNumber?: string | null;
    quoteStatus?: string | null;
    modelUsed: string | null;
    latencyMs: number;
  };
}

export async function processBaghaInboundMessage(params: {
  organization: Organization;
  customerPhone: string;
  customerName?: string | null;
  shopName?: string | null;
  sourceChannel?: string;
  messageBody: string;
}): Promise<BaghaOrchestrationResult> {
  const startedAt = Date.now();
  const admin = createAdminClient();
  const phone = normalizeIndianPhone(params.customerPhone) || params.customerPhone;
  const lifecycle = evaluateLifecycle(params.organization);

  // 1. Upsert / fetch customer
  const { data: existingCustomer } = await admin
    .from("customers")
    .select("*")
    .eq("organization_id", params.organization.id)
    .eq("phone", phone)
    .maybeSingle();

  let customer: Customer;
  if (existingCustomer) {
    customer = existingCustomer as Customer;
  } else {
    const { data: insertedCust, error: custErr } = await admin
      .from("customers")
      .insert({
        organization_id: params.organization.id,
        phone,
        name: params.customerName ?? null,
        shop_name: params.shopName ?? null,
        is_registered_regular: false,
        source_channel: params.sourceChannel ?? "direct",
        detected_language: "hinglish",
      })
      .select("*")
      .single();

    if (custErr || !insertedCust) {
      throw new Error(custErr?.message ?? "Failed to upsert customer");
    }
    customer = insertedCust as Customer;
  }

  const nowIso = new Date().toISOString();
  try {
    await admin
      .from("customers")
      .update({ last_inbound_at: nowIso })
      .eq("id", customer.id);
    customer.last_inbound_at = nowIso;
  } catch {
    // Ignore if 003 last_inbound_at not yet applied
  }

  // 2. Fetch or create open Bagha conversation
  const { data: existingConv } = await admin
    .from("conversations")
    .select("*")
    .eq("organization_id", params.organization.id)
    .eq("customer_id", customer.id)
    .eq("chathead", "bagha")
    .in("status", ["open", "awaiting_owner"])
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  let conversation: Conversation;
  if (existingConv) {
    conversation = existingConv as Conversation;
  } else {
    const { data: newConv, error: convErr } = await admin
      .from("conversations")
      .insert({
        organization_id: params.organization.id,
        customer_id: customer.id,
        chathead: "bagha",
        current_negotiation_step: 0,
        status: "open",
      })
      .select("*")
      .single();
    if (convErr || !newConv) {
      throw new Error(convErr?.message ?? "Failed to create conversation");
    }
    conversation = newConv as Conversation;
  }

  // 3. Persist inbound buyer message
  await admin.from("messages").insert({
    organization_id: params.organization.id,
    conversation_id: conversation.id,
    chathead: "bagha",
    sender_type: "customer",
    sender_name: customer.name ?? customer.shop_name ?? phone,
    sender_phone: phone,
    body: params.messageBody,
    metadata: { source_channel: customer.source_channel },
  });

  // 4. Lifecycle Guard: SUSPENDED (Complete Message Cutoff + max 1 polite static reply / 24h)
  if (lifecycle.isCompletelySuspended) {
    const cutoff24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data: recentSystemMsgs } = await admin
      .from("messages")
      .select("id, metadata")
      .eq("conversation_id", conversation.id)
      .gte("created_at", cutoff24h)
      .order("created_at", { ascending: false })
      .limit(25);

    const alreadySentAutoReply = (recentSystemMsgs ?? []).some(
      (m) =>
        typeof m.metadata === "object" &&
        m.metadata !== null &&
        (m.metadata as Record<string, unknown>).suspendedAutoReply === true
    );

    let staticReply: string | null = null;
    if (!alreadySentAutoReply) {
      staticReply = `Namaste! Automated WhatsApp desk for ${params.organization.name} is temporarily offline. Please call ${params.organization.owner_phone} directly for immediate assistance.`;
      await admin.from("messages").insert({
        organization_id: params.organization.id,
        conversation_id: conversation.id,
        chathead: "bagha",
        sender_type: "system",
        sender_name: "System",
        body: staticReply,
        metadata: {
          lifecycleStatus: lifecycle.effectiveStatus,
          suspendedAutoReply: true,
        },
      });

      if (process.env.ENABLE_LIVE_WHATSAPP === "true") {
        await sendWhatsAppTextMessage({
          organizationId: params.organization.id,
          toPhone: phone,
          body: staticReply,
          lastInboundAt: customer.last_inbound_at,
          templateFallback: {
            name: "sethji_utility_notification",
            bodyParams: [params.organization.name, staticReply],
          },
        });
      }
    } else {
      await admin.from("messages").insert({
        organization_id: params.organization.id,
        conversation_id: conversation.id,
        chathead: "bagha",
        sender_type: "system",
        sender_name: "System",
        body: "Account SUSPENDED (Day 23+): Silent cutoff (24h polite auto-reply already sent).",
        metadata: { lifecycleStatus: lifecycle.effectiveStatus },
      });
    }

    return {
      status: "suspended_cutoff",
      conversationId: conversation.id,
      customerId: customer.id,
      replyBody: staticReply,
      inspector: {
        lifecycleStatus: lifecycle.effectiveStatus,
        detectedLanguage: customer.detected_language,
        customerTier: customer.is_registered_regular ? "regular" : "new_welcome",
        ragTopSku: null,
        ragConfidence: null,
        negotiationStep: conversation.current_negotiation_step,
        quote: null,
        basketQuote: null,
        modelUsed: null,
        latencyMs: Date.now() - startedAt,
      },
    };
  }

  // 5. Lifecycle Guard: GRACE_FAILOVER (0-Second All-Hands Broadcast with 2h Cooldown)
  if (lifecycle.isFailoverActive) {
    const { notification: failover, throttledByCooldown } =
      await triggerZeroSecondFailover({
        organization: params.organization,
        customerPhone: phone,
        customerName: customer.name ?? customer.shop_name,
        incomingMessage: params.messageBody,
      });

    await admin.from("messages").insert({
      organization_id: params.organization.id,
      conversation_id: conversation.id,
      chathead: "bagha",
      sender_type: "system",
      sender_name: "Failover Guard",
      body: throttledByCooldown
        ? `GRACE_FAILOVER active: Lead logged to feed (WhatsApp broadcast throttled under 2h cooldown).`
        : `GRACE_FAILOVER active: Bagha paused. Broadcasted lead immediately to ${failover.recipients.length} deduplicated staff/owner recipient(s).`,
      metadata: {
        lifecycleStatus: lifecycle.effectiveStatus,
        failoverId: failover.id,
        throttledByCooldown,
        recipients: failover.recipients,
      },
    });

    return {
      status: "grace_failover",
      conversationId: conversation.id,
      customerId: customer.id,
      replyBody: null,
      inspector: {
        lifecycleStatus: lifecycle.effectiveStatus,
        detectedLanguage: customer.detected_language,
        customerTier: customer.is_registered_regular ? "regular" : "new_welcome",
        ragTopSku: null,
        ragConfidence: null,
        negotiationStep: conversation.current_negotiation_step,
        quote: null,
        basketQuote: null,
        modelUsed: null,
        latencyMs: Date.now() - startedAt,
      },
    };
  }

  // 5b. Overage Cap Guardrail (80% Nattu Kaka warning, 100% pause non-critical AI chatter)
  const overageCapInr = Number(params.organization.overage_cap_inr ?? 1500);
  const currentOverageInr = lifecycle.estimatedOverageInr;

  if (overageCapInr > 0 && currentOverageInr >= overageCapInr * 0.8) {
    const isHardCap = currentOverageInr >= overageCapInr;
    const nattuConvId = await ensureNattuKakaConversation(
      params.organization.id
    );
    const { data: recentNattuMsgs } = await admin
      .from("messages")
      .select("id, metadata")
      .eq("conversation_id", nattuConvId)
      .order("created_at", { ascending: false })
      .limit(15);

    const flagKey = isHardCap ? "overageCap100Pct" : "overageWarning80Pct";
    const alreadyWarned = (recentNattuMsgs ?? []).some(
      (m) =>
        typeof m.metadata === "object" &&
        m.metadata !== null &&
        (m.metadata as Record<string, unknown>)[flagKey] === true
    );

    if (!alreadyWarned) {
      await admin.from("messages").insert({
        organization_id: params.organization.id,
        conversation_id: nattuConvId,
        chathead: "nattu_kaka",
        sender_type: "nattu_kaka",
        sender_name: "Nattu Kaka",
        body: isHardCap
          ? `[OVERAGE CAP HIT — ₹${currentOverageInr}/₹${overageCapInr}] Non-critical Bagha AI chatter paused. Upgrade plan or raise overage cap in Billing.`
          : `[OVERAGE WARNING 80% — ₹${currentOverageInr}/₹${overageCapInr}] Approaching monthly overage cap (${lifecycle.overageReplies} extra replies @ ₹0.60/reply).`,
        metadata: { [flagKey]: true },
      });
    }

    if (isHardCap) {
      const quickIntent = fallbackParseIntent(params.messageBody);
      if (
        quickIntent.intent === "greeting" ||
        quickIntent.intent === "general_question"
      ) {
        const pausedReply = `Namaste! Please share your exact SKU & quantity or call ${params.organization.owner_phone} directly for immediate assistance.`;
        await admin.from("messages").insert({
          organization_id: params.organization.id,
          conversation_id: conversation.id,
          chathead: "bagha",
          sender_type: "system",
          sender_name: "Overage Guard",
          body: pausedReply,
          metadata: { overageCapPaused: true },
        });
        return {
          status: "replied",
          conversationId: conversation.id,
          customerId: customer.id,
          replyBody: pausedReply,
          inspector: {
            lifecycleStatus: lifecycle.effectiveStatus,
            detectedLanguage: quickIntent.detectedLanguage,
            customerTier: customer.is_registered_regular
              ? "regular"
              : "new_welcome",
            ragTopSku: null,
            ragConfidence: null,
            negotiationStep: conversation.current_negotiation_step,
            quote: null,
            basketQuote: null,
            modelUsed: "overage-guard",
            latencyMs: Date.now() - startedAt,
          },
        };
      }
    }
  }

  // 6. Active Automation (TRIAL_ACTIVE or ACTIVE_PAID): Extract intent via Gemini
  let intent: BaghaIntent;
  let modelUsed: string | null = null;
  try {
    const parsed = await generateJsonWithFallback(
      {
        contents: [
          {
            role: "user",
            parts: [
              {
                text: JSON.stringify({
                  message: params.messageBody,
                  activeQuoteContext: conversation.active_quote_context,
                  knownPincode: customer.pincode,
                }),
              },
            ],
          },
        ],
        systemInstruction: [
          "Extract procurement intent, multi-item basket lines, and exact language/script from the Indian B2B WhatsApp buyer message.",
          "NEVER compute prices, discounts, freight, or GST.",
          "If the buyer writes in Devanagari Hindi (नमस्ते), set detectedLanguage='hindi_devanagari'. If Roman Hindi (namaste, sariya chahiye), set 'hinglish'.",
          "Extract items: [{ query, quantity }] for every product requested. If buyer says 'confirm', 'book', 'lock order', or 'pakka karo' without asking a new rate, set intent='order_confirm'.",
          "Extract deliveryPincode (6-digit string), requestedDiscountPct (number if buyer asks for X% off), and isCreditRequest (true if asking for udhaar/credit).",
        ].join(" "),
        temperature: 0.1,
      },
      BaghaIntentSchema
    );
    intent = parsed.data;
    modelUsed = parsed.telemetry.modelUsed;
  } catch {
    intent = fallbackParseIntent(params.messageBody);
    modelUsed = "deterministic-fallback";
  }

  const ctxObj = (conversation.active_quote_context ?? {}) as Record<
    string,
    unknown
  >;

  const resolvedPincode =
    intent.deliveryPincode ??
    customer.pincode ??
    (typeof ctxObj.deliveryPincode === "string" ? ctxObj.deliveryPincode : null);

  await admin
    .from("customers")
    .update({
      detected_language: intent.detectedLanguage,
      ...(resolvedPincode ? { pincode: resolvedPincode } : {}),
      ...(intent.customerName && !customer.name
        ? { name: intent.customerName }
        : {}),
      ...(intent.shopName && !customer.shop_name
        ? { shop_name: intent.shopName }
        : {}),
    })
    .eq("id", customer.id);

  // 6b. Order Confirmation Loop: confirm active sent quote or re-quote if expired
  let confirmedQuote: Quote | null = null;
  let expiredRequoteItems: Array<{ query: string; quantity: number | null }> | null =
    null;

  if (intent.intent === "order_confirm") {
    let latestQuote: Quote | null = null;
    try {
      const { data: qRow } = await admin
        .from("quotes")
        .select("*")
        .eq("organization_id", params.organization.id)
        .eq("customer_id", customer.id)
        .eq("status", "sent")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      latestQuote = (qRow as Quote | null) ?? null;
    } catch {
      // Fallback if 003 quotes table not yet migrated
    }

    if (!latestQuote && ctxObj.lastQuoteSnapshot) {
      latestQuote = ctxObj.lastQuoteSnapshot as Quote;
    }

    if (latestQuote) {
      const isExpired = new Date(latestQuote.valid_until).getTime() <= Date.now();
      if (!isExpired) {
        try {
          await admin
            .from("quotes")
            .update({ status: "confirmed" })
            .eq("id", latestQuote.id);
        } catch {
          // Ignore if fallback snapshot
        }

        latestQuote.status = "confirmed";
        confirmedQuote = latestQuote;

        const orderSummary = latestQuote.line_items
          .map((l) => `${l.quantity} ${l.unit} ${l.sku_code}`)
          .join(" + ");

        await admin
          .from("customers")
          .update({ last_order_summary: orderSummary })
          .eq("id", customer.id);

        const nattuConvId = await ensureNattuKakaConversation(
          params.organization.id
        );
        const dispatchCard = [
          `[ORDER CONFIRMED — #${latestQuote.quote_number}]`,
          `Buyer: ${customer.name ?? "Buyer"} (${customer.shop_name ?? phone})`,
          `Items: ${orderSummary}`,
          `Total: ₹${latestQuote.total_inr} (${latestQuote.tax_type}) | Freight: ₹${latestQuote.freight_inr}`,
          `Margin Protected: ₹${latestQuote.margin_protected_inr}`,
          `Dispatch Pod: Please verify stock & schedule transport.`,
        ].join("\n");

        await admin.from("messages").insert({
          organization_id: params.organization.id,
          conversation_id: nattuConvId,
          chathead: "nattu_kaka",
          sender_type: "nattu_kaka",
          sender_name: "Nattu Kaka",
          body: dispatchCard,
          metadata: {
            type: "order_confirmed",
            quoteId: latestQuote.id,
            quoteNumber: latestQuote.quote_number,
          },
        });

        if (process.env.ENABLE_LIVE_WHATSAPP === "true") {
          await sendMultiPodStaffAlert({
            organizationId: params.organization.id,
            orgName: params.organization.name,
            buyerLabel: `${customer.shop_name ?? customer.name ?? phone} (${phone})`,
            reasonSummary: `Order #${latestQuote.quote_number} confirmed (Rs. ${latestQuote.total_inr})`,
            departmentPods: ["Dispatch", "Operations"],
            extraOwnerPhone: params.organization.owner_phone,
            body: dispatchCard,
          });
        }

        const confirmReply =
          intent.detectedLanguage === "english"
            ? `Order Confirmed! Quote #${latestQuote.quote_number} (${orderSummary}) for ₹${latestQuote.total_inr} is locked with our Dispatch Pod. Thank you!`
            : `Order Pakka! Quote #${latestQuote.quote_number} (${orderSummary}) kul ₹${latestQuote.total_inr} confirm ho gaya hai—hamari Dispatch team abhi schedule kar rahi hai. Dhanyawad!`;

        await admin.from("messages").insert({
          organization_id: params.organization.id,
          conversation_id: conversation.id,
          chathead: "bagha",
          sender_type: "bagha",
          sender_name: "Bagha",
          body: confirmReply,
          metadata: {
            detectedLanguage: intent.detectedLanguage,
            customerTier: customer.is_registered_regular ? "regular" : "new_welcome",
            quoteId: latestQuote.id,
            quoteNumber: latestQuote.quote_number,
            quoteStatus: "confirmed",
            modelUsed,
            latencyMs: Date.now() - startedAt,
          },
        });

        if (process.env.ENABLE_LIVE_WHATSAPP === "true") {
          await sendWhatsAppTextMessage({
            organizationId: params.organization.id,
            toPhone: phone,
            body: confirmReply,
            lastInboundAt: customer.last_inbound_at,
            templateFallback: {
              name: "sethji_utility_notification",
              bodyParams: [
                params.organization.name,
                `Order #${latestQuote.quote_number} confirmed for Rs. ${latestQuote.total_inr}`,
              ],
            },
          });
        }

        return {
          status: "confirmed",
          conversationId: conversation.id,
          customerId: customer.id,
          replyBody: confirmReply,
          quoteId: latestQuote.id,
          quoteNumber: latestQuote.quote_number,
          inspector: {
            lifecycleStatus: lifecycle.effectiveStatus,
            detectedLanguage: intent.detectedLanguage,
            customerTier: customer.is_registered_regular ? "regular" : "new_welcome",
            ragTopSku: latestQuote.line_items[0]?.sku_code ?? null,
            ragConfidence: 1,
            negotiationStep: conversation.current_negotiation_step,
            quote: null,
            basketQuote: null,
            quoteId: latestQuote.id,
            quoteNumber: latestQuote.quote_number,
            quoteStatus: "confirmed",
            modelUsed,
            latencyMs: Date.now() - startedAt,
          },
        };
      } else {
        // Quote expired -> mark expired and deterministically re-quote live rates
        try {
          await admin
            .from("quotes")
            .update({ status: "expired" })
            .eq("id", latestQuote.id);
        } catch {
          // Ignore
        }
        expiredRequoteItems = latestQuote.line_items.map((l) => ({
          query: l.sku_code,
          quantity: l.quantity,
        }));
      }
    }
  }

  // 7. Resolve requested items (multi-item basket or active context follow-up)
  const rawItems: Array<{ query: string; quantity: number | null }> =
    expiredRequoteItems ??
    (intent.items.length > 0
      ? intent.items
      : intent.itemQuery
      ? [{ query: intent.itemQuery, quantity: intent.quantity }]
      : Array.isArray(ctxObj.items)
      ? (ctxObj.items as Array<{ query: string; quantity: number | null }>)
      : typeof ctxObj.itemQuery === "string"
      ? [
          {
            query: ctxObj.itemQuery,
            quantity:
              typeof ctxObj.quantity === "number" ? ctxObj.quantity : null,
          },
        ]
      : []);

  let ragTopSku: string | null = null;
  let ragConfidence: number | null = null;
  let basketQuote: BasketQuoteResult | null = null;
  let legacyQuote: DeterministicQuoteResult | null = null;
  let escalationReason: EscalationReason | null = null;
  let escalationDetail: string | null = null;

  let nextStep = conversation.current_negotiation_step;
  if (intent.intent === "negotiate") {
    nextStep = Math.min(
      Math.max(0, params.organization.negotiation_steps - 1),
      conversation.current_negotiation_step + 1
    );
  }

  if (intent.isCreditRequest) {
    escalationReason = "credit_request";
    escalationDetail = "Buyer requested credit (udhaar) payment terms.";
  } else if (
    rawItems.length > 0 &&
    intent.intent !== "greeting" &&
    intent.intent !== "general_question"
  ) {
    const basketInputs: BasketItemInput[] = [];

    for (const reqItem of rawItems) {
      const rag = await hybridCatalogSearch({
        organizationId: params.organization.id,
        queryText: reqItem.query,
        matchCount: 3,
      });

      const top = rag.matches[0] ?? null;
      if (ragTopSku === null && top) {
        ragTopSku = top.sku_code;
        ragConfidence = top.combined_score;
      }

      if (!top || top.combined_score < 0.72) {
        escalationReason =
          !top || top.combined_score < 0.45
            ? "unlisted_sku"
            : "low_rag_confidence";
        escalationDetail = top
          ? `Hybrid RAG confidence ${top.combined_score} < 0.72 for "${reqItem.query}" (closest: ${top.sku_code}).`
          : `No live SKU match found for "${reqItem.query}".`;
        break;
      }

      // Fetch hsn_code / gst_rate_pct cleanly if not present in RPC match
      let hsnCode = top.hsn_code ?? null;
      let gstRatePct = top.gst_rate_pct;
      if (gstRatePct === undefined) {
        try {
          const { data: skuDetail } = await admin
            .from("catalog_items")
            .select("hsn_code, gst_rate_pct")
            .eq("id", top.id)
            .maybeSingle();
          const detail = skuDetail as Partial<CatalogItem> | null;
          hsnCode = detail?.hsn_code ?? hsnCode;
          gstRatePct = detail?.gst_rate_pct ?? 18;
        } catch {
          gstRatePct = 18;
        }
      }

      basketInputs.push({
        skuCode: top.sku_code,
        itemName: top.name,
        unit: top.unit,
        hsnCode,
        quantity: reqItem.quantity ?? 100,
        basePriceInr: top.base_price_inr,
        consignmentSlabs: top.consignment_slabs,
        gstRatePct: gstRatePct ?? params.organization.gst_percent ?? 18,
      });
    }

    if (!escalationReason && basketInputs.length > 0) {
      const { data: slabRows } = await admin
        .from("delivery_radius_slabs")
        .select("*")
        .eq("organization_id", params.organization.id);

      const resolvedDeliveryGeo = resolvedPincode
        ? await resolvePincodeAsync(resolvedPincode)
        : null;
      const orgBaseState =
        lookupPincode(params.organization.base_pincode)?.state ?? "MP";

      basketQuote = computeBasketQuote({
        items: basketInputs,
        isRegisteredRegular: customer.is_registered_regular,
        regularCapPct: Number(params.organization.negotiation_regular_cap),
        newCustomerCapPct: Number(params.organization.negotiation_new_cap),
        negotiationSteps: params.organization.negotiation_steps,
        currentNegotiationStep: nextStep,
        requestedDiscountPct: intent.requestedDiscountPct,
        creditRequested: intent.isCreditRequest,
        orgBaseLat: params.organization.base_lat,
        orgBaseLng: params.organization.base_lng,
        orgBasePincode: params.organization.base_pincode,
        orgBaseState,
        deliveryPincode: resolvedPincode,
        resolvedDeliveryGeo,
        radiusSlabs: (slabRows ?? []) as DeliveryRadiusSlab[],
        defaultGstPercent: params.organization.gst_percent ?? 18,
      });

      legacyQuote = basketToLegacyQuote(basketQuote);

      if (basketQuote.escalationRequired && basketQuote.escalationReason) {
        escalationReason = basketQuote.escalationReason;
        escalationDetail = basketQuote.escalationDetail;
      }
    }
  }

  // 8. Persist Quote Ledger Row (when quote computed & not escalated) OR Escalate
  let escalationId: string | undefined;
  let quoteId: string | undefined;
  let quoteNumber: string | undefined;
  let quoteSnapshot: Quote | undefined;

  if (escalationReason) {
    const { data: escRow, error: escErr } = await admin
      .from("escalations")
      .insert({
        organization_id: params.organization.id,
        customer_id: customer.id,
        conversation_id: conversation.id,
        reason: escalationReason,
        requested_summary: {
          summary: escalationDetail,
          items: rawItems,
          deliveryPincode: resolvedPincode,
          requestedDiscountPct: intent.requestedDiscountPct,
          quote: legacyQuote,
          basketQuote,
          buyerLanguage: intent.detectedLanguage,
        },
        status: "pending",
      })
      .select("id")
      .single();

    if (!escErr && escRow) {
      escalationId = escRow.id;
    }

    await admin
      .from("conversations")
      .update({
        status: "awaiting_owner",
        current_negotiation_step: nextStep,
        active_quote_context: {
          items: rawItems,
          itemQuery: rawItems[0]?.query ?? null,
          quantity: rawItems[0]?.quantity ?? null,
          deliveryPincode: resolvedPincode,
          skuCode: ragTopSku,
        },
      })
      .eq("id", conversation.id);

    const nattuConvId = await ensureNattuKakaConversation(
      params.organization.id
    );
    const nattuBody = [
      `[ESCALATION: ${escalationReason.toUpperCase()}]`,
      `Buyer: ${customer.name ?? "New Lead"} (${customer.shop_name ?? phone}) — ${customer.is_registered_regular ? "Regular" : "New/Visiting"}`,
      `Detail: ${escalationDetail}`,
      legacyQuote
        ? `Base Quote: ${legacyQuote.itemName} (Subtotal ₹${legacyQuote.lineSubtotalInr})`
        : "",
      `Action needed: Approve, Counter ₹X, or Reject in Studio.`,
    ]
      .filter(Boolean)
      .join("\n");

    await admin.from("messages").insert({
      organization_id: params.organization.id,
      conversation_id: nattuConvId,
      chathead: "nattu_kaka",
      sender_type: "nattu_kaka",
      sender_name: "Nattu Kaka",
      body: nattuBody,
      metadata: {
        escalationId,
        reason: escalationReason,
        baghaConversationId: conversation.id,
      },
    });

    if (process.env.ENABLE_LIVE_WHATSAPP === "true") {
      await sendMultiPodStaffAlert({
        organizationId: params.organization.id,
        orgName: params.organization.name,
        buyerLabel: `${customer.shop_name ?? customer.name ?? phone} (${phone})`,
        reasonSummary: escalationDetail ?? escalationReason.replace(/_/g, " "),
        onlyEscalationSubscribers: true,
        extraOwnerPhone: params.organization.owner_phone,
        body: nattuBody,
      });
    }
  } else {
    if (basketQuote) {
      quoteNumber = buildQuoteNumber();
      const validUntil = new Date(
        Date.now() + 24 * 60 * 60 * 1000
      ).toISOString();
      const generatedId = crypto.randomUUID();

      quoteSnapshot = {
        id: generatedId,
        organization_id: params.organization.id,
        customer_id: customer.id,
        conversation_id: conversation.id,
        quote_number: quoteNumber,
        line_items: basketQuote.lineItems,
        subtotal_inr: basketQuote.subtotalInr,
        discount_pct: basketQuote.appliedDiscountPct,
        discount_inr: basketQuote.discountAmountInr,
        freight_inr: basketQuote.freightFeeInr,
        tax_type: basketQuote.taxType,
        cgst_inr: basketQuote.cgstInr,
        sgst_inr: basketQuote.sgstInr,
        igst_inr: basketQuote.igstInr,
        total_inr: basketQuote.grandTotalInr,
        margin_protected_inr: basketQuote.marginProtectedInr,
        status: "sent",
        valid_until: validUntil,
        created_at: new Date().toISOString(),
      };
      quoteId = generatedId;

      try {
        await admin
          .from("quotes")
          .update({ status: "superseded" })
          .eq("organization_id", params.organization.id)
          .eq("customer_id", customer.id)
          .eq("status", "sent");

        const { data: insertedQuote } = await admin
          .from("quotes")
          .insert({
            id: generatedId,
            organization_id: params.organization.id,
            customer_id: customer.id,
            conversation_id: conversation.id,
            quote_number: quoteNumber,
            line_items: basketQuote.lineItems,
            subtotal_inr: basketQuote.subtotalInr,
            discount_pct: basketQuote.appliedDiscountPct,
            discount_inr: basketQuote.discountAmountInr,
            freight_inr: basketQuote.freightFeeInr,
            tax_type: basketQuote.taxType,
            cgst_inr: basketQuote.cgstInr,
            sgst_inr: basketQuote.sgstInr,
            igst_inr: basketQuote.igstInr,
            total_inr: basketQuote.grandTotalInr,
            margin_protected_inr: basketQuote.marginProtectedInr,
            status: "sent",
            valid_until: validUntil,
          })
          .select("id")
          .single();

        if (insertedQuote?.id) {
          quoteId = insertedQuote.id;
          quoteSnapshot.id = insertedQuote.id;
        }
      } catch {
        // Graceful fallback via metadata snapshot if 003 quotes table not yet migrated
      }
    }

    await admin
      .from("conversations")
      .update({
        status: "open",
        current_negotiation_step: nextStep,
        active_quote_context: {
          items: rawItems,
          itemQuery: rawItems[0]?.query ?? null,
          quantity: rawItems[0]?.quantity ?? null,
          deliveryPincode: resolvedPincode,
          skuCode: ragTopSku,
          lastQuote: legacyQuote,
          lastQuoteSnapshot: quoteSnapshot ?? null,
        },
      })
      .eq("id", conversation.id);
  }

  // 9. Compose Language-Matched Bagha Reply (STRICTLY using deterministic numbers)
  let replyBody: string;
  try {
    const { text, telemetry } = await generateTextWithFallback({
      systemInstruction: [
        `You are Bagha, the warm, trustworthy WhatsApp sales assistant for "${params.organization.name}" (${params.organization.base_city}).`,
        `CRITICAL LANGUAGE RULE: Reply strictly in language/script "${intent.detectedLanguage}". Match the buyer's exact script and warmth.`,
        `CRITICAL MATH RULE: NEVER change or invent any rupee number, discount %, freight fee, or GST. Copy the exact numbers from the provided deterministic JSON.`,
        customer.is_registered_regular
          ? `This buyer is a REGISTERED REGULAR (${customer.name ?? ""}, ${customer.shop_name ?? ""}). Greet warmly and reference their previous order: "${customer.last_order_summary ?? "recent supply"}".`
          : `This buyer is a NEW/VISITING buyer. Build warm rapport first. If offering a discount (>0%), frame it explicitly as a "One-Time First-Consignment Welcome Rate".`,
        escalationReason
          ? `This request requires Sethji (Owner) approval because of "${escalationReason}". Politely tell the buyer you are confirming directly with Sethji and will revert shortly without rejecting them.`
          : basketQuote
          ? `Present Quote #${quoteNumber} with all line items, Discount if >0%, Single Truck Freight, ${basketQuote.taxType === "IGST" ? "IGST" : "CGST + SGST"}, and Grand Total (valid 24h). Tell them to reply "confirm" to lock dispatch.${!resolvedPincode ? " Also politely ask for their 6-digit delivery pincode to include exact freight." : ""}`
          : `Greet warmly and ask which material, quantity, and delivery pincode they need today.`,
      ].join("\n"),
      contents: [
        {
          role: "user",
          parts: [
            {
              text: JSON.stringify({
                buyerMessage: params.messageBody,
                quoteNumber,
                escalationReason,
                deterministicBasketQuote: basketQuote,
                hasPincode: Boolean(resolvedPincode),
                expiredRequote: Boolean(expiredRequoteItems),
              }),
            },
          ],
        },
      ],
      temperature: 0.35,
    });
    replyBody = text.trim();
    modelUsed = telemetry.modelUsed;
  } catch {
    if (escalationReason) {
      replyBody =
        intent.detectedLanguage === "english"
          ? `Thank you for the inquiry! Let me confirm this special request with Sethji and get right back to you shortly.`
          : `Dhanyawad ji! Aapki requirement main Sethji se confirm karke abhi turant batata hoon.`;
    } else if (basketQuote) {
      const itemLines = basketQuote.lineItems
        .map(
          (l) =>
            `• ${l.name} (${l.quantity} ${l.unit}) @ ₹${l.unit_price_inr}/${l.unit} = ₹${l.line_subtotal_inr}`
        )
        .join("\n");
      const taxLine =
        basketQuote.taxType === "IGST"
          ? `IGST: ₹${basketQuote.igstInr}`
          : `CGST: ₹${basketQuote.cgstInr} + SGST: ₹${basketQuote.sgstInr}`;
      replyBody = `${expiredRequoteItems ? "Previous quote expired—updated live quote " : "Quote "}#${quoteNumber}:\n${itemLines}${
        basketQuote.appliedDiscountPct > 0
          ? `\n${customer.is_registered_regular ? "Loyalty" : "One-Time First-Consignment Welcome"} Discount (${basketQuote.appliedDiscountPct}%): -₹${basketQuote.discountAmountInr}`
          : ""
      }\nFreight: ₹${basketQuote.freightFeeInr} | ${taxLine}\nTotal: ₹${basketQuote.grandTotalInr} (Valid 24h). Reply "confirm" to book dispatch!`;
    } else {
      replyBody = customer.is_registered_regular
        ? `Namaste ${customer.name ?? "ji"} (${customer.shop_name ?? ""})! ${customer.last_order_summary ? `Pichli supply (${customer.last_order_summary}) ke baad ` : ""}aaj kya material aur quantity chahiye?`
        : `Namaste ji! ${params.organization.name} mein swagat hai. Batayein kaunsa material, kitni quantity, aur kis pincode par chahiye?`;
    }
  }

  const latencyMs = Date.now() - startedAt;

  // 10. Persist Bagha reply + send via WhatsApp if live
  await admin.from("messages").insert({
    organization_id: params.organization.id,
    conversation_id: conversation.id,
    chathead: "bagha",
    sender_type: "bagha",
    sender_name: "Bagha",
    body: replyBody,
    metadata: {
      detectedLanguage: intent.detectedLanguage,
      customerTier: customer.is_registered_regular ? "regular" : "new_welcome",
      ragTopSku,
      ragConfidence,
      negotiationStep: nextStep,
      quote: legacyQuote,
      basketQuote,
      quoteId: quoteId ?? null,
      quoteNumber: quoteNumber ?? null,
      quoteStatus: confirmedQuote ? "confirmed" : quoteId ? "sent" : null,
      quoteSnapshot: quoteSnapshot ?? null,
      escalationId,
      modelUsed,
      latencyMs,
    },
  });

  // Best-effort monthly reply meter increment
  try {
    const nextCount = (params.organization.monthly_reply_count ?? 0) + 1;
    await admin
      .from("organizations")
      .update({ monthly_reply_count: nextCount })
      .eq("id", params.organization.id);
  } catch {
    // Ignore if 002 columns not yet applied
  }

  if (process.env.ENABLE_LIVE_WHATSAPP === "true") {
    const templateFallback = quoteNumber
      ? {
          name: "sethji_quote_followup" as const,
          bodyParams: [
            quoteNumber,
            params.organization.name,
            quoteSnapshot?.valid_until ?? "24 hours",
          ],
        }
      : {
          name: "sethji_utility_notification" as const,
          bodyParams: [params.organization.name, replyBody.slice(0, 300)],
        };

    await sendWhatsAppTextMessage({
      organizationId: params.organization.id,
      toPhone: phone,
      body: replyBody,
      lastInboundAt: customer.last_inbound_at,
      templateFallback,
    });
  }

  return {
    status: escalationReason ? "escalated" : "replied",
    conversationId: conversation.id,
    customerId: customer.id,
    replyBody,
    escalationId,
    quoteId,
    quoteNumber,
    inspector: {
      lifecycleStatus: lifecycle.effectiveStatus,
      detectedLanguage: intent.detectedLanguage,
      customerTier: customer.is_registered_regular ? "regular" : "new_welcome",
      ragTopSku,
      ragConfidence,
      negotiationStep: nextStep,
      quote: legacyQuote,
      basketQuote,
      quoteId: quoteId ?? null,
      quoteNumber: quoteNumber ?? null,
      quoteStatus: quoteId ? "sent" : null,
      modelUsed,
      latencyMs,
    },
  };
}
