import { Suspense } from "react";
import { redirect } from "next/navigation";
import Link from "next/link";
import { getAuthenticatedOrgContext } from "@/lib/supabase/org";
import { OnboardingWizard } from "@/components/OnboardingWizard";

async function OnboardingContent() {
  const ctx = await getAuthenticatedOrgContext();
  if (!ctx) {
    redirect("/login");
  }

  return (
    <OnboardingWizard
      defaultOwnerName={ctx.user.fullName ?? "Owner"}
      initialOrg={
        ctx.organization
          ? {
              name: ctx.organization.name,
              owner_name: ctx.organization.owner_name,
              owner_phone: ctx.organization.owner_phone,
              business_persona: ctx.organization.business_persona,
              base_pincode: ctx.organization.base_pincode,
              base_city: ctx.organization.base_city,
              negotiation_regular_cap: Number(
                ctx.organization.negotiation_regular_cap
              ),
              negotiation_new_cap: Number(ctx.organization.negotiation_new_cap),
              negotiation_steps: ctx.organization.negotiation_steps,
            }
          : null
      }
    />
  );
}

export default function OnboardingPage() {
  return (
    <div className="min-h-screen bg-[#FAF9F6] px-4 py-8 sm:px-6">
      <div className="mx-auto max-w-4xl mb-6 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-700 text-white font-bold">
            से
          </div>
          <span className="text-xl font-bold text-slate-900">
            seth<span className="text-amber-600">.ji</span>
          </span>
        </Link>
        <Link
          href="/dashboard"
          className="text-xs font-semibold text-slate-600 hover:text-slate-900"
        >
          Skip to Dashboard →
        </Link>
      </div>

      <Suspense
        fallback={
          <div className="mx-auto max-w-4xl rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-500">
            Loading onboarding configuration...
          </div>
        }
      >
        <OnboardingContent />
      </Suspense>
    </div>
  );
}
