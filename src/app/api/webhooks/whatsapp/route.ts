import { after, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { normalizeIndianPhone } from "@/lib/phone";
import {
  checkRateLimit,
  claimWebhookEvent,
  verifyHmacSha256,
} from "@/lib/security/webhook";
import { processBaghaInboundMessage } from "@/lib/agents/bagha";
import { processNattuKakaCommand } from "@/lib/agents/nattuKaka";
import { transcribeAudioWithGemini } from "@/lib/ai/geminiClient";
import { getTestOverrides } from "@/lib/testing/runtimeOverrides";
import type { Organization } from "@/types/database";

interface MetaWebhookPayload {
  entry?: Array<{
    changes?: Array<{
      value?: {
        metadata?: {
          phone_number_id?: string;
          display_phone_number?: string;
        };
        contacts?: Array<{
          wa_id?: string;
          profile?: { name?: string };
        }>;
        messages?: Array<{
          id?: string;
          from?: string;
          type?: string;
          text?: { body?: string };
          audio?: { id?: string; mime_type?: string };
          referral?: { source_type?: string; headline?: string };
        }>;
      };
    }>;
  }>;
}

interface DeferredTask {
  org: Organization;
  senderPhone: string;
  bodyText: string;
  audioMediaId?: string | null;
  audioMimeType?: string | null;
  accessToken?: string | null;
  isStaffOrOwner: boolean;
  contactName: string | null;
  sourceChannel: string;
}

async function fetchMetaAudioAsBase64(params: {
  mediaId: string;
  accessToken: string;
}): Promise<string | null> {
  try {
    const metaRes = await fetch(
      `https://graph.facebook.com/v22.0/${params.mediaId}`,
      {
        headers: { Authorization: `Bearer ${params.accessToken}` },
        signal: AbortSignal.timeout(5000),
      }
    );
    if (!metaRes.ok) return null;
    const metaJson = (await metaRes.json()) as { url?: string };
    if (!metaJson.url) return null;

    const binRes = await fetch(metaJson.url, {
      headers: { Authorization: `Bearer ${params.accessToken}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!binRes.ok) return null;
    const buf = Buffer.from(await binRes.arrayBuffer());
    return buf.toString("base64");
  } catch {
    return null;
  }
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  if (mode !== "subscribe" || !challenge || !token) {
    return NextResponse.json(
      { error: "Invalid verification request" },
      { status: 400 }
    );
  }

  const globalVerify = process.env.META_VERIFY_TOKEN;
  if (globalVerify && token === globalVerify) {
    return new Response(challenge, { status: 200 });
  }

  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from("organization_integrations")
      .select("id")
      .eq("whatsapp_verify_token", token)
      .limit(1)
      .maybeSingle();

    if (data?.id) {
      return new Response(challenge, { status: 200 });
    }
  } catch {
    // Table may not exist yet before 002 migration
  }

  return NextResponse.json({ error: "Verify token mismatch" }, { status: 403 });
}

export async function POST(request: Request) {
  const ip = request.headers.get("x-forwarded-for") ?? "local";
  const rl = await checkRateLimit(`wa_webhook:${ip}`, 120);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const rawBody = await request.text();
  let payload: MetaWebhookPayload;
  try {
    payload = JSON.parse(rawBody) as MetaWebhookPayload;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const admin = createAdminClient();
  const signatureHeader = request.headers.get("x-hub-signature-256");
  const deferredTasks: DeferredTask[] = [];
  const nowIso = new Date().toISOString();

  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value;
      if (!value?.messages?.length) continue;

      const phoneNumberId = value.metadata?.phone_number_id;
      let org: Organization | null = null;
      let appSecret = process.env.META_APP_SECRET ?? "";
      let orgAccessToken: string | null = null;

      if (phoneNumberId) {
        try {
          const { data: integration } = await admin
            .from("organization_integrations")
            .select("organization_id, whatsapp_app_secret, whatsapp_access_token")
            .eq("whatsapp_phone_number_id", phoneNumberId)
            .maybeSingle();

          if (integration?.organization_id) {
            if (integration.whatsapp_app_secret) {
              appSecret = integration.whatsapp_app_secret;
            }
            orgAccessToken = integration.whatsapp_access_token ?? null;
            const { data: orgRow } = await admin
              .from("organizations")
              .select("*")
              .eq("id", integration.organization_id)
              .maybeSingle();
            org = (orgRow as Organization | null) ?? null;
          }
        } catch {
          // Fallback if 002 table not applied yet
        }
      }

      if (appSecret) {
        const sigValid = verifyHmacSha256({
          rawBody,
          signatureHeader,
          secret: appSecret,
          prefix: "sha256=",
        });
        if (!sigValid) {
          return NextResponse.json(
            { error: "Invalid X-Hub-Signature-256" },
            { status: 401 }
          );
        }
      }

      if (!org) {
        const { data: fallbackOrg } = await admin
          .from("organizations")
          .select("*")
          .order("created_at", { ascending: true })
          .limit(1)
          .maybeSingle();
        org = (fallbackOrg as Organization | null) ?? null;
      }

      if (!org) continue;

      for (const msg of value.messages) {
        const eventId = msg.id ?? `${msg.from}_${Date.now()}`;
        const fresh = await claimWebhookEvent({
          provider: "whatsapp",
          eventId,
          organizationId: org.id,
        });
        if (!fresh) continue;

        const senderPhone = normalizeIndianPhone(msg.from ?? "");
        const bodyText = msg.text?.body?.trim() ?? "";
        const audioMediaId = msg.type === "audio" ? msg.audio?.id ?? null : null;
        const audioMimeType =
          msg.type === "audio" ? msg.audio?.mime_type ?? "audio/ogg" : null;
        if (!senderPhone || (!bodyText && !audioMediaId)) continue;

        const isOwner =
          senderPhone === normalizeIndianPhone(org.owner_phone);
        const { data: staffMatch } = await admin
          .from("staff_members")
          .select("id")
          .eq("organization_id", org.id)
          .eq("phone", senderPhone)
          .eq("active", true)
          .maybeSingle();

        const isStaffOrOwner = Boolean(isOwner || staffMatch);

        // Best-effort 24h inbound window update
        try {
          if (isStaffOrOwner) {
            await admin
              .from("staff_members")
              .update({ last_inbound_at: nowIso })
              .eq("organization_id", org.id)
              .eq("phone", senderPhone);
          } else {
            await admin
              .from("customers")
              .update({ last_inbound_at: nowIso })
              .eq("organization_id", org.id)
              .eq("phone", senderPhone);
          }
        } catch {
          // Ignore if 003 column not yet applied
        }

        const contactName =
          value.contacts?.find((c) => c.wa_id === msg.from)?.profile?.name ??
          null;
        const sourceChannel = msg.referral?.source_type
          ? msg.referral.source_type.toLowerCase()
          : "whatsapp";

        deferredTasks.push({
          org,
          senderPhone,
          bodyText,
          audioMediaId,
          audioMimeType,
          accessToken: orgAccessToken,
          isStaffOrOwner,
          contactName,
          sourceChannel,
        });
      }
    }
  }

  // Non-blocking Meta Webhook: return 200 OK immediately and run AI/failover in after()
  if (deferredTasks.length > 0) {
    const runDeferred = async () => {
      for (const task of deferredTasks) {
        try {
          let resolvedText = task.bodyText;
          if (!resolvedText && task.audioMediaId && task.accessToken) {
            const b64 = await fetchMetaAudioAsBase64({
              mediaId: task.audioMediaId,
              accessToken: task.accessToken,
            });
            if (b64) {
              const transcribed = await transcribeAudioWithGemini({
                base64Audio: b64,
                mimeType: task.audioMimeType ?? "audio/ogg",
                contextHint: task.isStaffOrOwner ? "staff" : "buyer",
              });
              resolvedText = transcribed.transcript;
            }
          }
          if (!resolvedText) continue;

          if (task.isStaffOrOwner) {
            await processNattuKakaCommand({
              organization: task.org,
              senderPhone: task.senderPhone,
              messageBody: resolvedText,
            });
          } else {
            await processBaghaInboundMessage({
              organization: task.org,
              customerPhone: task.senderPhone,
              customerName: task.contactName,
              sourceChannel: task.sourceChannel,
              messageBody: resolvedText,
            });
          }
        } catch (err) {
          console.error("Deferred WhatsApp webhook processing error:", err);
        }
      }
    };

    const afterHook = getTestOverrides()?.afterHook;
    if (afterHook) {
      afterHook(runDeferred);
    } else {
      after(runDeferred);
    }
  }

  return NextResponse.json({ ok: true, queued: deferredTasks.length });
}
