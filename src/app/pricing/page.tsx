import { Suspense } from "react";
import Link from "next/link";
import { getAuthenticatedOrgContext } from "@/lib/supabase/org";
import { PricingClient } from "@/components/PricingClient";

async function PricingLoader() {
  const ctx = await getAuthenticatedOrgContext();
  return (
    <PricingClient
      isAuthenticated={Boolean(ctx)}
      orgName={ctx?.organization?.name ?? null}
      currentPlanTier={ctx?.organization?.plan_tier ?? null}
      lifecycle={ctx?.lifecycle ?? null}
    />
  );
}

export default function PricingPage() {
  return (
    <div className="min-h-screen bg-[#FAF9F6] px-4 py-8 sm:px-6">
      <div className="mx-auto max-w-5xl mb-8 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-700 text-white font-bold">
            से
          </div>
          <span className="text-xl font-bold text-slate-900">
            seth<span className="text-amber-600">.ji</span>
          </span>
        </Link>
        <div className="flex items-center gap-4 text-xs font-semibold">
          <Link href="/dashboard" className="text-slate-600 hover:text-slate-900">
            Dashboard
          </Link>
          <Link href="/login" className="text-emerald-700 hover:underline">
            Sign in
          </Link>
        </div>
      </div>

      <Suspense
        fallback={
          <div className="mx-auto max-w-5xl rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-500">
            Loading billing &amp; plans...
          </div>
        }
      >
        <PricingLoader />
      </Suspense>
    </div>
  );
}
