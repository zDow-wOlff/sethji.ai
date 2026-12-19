"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import {
  Clock,
  CreditCard,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  MessageSquareText,
  PhoneCall,
  Settings,
  ShieldAlert,
  Sliders,
  Users,
} from "lucide-react";
import type { LifecycleEvaluation } from "@/lib/lifecycle/subscription";
import type { StaffRole } from "@/types/database";

interface DashboardShellProps {
  orgName: string;
  userEmail: string | null;
  role: StaffRole;
  lifecycle: LifecycleEvaluation;
  isDevMode: boolean;
  children: ReactNode;
}

const NAV_ITEMS = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/dashboard/studio", label: "Live Studio", icon: MessageSquareText },
  { href: "/dashboard/catalog", label: "Rate Card & AI", icon: FileSpreadsheet },
  { href: "/dashboard/staff", label: "Staff & Pods", icon: Users },
  { href: "/dashboard/settings", label: "Pricing & Radius", icon: Sliders },
  {
    href: "/dashboard/settings/whatsapp",
    label: "WhatsApp Setup",
    icon: PhoneCall,
  },
  { href: "/pricing", label: "Billing & Plans", icon: CreditCard },
];

export function DashboardShell({
  orgName,
  userEmail,
  role,
  lifecycle,
  isDevMode,
  children,
}: DashboardShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [simulating, setSimulating] = useState(false);

  async function jumpDay(mode: "day_3" | "day_10" | "day_23" | "paid") {
    setSimulating(true);
    try {
      document.cookie =
        mode === "day_10" || mode === "day_23"
          ? "sethji_dev_studio_bypass=1; path=/"
          : "sethji_dev_studio_bypass=0; path=/";
      await fetch("/api/dev/time-travel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode }),
      });
      router.refresh();
    } finally {
      setSimulating(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F6F5F1] text-slate-900 flex flex-col">
      {/* Dev Time-Travel Toolbar */}
      {isDevMode && (
        <div className="bg-slate-900 text-slate-100 px-4 py-1.5 text-xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300 border border-amber-500/30">
              DEV SIMULATOR
            </span>
            <span className="text-slate-300">
              Lifecycle:{" "}
              <strong className="text-white">{lifecycle.effectiveStatus}</strong>
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {(
              [
                { id: "day_3", label: "Day 3 (Trial)" },
                { id: "day_10", label: "Day 10 (Grace Failover)" },
                { id: "day_23", label: "Day 23 (Suspended)" },
                { id: "paid", label: "Active Paid" },
              ] as const
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                disabled={simulating}
                onClick={() => jumpDay(btn.id)}
                className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] font-medium hover:bg-slate-700 disabled:opacity-50"
              >
                {btn.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Link href="/dashboard" className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-700 text-white font-bold text-sm">
                से
              </div>
              <span className="text-lg font-bold tracking-tight">
                seth<span className="text-amber-600">.ji</span>
              </span>
            </Link>
            <span className="hidden text-slate-300 sm:inline">/</span>
            <span className="hidden text-sm font-semibold text-slate-800 sm:inline">
              {orgName}
            </span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold uppercase text-slate-600">
              {role}
            </span>
          </div>

          <div className="flex items-center gap-3">
            {lifecycle.effectiveStatus === "TRIAL_ACTIVE" && (
              <Link
                href="/pricing"
                className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800"
              >
                <Clock className="h-3.5 w-3.5" />
                Trial: {lifecycle.trialDaysLeft}d left
              </Link>
            )}
            {lifecycle.effectiveStatus === "ACTIVE_PAID" && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">
                ACTIVE_PAID
              </span>
            )}
            {(lifecycle.effectiveStatus === "GRACE_FAILOVER" ||
              lifecycle.effectiveStatus === "SUSPENDED") && (
              <Link
                href="/pricing"
                className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-3 py-1 text-xs font-semibold text-red-700"
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                {lifecycle.effectiveStatus} (Dev Bypass)
              </Link>
            )}

            <span className="hidden text-xs text-slate-500 md:inline">
              {userEmail}
            </span>
            <form action="/api/auth/signout" method="post">
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </button>
            </form>
          </div>
        </div>

        {/* Sub-nav */}
        <div className="border-t border-slate-100 bg-slate-50/70">
          <nav className="mx-auto flex max-w-7xl items-center gap-1 overflow-x-auto px-4 py-1.5 sm:px-6">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active =
                item.href === "/dashboard"
                  ? pathname === "/dashboard"
                  : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    active
                      ? "bg-emerald-700 text-white shadow-xs"
                      : "text-slate-600 hover:bg-white hover:text-slate-900"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </Link>
              );
            })}
            <Link
              href="/onboarding"
              className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:text-slate-800"
            >
              <Settings className="h-3.5 w-3.5" />
              Wizard
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
        {children}
      </main>
    </div>
  );
}
