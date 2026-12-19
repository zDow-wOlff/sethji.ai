import { Suspense, type ReactNode } from "react";
import { cookies } from "next/headers";
import { requireOrgContext } from "@/lib/supabase/org";
import { DashboardShell } from "@/components/DashboardShell";

async function DashboardAuthBoundary({ children }: { children: ReactNode }) {
  const cookieStore = await cookies();
  const devBypass =
    process.env.NODE_ENV === "development" &&
    cookieStore.get("sethji_dev_studio_bypass")?.value === "1";

  const ctx = await requireOrgContext({
    allowBlockedBilling: devBypass,
  });

  return (
    <DashboardShell
      orgName={ctx.organization.name}
      userEmail={ctx.user.email}
      role={ctx.role}
      lifecycle={ctx.lifecycle}
      isDevMode={process.env.NODE_ENV === "development"}
    >
      {children}
    </DashboardShell>
  );
}

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F6F5F1] flex items-center justify-center text-sm text-slate-500">
          Loading seth.ji Command Center...
        </div>
      }
    >
      <DashboardAuthBoundary>{children}</DashboardAuthBoundary>
    </Suspense>
  );
}
