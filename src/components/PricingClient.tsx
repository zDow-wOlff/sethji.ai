"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertOctagon,
  CheckCircle2,
  CreditCard,
  Loader2,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import {
  PRICING_PLANS,
  type LifecycleEvaluation,
} from "@/lib/lifecycle/subscription";

interface PricingClientProps {
  isAuthenticated: boolean;
  orgName: string | null;
  currentPlanTier: string | null;
  lifecycle: LifecycleEvaluation | null;
}

export function PricingClient({
  isAuthenticated,
  orgName,
  currentPlanTier,
  lifecycle,
}: PricingClientProps) {
  const router = useRouter();
  const [loadingPlan, setLoadingPlan] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleCheckout(planId: "growth" | "scale") {
    if (!isAuthenticated) {
      router.push("/signup");
      return;
    }
    setLoadingPlan(planId);
    setMessage(null);
    setError(null);

    try {
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId, confirmTestActivation: true }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        mode?: string;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "Checkout failed");
        return;
      }

      document.cookie = "sethji_dev_studio_bypass=0; path=/";
      setMessage(
        `Activated ${PRICING_PLANS[planId].name} plan (ACTIVE_PAID). Redirecting to Dashboard...`
      );
      setTimeout(() => {
        router.push("/dashboard");
        router.refresh();
      }, 900);
    } finally {
      setLoadingPlan(null);
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      {/* Urgency Banners for Grace Failover / Suspension */}
      {lifecycle?.effectiveStatus === "GRACE_FAILOVER" && (
        <div className="rounded-2xl border-2 border-amber-500 bg-amber-50 p-5 text-amber-950 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <ShieldAlert className="h-6 w-6 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-extrabold">
                {lifecycle.graceDaysLeft} Days Left Before Complete Message Cutoff
              </h2>
              <p className="text-xs text-amber-900 mt-0.5">
                Your 7-day trial ended. Bagha AI is paused and incoming customer
                leads are forwarding directly to {orgName} staff via 0-second
                All-Hands Failover. Upgrade now to restore AI automation.
              </p>
            </div>
          </div>
        </div>
      )}

      {lifecycle?.effectiveStatus === "SUSPENDED" && (
        <div className="rounded-2xl border-2 border-red-600 bg-red-50 p-5 text-red-950 flex items-start gap-3">
          <AlertOctagon className="h-6 w-6 text-red-700 shrink-0 mt-0.5" />
          <div>
            <h2 className="text-base font-extrabold">
              Service Suspended — Complete Message Cutoff Active
            </h2>
            <p className="text-xs text-red-900 mt-0.5">
              Both Bagha/Nattu Kaka AI and failover message forwarding are
              offline. Activate Growth or Scale below to resume service
              immediately.
            </p>
          </div>
        </div>
      )}

      <div className="text-center space-y-2">
        <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-semibold text-emerald-800">
          <Sparkles className="h-3.5 w-3.5" />
          Transparent Indian B2B SaaS Pricing (INR + 18% GST)
        </div>
        <h1 className="text-3xl font-extrabold text-slate-900">
          Scale Your WhatsApp Procurement Desk
        </h1>
        <p className="text-sm text-slate-600">
          Every plan includes Bagha + Nattu Kaka dual chatheads, deterministic
          quote math, and ₹0.60/reply overage metering.
        </p>
      </div>

      {lifecycle && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
          <div>
            <span className="text-slate-500">Organization:</span>{" "}
            <strong className="text-slate-900">{orgName}</strong> ·{" "}
            <span className="text-slate-500">Status:</span>{" "}
            <strong className="text-emerald-700">
              {lifecycle.effectiveStatus}
            </strong>
          </div>
          <div>
            Monthly Replies:{" "}
            <strong>
              {lifecycle.monthlyReplyCount} / {lifecycle.monthlyReplyLimit}
            </strong>{" "}
            (Overage: ₹{lifecycle.estimatedOverageInr})
          </div>
        </div>
      )}

      {message && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
          {message}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          {error}
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        {(["growth", "scale"] as const).map((key) => {
          const plan = PRICING_PLANS[key];
          const isCurrent =
            lifecycle?.effectiveStatus === "ACTIVE_PAID" &&
            currentPlanTier === plan.id;

          return (
            <div
              key={plan.id}
              className={`rounded-2xl border p-6 bg-white flex flex-col justify-between space-y-6 ${
                plan.id === "scale"
                  ? "border-emerald-700 ring-2 ring-emerald-700/15 shadow-lg"
                  : "border-slate-200 shadow-sm"
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-xl font-bold text-slate-900">
                      {plan.name}
                    </h2>
                    <p className="text-xs text-slate-500">{plan.tagline}</p>
                  </div>
                  {plan.id === "scale" && (
                    <span className="rounded-full bg-emerald-700 px-2.5 py-0.5 text-[10px] font-bold uppercase text-white">
                      20–50 Team Recommended
                    </span>
                  )}
                </div>

                <div className="flex items-baseline gap-1">
                  <span className="text-4xl font-extrabold text-slate-900">
                    ₹{plan.monthlyPriceInr.toLocaleString("en-IN")}
                  </span>
                  <span className="text-xs text-slate-500">/ month + GST</span>
                </div>

                <ul className="space-y-2.5 text-xs text-slate-700">
                  {plan.features.map((f) => (
                    <li key={f} className="flex items-start gap-2">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <button
                type="button"
                disabled={isCurrent || loadingPlan !== null}
                onClick={() => handleCheckout(plan.id)}
                className={`w-full inline-flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold transition ${
                  isCurrent
                    ? "bg-emerald-100 text-emerald-800 cursor-default"
                    : plan.id === "scale"
                    ? "bg-emerald-700 text-white hover:bg-emerald-800"
                    : "bg-slate-900 text-white hover:bg-slate-800"
                }`}
              >
                {loadingPlan === plan.id ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CreditCard className="h-4 w-4" />
                )}
                {isCurrent
                  ? "Current Active Plan"
                  : isAuthenticated
                  ? `Upgrade to ${plan.name} (Razorpay Test)`
                  : `Start Free Trial (${plan.name})`}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
