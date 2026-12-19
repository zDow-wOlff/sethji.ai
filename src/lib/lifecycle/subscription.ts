import type { Organization, SubscriptionStatus } from "@/types/database";

export interface PlanDefinition {
  id: "growth" | "scale";
  name: string;
  tagline: string;
  monthlyPriceInr: number;
  includedReplies: number;
  overageRateInr: number;
  maxStaffSeats: number;
  features: string[];
}

export const PRICING_PLANS: Record<"growth" | "scale", PlanDefinition> = {
  growth: {
    id: "growth",
    name: "Growth",
    tagline: "For growing Tier-2/3 wholesalers & dealers",
    monthlyPriceInr: 2999,
    includedReplies: 1500,
    overageRateInr: 0.6,
    maxStaffSeats: 20,
    features: [
      "1,500 AI procurement replies / month (₹0.60/reply overage)",
      "Bagha (Outer Sales) + Nattu Kaka (Internal Staff) dual agents",
      "Rough PDF & handwritten parcha Vision ingestion",
      "Up to 20 staff seats across department pods",
      "5% / 10% deterministic step-negotiation engine",
    ],
  },
  scale: {
    id: "scale",
    name: "Scale",
    tagline: "For 20–50 employee multi-pod distributors",
    monthlyPriceInr: 6999,
    includedReplies: 5000,
    overageRateInr: 0.6,
    maxStaffSeats: 50,
    features: [
      "5,000 AI procurement replies / month (₹0.60/reply overage)",
      "Unlimited SKUs with pgvector + trigram hybrid search",
      "Up to 50 staff seats with multi-pod escalation routing",
      "Trackable IndiaMART / TradeIndia / QR link attribution",
      "Priority WhatsApp Cloud API webhook throughput",
    ],
  },
};

export interface LifecycleEvaluation {
  effectiveStatus: SubscriptionStatus;
  trialDaysLeft: number;
  graceDaysLeft: number;
  isAutomationActive: boolean;
  isFailoverActive: boolean;
  isCompletelySuspended: boolean;
  isDashboardBlocked: boolean;
  monthlyReplyCount: number;
  monthlyReplyLimit: number;
  overageReplies: number;
  estimatedOverageInr: number;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Computes effective subscription lifecycle status dynamically on every request.
 * Never relies solely on cron lag.
 */
export function computeEffectiveStatus(
  org: Pick<
    Organization,
    | "subscription_status"
    | "trial_ends_at"
    | "grace_ends_at"
    | "monthly_reply_count"
    | "monthly_reply_limit"
  >,
  now: Date = new Date()
): SubscriptionStatus {
  if (org.subscription_status === "ACTIVE_PAID") {
    return "ACTIVE_PAID";
  }

  const nowMs = now.getTime();
  const trialEndsMs = new Date(org.trial_ends_at).getTime();
  const graceEndsMs = new Date(org.grace_ends_at).getTime();

  if (Number.isFinite(trialEndsMs) && nowMs <= trialEndsMs) {
    return "TRIAL_ACTIVE";
  }

  if (Number.isFinite(graceEndsMs) && nowMs <= graceEndsMs) {
    return "GRACE_FAILOVER";
  }

  return "SUSPENDED";
}

export function evaluateLifecycle(
  org: Pick<
    Organization,
    | "subscription_status"
    | "trial_ends_at"
    | "grace_ends_at"
    | "monthly_reply_count"
    | "monthly_reply_limit"
  >,
  now: Date = new Date()
): LifecycleEvaluation {
  const effectiveStatus = computeEffectiveStatus(org, now);
  const nowMs = now.getTime();
  const trialEndsMs = new Date(org.trial_ends_at).getTime();
  const graceEndsMs = new Date(org.grace_ends_at).getTime();

  const trialDaysLeft =
    effectiveStatus === "TRIAL_ACTIVE"
      ? Math.max(0, Math.ceil((trialEndsMs - nowMs) / MS_PER_DAY))
      : 0;

  const graceDaysLeft =
    effectiveStatus === "GRACE_FAILOVER"
      ? Math.max(0, Math.ceil((graceEndsMs - nowMs) / MS_PER_DAY))
      : 0;

  const monthlyReplyCount = org.monthly_reply_count ?? 0;
  const monthlyReplyLimit = org.monthly_reply_limit ?? 1500;
  const overageReplies = Math.max(0, monthlyReplyCount - monthlyReplyLimit);
  const estimatedOverageInr = Math.round(overageReplies * 0.6 * 100) / 100;

  return {
    effectiveStatus,
    trialDaysLeft,
    graceDaysLeft,
    isAutomationActive:
      effectiveStatus === "ACTIVE_PAID" || effectiveStatus === "TRIAL_ACTIVE",
    isFailoverActive: effectiveStatus === "GRACE_FAILOVER",
    isCompletelySuspended: effectiveStatus === "SUSPENDED",
    isDashboardBlocked:
      effectiveStatus === "GRACE_FAILOVER" || effectiveStatus === "SUSPENDED",
    monthlyReplyCount,
    monthlyReplyLimit,
    overageReplies,
    estimatedOverageInr,
  };
}
