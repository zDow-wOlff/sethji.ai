import { createAdminClient } from "@/lib/supabase/admin";
import { normalizeIndianPhone } from "@/lib/phone";
import { sendWhatsAppTextMessage } from "@/lib/whatsapp/sender";
import type {
  FailoverNotification,
  FailoverRecipient,
  Organization,
  StaffMember,
} from "@/types/database";

const FAILOVER_COOLDOWN_MS = 2 * 60 * 60 * 1000;

export interface TriggerFailoverInput {
  organization: Pick<Organization, "id" | "name" | "owner_name" | "owner_phone">;
  customerPhone: string;
  customerName?: string | null;
  incomingMessage: string;
}

export interface TriggerFailoverResult {
  notification: FailoverNotification;
  throttledByCooldown: boolean;
}

/**
 * 0-Second All-Hands Failover with 2-hour per-buyer WhatsApp broadcast cooldown:
 * - Broadcasts simultaneously to owner_phone and active staff_members (deduplicated by E.164 phone)
 * - Throttles live WhatsApp sends to 1 broadcast per buyer thread per 2-hour window
 * - Always logs every incoming buyer message to `failover_notifications` for the web feed
 */
export async function triggerZeroSecondFailover(
  input: TriggerFailoverInput
): Promise<TriggerFailoverResult> {
  const admin = createAdminClient();
  const normalizedCustomerPhone =
    normalizeIndianPhone(input.customerPhone) || input.customerPhone;

  const { data: staffRows, error: staffErr } = await admin
    .from("staff_members")
    .select("*")
    .eq("organization_id", input.organization.id)
    .eq("active", true);

  if (staffErr) {
    throw new Error(`Failed to load staff for failover: ${staffErr.message}`);
  }

  const deduped = new Map<
    string,
    {
      name: string;
      phone: string;
      role: StaffMember["role"];
      lastInboundAt?: string | null;
    }
  >();

  const ownerPhone = normalizeIndianPhone(input.organization.owner_phone);
  if (ownerPhone) {
    deduped.set(ownerPhone, {
      name: input.organization.owner_name,
      phone: ownerPhone,
      role: "owner",
    });
  }

  for (const member of (staffRows ?? []) as StaffMember[]) {
    const normalized = normalizeIndianPhone(member.phone);
    if (!normalized) continue;
    const existing = deduped.get(normalized);
    if (existing) {
      if (member.last_inbound_at && !existing.lastInboundAt) {
        existing.lastInboundAt = member.last_inbound_at;
      }
      continue;
    }
    deduped.set(normalized, {
      name: member.name,
      phone: normalized,
      role: member.role,
      lastInboundAt: member.last_inbound_at ?? null,
    });
  }

  // Check 2-hour WhatsApp broadcast cooldown for this buyer phone
  const cooldownCutoff = new Date(
    Date.now() - FAILOVER_COOLDOWN_MS
  ).toISOString();
  const { data: recentFailover } = await admin
    .from("failover_notifications")
    .select("id, delivered_at")
    .eq("organization_id", input.organization.id)
    .eq("customer_phone", normalizedCustomerPhone)
    .gte("delivered_at", cooldownCutoff)
    .limit(1)
    .maybeSingle();

  const throttledByCooldown = Boolean(recentFailover?.id);

  const alertBody = [
    `[SETH.JI FAILOVER ALERT — ${input.organization.name}]`,
    `Bagha AI is paused (Grace Window). Direct buyer message requires manual reply:`,
    `Buyer: ${input.customerName ? `${input.customerName} (${normalizedCustomerPhone})` : normalizedCustomerPhone}`,
    `Message: "${input.incomingMessage}"`,
    throttledByCooldown
      ? `(Logged to web feed; WhatsApp broadcast throttled under 2h cooldown)`
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  const recipients: FailoverRecipient[] = [];
  const liveWhatsAppEnabled = process.env.ENABLE_LIVE_WHATSAPP === "true";

  const dispatchPromises = Array.from(deduped.values()).map(async (target) => {
    if (!liveWhatsAppEnabled || throttledByCooldown) {
      recipients.push({
        name: target.name,
        phone: target.phone,
        role: target.role,
        channel: "simulator",
        status: "sent",
      });
      return;
    }

    const result = await sendWhatsAppTextMessage({
      organizationId: input.organization.id,
      toPhone: target.phone,
      body: alertBody,
      lastInboundAt: target.lastInboundAt,
      templateFallback: {
        name: "sethji_grace_failover_alert",
        bodyParams: [
          input.organization.name,
          normalizedCustomerPhone,
          input.incomingMessage.slice(0, 500),
        ],
      },
    });

    recipients.push({
      name: target.name,
      phone: target.phone,
      role: target.role,
      channel: result.mode === "live" ? "whatsapp" : "simulator",
      status: result.ok ? "sent" : "failed",
    });
  });

  await Promise.all(dispatchPromises);

  const { data: inserted, error: insertErr } = await admin
    .from("failover_notifications")
    .insert({
      organization_id: input.organization.id,
      customer_phone: normalizedCustomerPhone,
      message_body: alertBody,
      recipients,
    })
    .select("*")
    .single();

  if (insertErr || !inserted) {
    throw new Error(
      `Failed to persist failover notification: ${insertErr?.message}`
    );
  }

  return {
    notification: inserted as FailoverNotification,
    throttledByCooldown,
  };
}
