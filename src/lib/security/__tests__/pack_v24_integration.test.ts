(process.env as Record<string, string>).NODE_ENV = "test";

import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { setTestOverrides } from "../../testing/runtimeOverrides";
import {
  buildMetaMessagePayload,
  META_TEMPLATE_PARAM_COUNTS,
  type MetaUtilityTemplateName,
} from "../../whatsapp/sender";
import type { Organization } from "../../../types/database";

import { POST as whatsappPost } from "../../../app/api/webhooks/whatsapp/route";
import { POST as razorpayPost } from "../../../app/api/webhooks/razorpay/route";
import { POST as indiamartPost } from "../../../app/api/webhooks/indiamart/route";
import { POST as catalogApprovePost } from "../../../app/api/catalog/approve/route";
import { POST as catalogIngestPost } from "../../../app/api/catalog/ingest/route";
import { POST as escalationsPost } from "../../../app/api/studio/escalations/route";
import { PATCH as settingsPatch } from "../../../app/api/settings/route";
import { POST as staffPost } from "../../../app/api/staff/route";

interface MockMutation {
  table: string;
  op: "insert" | "update" | "upsert";
  payload: Record<string, unknown>;
}

function createMockAdmin(options?: {
  org?: Organization;
  appSecret?: string;
  indiaMartSecret?: string;
}) {
  const org: Organization = options?.org ?? {
    id: "11111111-1111-1111-1111-111111111111",
    owner_user_id: "22222222-2222-2222-2222-222222222222",
    name: "Shree Balaji Hardware & Steel",
    owner_name: "Rajesh Agrawal",
    owner_phone: "+919826011001",
    business_persona: "mid_20_50",
    base_pincode: "452001",
    base_city: "Indore",
    base_lat: 22.7196,
    base_lng: 75.8577,
    subscription_status: "TRIAL_ACTIVE",
    trial_starts_at: "2026-12-15T00:00:00Z",
    trial_ends_at: "2026-12-22T00:00:00Z",
    grace_ends_at: "2027-01-06T00:00:00Z",
    plan_tier: "trial",
    negotiation_regular_cap: 5,
    negotiation_new_cap: 10,
    negotiation_steps: 3,
    onboarding_completed: true,
    monthly_reply_count: 140,
    monthly_reply_limit: 1500,
    created_at: "2026-12-15T00:00:00Z",
    updated_at: "2026-12-15T00:00:00Z",
  };

  const mutations: MockMutation[] = [];
  const seenWebhookEvents = new Set<string>();

  function buildChain(table: string) {
    const filters: Record<string, unknown> = {};
    const chain = {
      select: () => chain,
      eq: (col: string, val: unknown) => {
        filters[col] = val;
        return chain;
      },
      order: () => chain,
      limit: () => chain,
      maybeSingle: async () => {
        if (table === "organization_integrations") {
          if (
            options?.indiaMartSecret &&
            filters.indiamart_webhook_secret === options.indiaMartSecret
          ) {
            return { data: { organization_id: org.id }, error: null };
          }
          if (filters.whatsapp_phone_number_id === "pn_123") {
            return {
              data: {
                organization_id: org.id,
                whatsapp_app_secret: options?.appSecret ?? "meta_secret_1",
                whatsapp_access_token: "token_1",
              },
              error: null,
            };
          }
          return { data: null, error: null };
        }
        if (table === "organizations") {
          return { data: org, error: null };
        }
        return { data: null, error: null };
      },
      insert: (payload: Record<string, unknown>) => {
        if (table === "processed_webhook_events") {
          const key = `${payload.provider}:${payload.event_id}`;
          if (seenWebhookEvents.has(key)) {
            return Promise.resolve({
              data: null,
              error: { code: "23505", message: "duplicate" },
            });
          }
          seenWebhookEvents.add(key);
          mutations.push({ table, op: "insert", payload });
          return Promise.resolve({ data: { id: "evt_1" }, error: null });
        }
        mutations.push({ table, op: "insert", payload });
        return chain;
      },
      update: (payload: Record<string, unknown>) => {
        mutations.push({ table, op: "update", payload });
        return {
          eq: () => ({
            eq: () => Promise.resolve({ data: null, error: null }),
            then: (resolve: (v: unknown) => void) =>
              resolve({ data: null, error: null }),
          }),
        };
      },
      upsert: (payload: Record<string, unknown>) => {
        mutations.push({ table, op: "upsert", payload });
        return Promise.resolve({ data: payload, error: null });
      },
    };
    return chain;
  }

  return {
    mutations,
    org,
    client: {
      from: (table: string) => buildChain(table),
      rpc: async () => ({ data: [{ allowed: true, remaining: 99 }], error: null }),
    },
  };
}

test("POST /api/webhooks/whatsapp validates HMAC, deduplicates retries, updates last_inbound_at, and schedules after()", async () => {
  const secret = "meta_test_secret";
  const mockDb = createMockAdmin({ appSecret: secret });
  const scheduled: Array<() => Promise<void>> = [];

  setTestOverrides({
    adminClient: mockDb.client,
    afterHook: (fn) => scheduled.push(fn),
  });

  const payloadObj = {
    entry: [
      {
        changes: [
          {
            value: {
              metadata: { phone_number_id: "pn_123" },
              contacts: [{ wa_id: "919826055101", profile: { name: "Ramesh" } }],
              messages: [
                {
                  id: "wamid.v24.1",
                  from: "919826055101",
                  type: "text",
                  text: { body: "600 kg 12mm sariya 452010 pe" },
                },
              ],
            },
          },
        ],
      },
    ],
  };
  const rawBody = JSON.stringify(payloadObj);
  const validSig =
    "sha256=" +
    crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");

  // 1. Invalid HMAC -> 401
  const badRes = await whatsappPost(
    new Request("http://localhost:3000/api/webhooks/whatsapp", {
      method: "POST",
      headers: { "x-hub-signature-256": "sha256=bad" },
      body: rawBody,
    })
  );
  assert.equal(badRes.status, 401);

  // 2. Valid HMAC -> 200, schedules after(), updates last_inbound_at
  const okRes = await whatsappPost(
    new Request("http://localhost:3000/api/webhooks/whatsapp", {
      method: "POST",
      headers: { "x-hub-signature-256": validSig },
      body: rawBody,
    })
  );
  assert.equal(okRes.status, 200);
  const okJson = (await okRes.json()) as { ok: boolean; queued: number };
  assert.equal(okJson.queued, 1);
  assert.equal(scheduled.length, 1);
  assert.ok(
    mockDb.mutations.some(
      (m) => m.table === "customers" && m.op === "update" && "last_inbound_at" in m.payload
    )
  );

  // 3. Duplicate event ID -> idempotent 200 with queued: 0
  const dupRes = await whatsappPost(
    new Request("http://localhost:3000/api/webhooks/whatsapp", {
      method: "POST",
      headers: { "x-hub-signature-256": validSig },
      body: rawBody,
    })
  );
  assert.equal(dupRes.status, 200);
  const dupJson = (await dupRes.json()) as { ok: boolean; queued: number };
  assert.equal(dupJson.queued, 0);
  assert.equal(scheduled.length, 1);

  setTestOverrides(null);
});

test("POST /api/webhooks/razorpay resets monthly_reply_count on subscription.charged and transitions to GRACE_FAILOVER on subscription.halted", async () => {
  const secret = "rzp_v24_secret";
  process.env.RAZORPAY_WEBHOOK_SECRET = secret;
  const mockDb = createMockAdmin();
  setTestOverrides({ adminClient: mockDb.client });

  const chargedBody = JSON.stringify({
    event: "subscription.charged",
    payload: {
      subscription: {
        entity: {
          id: "sub_v24_1",
          notes: { organization_id: mockDb.org.id, plan_id: "scale" },
        },
      },
    },
  });
  const chargedSig = crypto
    .createHmac("sha256", secret)
    .update(chargedBody, "utf8")
    .digest("hex");

  const chargedRes = await razorpayPost(
    new Request("http://localhost:3000/api/webhooks/razorpay", {
      method: "POST",
      headers: { "x-razorpay-signature": chargedSig },
      body: chargedBody,
    })
  );
  assert.equal(chargedRes.status, 200);
  assert.ok(
    mockDb.mutations.some(
      (m) =>
        m.table === "organizations" &&
        m.op === "update" &&
        m.payload.subscription_status === "ACTIVE_PAID" &&
        m.payload.monthly_reply_count === 0
    )
  );

  const haltedBody = JSON.stringify({
    event: "subscription.halted",
    payload: {
      subscription: {
        entity: {
          id: "sub_v24_1",
          notes: { organization_id: mockDb.org.id, plan_id: "scale" },
        },
      },
    },
  });
  const haltedSig = crypto
    .createHmac("sha256", secret)
    .update(haltedBody, "utf8")
    .digest("hex");

  const haltedRes = await razorpayPost(
    new Request("http://localhost:3000/api/webhooks/razorpay", {
      method: "POST",
      headers: { "x-razorpay-signature": haltedSig },
      body: haltedBody,
    })
  );
  assert.equal(haltedRes.status, 200);
  assert.ok(
    mockDb.mutations.some(
      (m) =>
        m.table === "organizations" &&
        m.op === "update" &&
        m.payload.subscription_status === "GRACE_FAILOVER"
    )
  );

  setTestOverrides(null);
});

test("POST /api/webhooks/indiamart enforces per-org secret, deduplicates UNIQUE_QUERY_ID, and sets source_channel='indiamart'", async () => {
  const imSecret = "im_org_secret_99";
  const mockDb = createMockAdmin({ indiaMartSecret: imSecret });
  const scheduled: Array<() => Promise<void>> = [];

  setTestOverrides({
    adminClient: mockDb.client,
    afterHook: (fn) => scheduled.push(fn),
  });

  const leadPayload = JSON.stringify({
    UNIQUE_QUERY_ID: "IM-QUERY-9001",
    SENDER_MOBILE: "9826055404",
    SENDER_NAME: "Rakesh Patel",
    SENDER_COMPANY: "Patel Steel",
    SENDER_CITY: "Dewas",
    SENDER_PINCODE: "455001",
    QUERY_PRODUCT_NAME: "TMT Steel Bar 12mm",
    QUERY_MESSAGE: "Need 500 kg urgent",
  });

  // 1. Missing/wrong secret -> 401
  const badRes = await indiamartPost(
    new Request("http://localhost:3000/api/webhooks/indiamart", {
      method: "POST",
      headers: { "x-indiamart-secret": "wrong" },
      body: leadPayload,
    })
  );
  assert.equal(badRes.status, 401);

  // 2. Valid secret -> 200, upserts source_channel='indiamart', queues after()
  const okRes = await indiamartPost(
    new Request("http://localhost:3000/api/webhooks/indiamart", {
      method: "POST",
      headers: { "x-indiamart-secret": imSecret },
      body: leadPayload,
    })
  );
  assert.equal(okRes.status, 200);
  assert.equal(scheduled.length, 1);
  assert.ok(
    mockDb.mutations.some(
      (m) =>
        m.table === "customers" &&
        m.op === "upsert" &&
        m.payload.source_channel === "indiamart"
    )
  );

  // 3. Duplicate UNIQUE_QUERY_ID -> 200 { deduplicated: true }
  const dupRes = await indiamartPost(
    new Request("http://localhost:3000/api/webhooks/indiamart", {
      method: "POST",
      headers: { "x-indiamart-secret": imSecret },
      body: leadPayload,
    })
  );
  assert.equal(dupRes.status, 200);
  const dupJson = (await dupRes.json()) as { deduplicated?: boolean };
  assert.equal(dupJson.deduplicated, true);

  setTestOverrides(null);
});

test("RBAC returns 403 for employee role across admin-only mutation routes", async () => {
  const mockDb = createMockAdmin();
  setTestOverrides({
    adminClient: mockDb.client,
    orgContext: {
      user: { id: "emp-user-1", email: "emp@sethji.ai", fullName: "Mahesh" },
      organization: mockDb.org,
      role: "employee",
      lifecycle: null,
    },
  });

  const approveRes = await catalogApprovePost(
    new Request("http://localhost:3000/api/catalog/approve", {
      method: "POST",
      body: JSON.stringify({ approveAllDrafts: true }),
    })
  );
  assert.equal(approveRes.status, 403);

  const ingestRes = await catalogIngestPost(
    new Request("http://localhost:3000/api/catalog/ingest", {
      method: "POST",
      body: new FormData(),
    })
  );
  assert.equal(ingestRes.status, 403);

  const escRes = await escalationsPost(
    new Request("http://localhost:3000/api/studio/escalations", {
      method: "POST",
      body: JSON.stringify({
        escalationId: "00000000-0000-0000-0000-000000000001",
        decision: "approved",
      }),
    })
  );
  assert.equal(escRes.status, 403);

  const settingsRes = await settingsPatch(
    new Request("http://localhost:3000/api/settings", {
      method: "PATCH",
      body: JSON.stringify({}),
    })
  );
  assert.equal(settingsRes.status, 403);

  const staffRes = await staffPost(
    new Request("http://localhost:3000/api/staff", {
      method: "POST",
      body: JSON.stringify({}),
    })
  );
  assert.equal(staffRes.status, 403);

  setTestOverrides(null);
});

test("buildMetaMessagePayload constructs aligned UTILITY template payloads for all 5 templates", () => {
  const now = Date.parse("2026-12-18T12:00:00Z");
  const expiredInbound = new Date(now - 30 * 60 * 60 * 1000).toISOString();

  const samples: Record<MetaUtilityTemplateName, string[]> = {
    sethji_utility_notification: ["Shree Balaji Steel", "Order confirmed\nDispatch ready"],
    sethji_staff_escalation_alert: ["Shree Balaji Steel", "Sharma Traders", "14% discount"],
    sethji_grace_failover_alert: ["Shree Balaji Steel", "+919826055101", "Need 500 kg sariya"],
    sethji_quote_followup: ["SJ-20261218-AB12", "Shree Balaji Steel", "19 Dec 2026"],
    sethji_escalation_resolution: ["Shree Balaji Steel", "discount above cap", "Approved Rs. 51.50/kg"],
  };

  for (const [name, params] of Object.entries(samples) as Array<
    [MetaUtilityTemplateName, string[]]
  >) {
    const built = buildMetaMessagePayload({
      toPhone: "9826055101",
      body: "fallback text",
      lastInboundAt: expiredInbound,
      nowMs: now,
      templateFallback: { name, bodyParams: params },
    });

    assert.equal(built.outsideWindow, true);
    const tpl = built.payload.template as {
      name: string;
      language: { code: string };
      components: Array<{ parameters: Array<{ type: string; text: string }> }>;
    };
    assert.equal(tpl.name, name);
    assert.equal(tpl.language.code, "en");
    assert.equal(
      tpl.components[0].parameters.length,
      META_TEMPLATE_PARAM_COUNTS[name]
    );
    for (const p of tpl.components[0].parameters) {
      assert.ok(p.text.length > 0);
      assert.ok(!/[\r\n\t]/.test(p.text));
    }
  }
});
