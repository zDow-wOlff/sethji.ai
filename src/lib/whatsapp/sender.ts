import { createAdminClient } from "@/lib/supabase/admin";
import { normalizeIndianPhone } from "@/lib/phone";
import type { StaffMember } from "@/types/database";

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

export type MetaUtilityTemplateName =
  | "sethji_utility_notification"
  | "sethji_staff_escalation_alert"
  | "sethji_grace_failover_alert"
  | "sethji_quote_followup"
  | "sethji_escalation_resolution";

export const META_TEMPLATE_PARAM_COUNTS: Record<MetaUtilityTemplateName, number> = {
  sethji_utility_notification: 2,
  sethji_staff_escalation_alert: 3,
  sethji_grace_failover_alert: 3,
  sethji_quote_followup: 3,
  sethji_escalation_resolution: 3,
};

export interface WhatsAppTemplateFallback {
  name: MetaUtilityTemplateName;
  languageCode?: string;
  bodyParams: string[];
}

export interface WhatsAppSendResult {
  ok: boolean;
  mode: "live" | "simulator";
  usedTemplate?: boolean;
  providerMessageId?: string;
  error?: string;
}

export function isOutside24HourWindow(
  lastInboundAt: string | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!lastInboundAt) return false;
  const ts = new Date(lastInboundAt).getTime();
  if (!Number.isFinite(ts)) return false;
  return nowMs - ts > TWENTY_FOUR_HOURS_MS;
}

export function sanitizeTemplateParam(value: string | null | undefined, maxLen = 400): string {
  const cleaned = String(value ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/ {2,}/g, " ")
    .trim();
  if (!cleaned) return "N/A";
  return cleaned.slice(0, maxLen);
}

/**
 * Builds the exact Meta Cloud API message payload, switching cleanly between
 * free-form text (within 24h) and strictly aligned UTILITY templates (>24h).
 */
export function buildMetaMessagePayload(params: {
  toPhone: string;
  body: string;
  lastInboundAt?: string | null;
  templateFallback?: WhatsAppTemplateFallback;
  nowMs?: number;
}): {
  outsideWindow: boolean;
  payload: Record<string, unknown>;
} {
  const normalizedTo = normalizeIndianPhone(params.toPhone).replace(/^\+/, "");
  const outsideWindow = isOutside24HourWindow(params.lastInboundAt, params.nowMs);

  if (!outsideWindow) {
    return {
      outsideWindow: false,
      payload: {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: normalizedTo,
        type: "text",
        text: {
          preview_url: false,
          body: params.body,
        },
      },
    };
  }

  const templateName: MetaUtilityTemplateName =
    params.templateFallback?.name ?? "sethji_utility_notification";
  const expectedCount = META_TEMPLATE_PARAM_COUNTS[templateName];
  const rawParams = params.templateFallback?.bodyParams ?? [
    "seth.ji Desk",
    params.body,
  ];

  const alignedParams: string[] = [];
  for (let i = 0; i < expectedCount; i++) {
    alignedParams.push(sanitizeTemplateParam(rawParams[i]));
  }

  return {
    outsideWindow: true,
    payload: {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: normalizedTo,
      type: "template",
      template: {
        name: templateName,
        language: {
          code: params.templateFallback?.languageCode ?? "en",
        },
        components: [
          {
            type: "body",
            parameters: alignedParams.map((text) => ({ type: "text", text })),
          },
        ],
      },
    },
  };
}

/**
 * Sends a WhatsApp message via Meta Cloud API when ENABLE_LIVE_WHATSAPP=true.
 * Automatically switches to a structured UTILITY Template when lastInboundAt > 24h
 * to prevent Meta Error 131047.
 */
export async function sendWhatsAppTextMessage(params: {
  organizationId: string;
  toPhone: string;
  body: string;
  lastInboundAt?: string | null;
  templateFallback?: WhatsAppTemplateFallback;
}): Promise<WhatsAppSendResult> {
  const { outsideWindow, payload: messagePayload } = buildMetaMessagePayload({
    toPhone: params.toPhone,
    body: params.body,
    lastInboundAt: params.lastInboundAt,
    templateFallback: params.templateFallback,
  });

  if (process.env.ENABLE_LIVE_WHATSAPP !== "true") {
    return {
      ok: true,
      mode: "simulator",
      usedTemplate: outsideWindow,
      providerMessageId: `sim_${Date.now()}`,
    };
  }

  try {
    const admin = createAdminClient();
    const { data: integration, error } = await admin
      .from("organization_integrations")
      .select("whatsapp_phone_number_id, whatsapp_access_token")
      .eq("organization_id", params.organizationId)
      .maybeSingle();

    if (
      error ||
      !integration?.whatsapp_phone_number_id ||
      !integration?.whatsapp_access_token
    ) {
      return {
        ok: false,
        mode: "simulator",
        usedTemplate: outsideWindow,
        error: "WhatsApp Cloud API credentials not configured for organization",
      };
    }

    const res = await fetch(
      `https://graph.facebook.com/v22.0/${integration.whatsapp_phone_number_id}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${integration.whatsapp_access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(messagePayload),
      }
    );

    const payload = (await res.json()) as {
      messages?: Array<{ id: string }>;
      error?: { message?: string };
    };

    if (!res.ok) {
      return {
        ok: false,
        mode: "live",
        usedTemplate: outsideWindow,
        error: payload.error?.message ?? `HTTP ${res.status}`,
      };
    }

    return {
      ok: true,
      mode: "live",
      usedTemplate: outsideWindow,
      providerMessageId: payload.messages?.[0]?.id,
    };
  } catch (err) {
    return {
      ok: false,
      mode: "live",
      usedTemplate: outsideWindow,
      error: err instanceof Error ? err.message : "Unknown WhatsApp send error",
    };
  }
}

/**
 * Multi-Pod Staff Sender (2026 Meta 8-participant Group API cap compliant):
 * Routes internal alerts to department pods via direct batched WhatsApp messages
 * with automatic 24h UTILITY Template fallback (`sethji_staff_escalation_alert`, 3 params).
 */
export async function sendMultiPodStaffAlert(params: {
  organizationId: string;
  orgName?: string;
  buyerLabel?: string;
  reasonSummary?: string;
  departmentPods?: string[];
  onlyEscalationSubscribers?: boolean;
  body: string;
  extraOwnerPhone?: string;
}): Promise<{
  deliveredCount: number;
  podsNotified: string[];
  recipients: Array<{
    name: string;
    phone: string;
    pod: string;
    mode: string;
    ok: boolean;
  }>;
}> {
  const admin = createAdminClient();
  let query = admin
    .from("staff_members")
    .select("*")
    .eq("organization_id", params.organizationId)
    .eq("active", true);

  if (params.onlyEscalationSubscribers) {
    query = query.eq("notify_on_escalation", true);
  }

  const { data: staffRows } = await query;
  const targets = new Map<
    string,
    {
      name: string;
      phone: string;
      pod: string;
      lastInboundAt?: string | null;
    }
  >();

  if (params.extraOwnerPhone) {
    const ownerNorm = normalizeIndianPhone(params.extraOwnerPhone);
    if (ownerNorm) {
      targets.set(ownerNorm, {
        name: "Owner",
        phone: ownerNorm,
        pod: "Management",
      });
    }
  }

  for (const row of (staffRows ?? []) as StaffMember[]) {
    if (
      params.departmentPods &&
      params.departmentPods.length > 0 &&
      !params.departmentPods.includes(row.department_pod) &&
      row.role !== "owner" &&
      row.role !== "admin"
    ) {
      continue;
    }
    const norm = normalizeIndianPhone(row.phone);
    if (!norm) continue;
    const existing = targets.get(norm);
    if (existing) {
      if (row.last_inbound_at && !existing.lastInboundAt) {
        existing.lastInboundAt = row.last_inbound_at;
      }
      continue;
    }
    targets.set(norm, {
      name: row.name,
      phone: norm,
      pod: row.department_pod,
      lastInboundAt: row.last_inbound_at ?? null,
    });
  }

  const recipients: Array<{
    name: string;
    phone: string;
    pod: string;
    mode: string;
    ok: boolean;
  }> = [];

  await Promise.all(
    Array.from(targets.values()).map(async (target) => {
      const res = await sendWhatsAppTextMessage({
        organizationId: params.organizationId,
        toPhone: target.phone,
        body: params.body,
        lastInboundAt: target.lastInboundAt,
        templateFallback: {
          name: "sethji_staff_escalation_alert",
          bodyParams: [
            params.orgName ?? "seth.ji Desk",
            params.buyerLabel ?? target.pod,
            params.reasonSummary ?? params.body.slice(0, 300),
          ],
        },
      });
      recipients.push({
        name: target.name,
        phone: target.phone,
        pod: target.pod,
        mode: res.mode,
        ok: res.ok,
      });
    })
  );

  return {
    deliveredCount: recipients.filter((r) => r.ok).length,
    podsNotified: Array.from(new Set(recipients.map((r) => r.pod))),
    recipients,
  };
}
