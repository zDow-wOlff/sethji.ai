import crypto from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";

const memoryEventCache = new Set<string>();
const rateWindowMap = new Map<string, { count: number; resetAt: number }>();

/**
 * Constant-time HMAC-SHA256 verification against raw webhook payload bytes.
 */
export function verifyHmacSha256(params: {
  rawBody: string;
  signatureHeader: string | null;
  secret: string;
  prefix?: string;
}): boolean {
  if (!params.signatureHeader || !params.secret) return false;
  const expectedDigest = crypto
    .createHmac("sha256", params.secret)
    .update(params.rawBody, "utf8")
    .digest("hex");

  const expected = params.prefix
    ? `${params.prefix}${expectedDigest}`
    : expectedDigest;

  const a = Buffer.from(params.signatureHeader.trim(), "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Idempotently claims a webhook event ID. Returns false if already processed.
 */
export async function claimWebhookEvent(params: {
  provider: "whatsapp" | "razorpay" | "indiamart";
  eventId: string;
  organizationId?: string | null;
}): Promise<boolean> {
  const memKey = `${params.provider}:${params.eventId}`;
  if (memoryEventCache.has(memKey)) {
    return false;
  }

  try {
    const admin = createAdminClient();
    const { error } = await admin.from("processed_webhook_events").insert({
      provider: params.provider,
      event_id: params.eventId,
      organization_id: params.organizationId ?? null,
    });

    if (!error) {
      memoryEventCache.add(memKey);
      return true;
    }

    if (error.code === "23505") {
      memoryEventCache.add(memKey);
      return false;
    }

    memoryEventCache.add(memKey);
    return true;
  } catch {
    memoryEventCache.add(memKey);
    return true;
  }
}

function checkMemoryRateLimit(
  bucketKey: string,
  maxLimit: number,
  windowSeconds: number
): { allowed: boolean; remaining: number; resetAt: string } {
  const now = Date.now();
  const windowMs = Math.max(1, windowSeconds) * 1000;
  const entry = rateWindowMap.get(bucketKey);

  if (!entry || now > entry.resetAt) {
    const resetAt = now + windowMs;
    rateWindowMap.set(bucketKey, { count: 1, resetAt });
    return {
      allowed: true,
      remaining: Math.max(0, maxLimit - 1),
      resetAt: new Date(resetAt).toISOString(),
    };
  }

  if (entry.count >= maxLimit) {
    return {
      allowed: false,
      remaining: 0,
      resetAt: new Date(entry.resetAt).toISOString(),
    };
  }

  entry.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, maxLimit - entry.count),
    resetAt: new Date(entry.resetAt).toISOString(),
  };
}

/**
 * Atomic Postgres RPC token bucket (`check_rate_limit`).
 * Falls back to in-memory map ONLY when NODE_ENV === 'test' or DB is unreachable.
 */
export async function checkRateLimit(
  bucketKey: string,
  maxLimit: number = 60,
  windowSeconds: number = 60
): Promise<{ allowed: boolean; remaining: number; resetAt: string }> {
  if (process.env.NODE_ENV === "test") {
    return checkMemoryRateLimit(bucketKey, maxLimit, windowSeconds);
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin.rpc("check_rate_limit", {
      p_key: bucketKey,
      p_limit: maxLimit,
      p_window_seconds: windowSeconds,
    });

    if (!error && Array.isArray(data) && data[0]) {
      const row = data[0] as {
        allowed: boolean;
        remaining: number;
        reset_at: string;
      };
      return {
        allowed: Boolean(row.allowed),
        remaining: Number(row.remaining ?? 0),
        resetAt: String(row.reset_at ?? new Date().toISOString()),
      };
    }
  } catch {
    // Fallback below if DB unreachable
  }

  return checkMemoryRateLimit(bucketKey, maxLimit, windowSeconds);
}
