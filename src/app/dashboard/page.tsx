import { Suspense } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  FileDown,
  FileSpreadsheet,
  MessageSquareText,
  Sliders,
  Users,
} from "lucide-react";
import { requireOrgContext } from "@/lib/supabase/org";
import { createAdminClient } from "@/lib/supabase/admin";
import { computeNegotiationLadder } from "@/lib/pricing/quoteEngine";
import type { Escalation, FailoverNotification, Quote } from "@/types/database";

async function DashboardOverviewContent() {
  const ctx = await requireOrgContext({ allowBlockedBilling: true });
  const orgId = ctx.organization.id;
  const admin = createAdminClient();

  const [
    { count: liveSkuCount },
    { count: draftSkuCount },
    { count: staffCount },
    { count: customerCount },
    { data: pendingEscalations },
    { data: recentFailovers },
    { data: recentQuotes },
    { data: allQuotesForRoi },
    { data: customerChannels },
  ] = await Promise.all([
    admin
      .from("catalog_items")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", orgId)
      .eq("status", "live"),
    admin
      .from("catalog_items")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", orgId)
      .eq("status", "draft_pending_approval"),
    admin
      .from("staff_members")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", orgId)
      .eq("active", true),
    admin
      .from("customers")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", orgId),
    admin
      .from("escalations")
      .select("*")
      .eq("organization_id", orgId)
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(5),
    admin
      .from("failover_notifications")
      .select("*")
      .eq("organization_id", orgId)
      .order("delivered_at", { ascending: false })
      .limit(3),
    admin
      .from("quotes")
      .select("*")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false })
      .limit(5),
    admin
      .from("quotes")
      .select("total_inr, margin_protected_inr, status")
      .eq("organization_id", orgId)
      .in("status", ["sent", "confirmed"]),
    admin
      .from("customers")
      .select("source_channel")
      .eq("organization_id", orgId),
  ]);

  const quotedGmvInr = (allQuotesForRoi ?? []).reduce(
    (sum, q) => sum + Number(q.total_inr ?? 0),
    0
  );
  const confirmedQuotes = (allQuotesForRoi ?? []).filter(
    (q) => q.status === "confirmed"
  );
  const confirmedOrdersInr = confirmedQuotes.reduce(
    (sum, q) => sum + Number(q.total_inr ?? 0),
    0
  );
  const marginProtectedInr = (allQuotesForRoi ?? []).reduce(
    (sum, q) => sum + Number(q.margin_protected_inr ?? 0),
    0
  );
  const channelCounts = (customerChannels ?? []).reduce<Record<string, number>>(
    (acc, row) => {
      const ch = String(row.source_channel || "direct").toLowerCase();
      acc[ch] = (acc[ch] ?? 0) + 1;
      return acc;
    },
    {}
  );

  const regularLadder = computeNegotiationLadder(
    Number(ctx.organization.negotiation_regular_cap),
    ctx.organization.negotiation_steps
  );
  const newLadder = computeNegotiationLadder(
    Number(ctx.organization.negotiation_new_cap),
    ctx.organization.negotiation_steps
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Namaste, {ctx.organization.owner_name}
          </h1>
          <p className="text-sm text-slate-600">
            {ctx.organization.name} · Base: {ctx.organization.base_city} (
            {ctx.organization.base_pincode}) · Persona:{" "}
            <span className="font-mono">{ctx.organization.business_persona}</span>
          </p>
        </div>

        <Link
          href="/dashboard/studio"
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-800 transition"
        >
          <Bot className="h-4 w-4" />
          Open Live WhatsApp Studio
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>

      {/* KPI Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>LIVE CATALOG SKUS</span>
            <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
          </div>
          <div className="mt-2 text-3xl font-extrabold text-slate-900">
            {liveSkuCount ?? 0}
          </div>
          <p className="mt-1 text-xs text-amber-700 font-medium">
            {draftSkuCount ?? 0} draft awaiting owner OK
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>PENDING ESCALATIONS</span>
            <AlertTriangle className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-2 text-3xl font-extrabold text-slate-900">
            {(pendingEscalations ?? []).length}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Routed from Bagha → Nattu Kaka
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>ACTIVE STAFF &amp; PODS</span>
            <Users className="h-4 w-4 text-emerald-700" />
          </div>
          <div className="mt-2 text-3xl font-extrabold text-slate-900">
            {staffCount ?? 0}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {customerCount ?? 0} tracked buyer profiles
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>MONTHLY AI REPLIES</span>
            <MessageSquareText className="h-4 w-4 text-emerald-700" />
          </div>
          <div className="mt-2 text-3xl font-extrabold text-slate-900">
            {ctx.lifecycle.monthlyReplyCount}
            <span className="text-sm font-medium text-slate-400">
              /{ctx.lifecycle.monthlyReplyLimit}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Overage: {ctx.lifecycle.overageReplies} replies (₹
            {ctx.lifecycle.estimatedOverageInr})
          </p>
        </div>
      </div>

      {/* C-Suite Commercial ROI Telemetry */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-5">
          <div className="text-xs font-semibold text-emerald-800 uppercase">
            Quoted GMV (Live)
          </div>
          <div className="mt-2 text-2xl font-extrabold text-slate-900">
            ₹{Math.round(quotedGmvInr).toLocaleString("en-IN")}
          </div>
          <p className="mt-1 text-xs text-slate-600">
            Across {(allQuotesForRoi ?? []).length} active/confirmed quotes
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-white p-5">
          <div className="text-xs font-semibold text-slate-500 uppercase">
            Confirmed Orders
          </div>
          <div className="mt-2 text-2xl font-extrabold text-emerald-700">
            ₹{Math.round(confirmedOrdersInr).toLocaleString("en-IN")}
          </div>
          <p className="mt-1 text-xs text-slate-600">
            {confirmedQuotes.length} confirmed via Bagha
          </p>
        </div>

        <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-5">
          <div className="text-xs font-semibold text-amber-900 uppercase">
            Margin Protected
          </div>
          <div className="mt-2 text-2xl font-extrabold text-amber-800">
            ₹{Math.round(marginProtectedInr).toLocaleString("en-IN")}
          </div>
          <p className="mt-1 text-xs text-amber-900/80">
            Saved via step-negotiation ladders
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-semibold text-slate-500 uppercase">
            Channel Attribution
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {Object.entries(channelCounts).length === 0 ? (
              <span className="text-xs text-slate-400">No leads yet</span>
            ) : (
              Object.entries(channelCounts).map(([channel, count]) => (
                <span
                  key={channel}
                  className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700"
                >
                  {channel}: {count}
                </span>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Guardrail & Escalation Split */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Sliders className="h-4 w-4 text-emerald-700" />
              Active Step-Negotiation Guardrails
            </h2>
            <Link
              href="/dashboard/settings"
              className="text-xs font-semibold text-emerald-700 hover:underline"
            >
              Edit Rules →
            </Link>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-3.5">
              <div className="text-xs font-bold text-emerald-800">
                Regular Buyer Cap: {ctx.organization.negotiation_regular_cap}%
              </div>
              <div className="mt-1 font-mono text-xs text-slate-700">
                {regularLadder.map((p) => `${p}%`).join(" → ")}
              </div>
            </div>
            <div className="rounded-xl bg-amber-50/70 border border-amber-200 p-3.5">
              <div className="text-xs font-bold text-amber-800">
                New Buyer Welcome Cap: {ctx.organization.negotiation_new_cap}%
              </div>
              <div className="mt-1 font-mono text-xs text-slate-700">
                {newLadder.map((p) => `${p}%`).join(" → ")}
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">
              Pending Nattu Kaka Escalations
            </h2>
            <Link
              href="/dashboard/studio"
              className="text-xs font-semibold text-emerald-700 hover:underline"
            >
              Resolve in Studio →
            </Link>
          </div>
          {(pendingEscalations ?? []).length === 0 ? (
            <div className="flex items-center gap-2 rounded-xl border border-slate-100 bg-slate-50 p-4 text-xs text-slate-600">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              All buyer escalations resolved. Bagha is running smoothly.
            </div>
          ) : (
            <div className="space-y-2">
              {(pendingEscalations as Escalation[]).map((esc) => (
                <div
                  key={esc.id}
                  className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50/60 px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <span className="font-bold text-amber-900 uppercase">
                      {esc.reason.replace(/_/g, " ")}
                    </span>
                    <div className="text-slate-600 mt-0.5">
                      {String(
                        (esc.requested_summary as Record<string, unknown>)
                          ?.summary ?? "Requires owner review"
                      )}
                    </div>
                  </div>
                  <Link
                    href="/dashboard/studio"
                    className="rounded-lg bg-amber-600 px-2.5 py-1 font-semibold text-white hover:bg-amber-700"
                  >
                    Review
                  </Link>
                </div>
              ))}
            </div>
          )}

          {(recentFailovers ?? []).length > 0 && (
            <div className="border-t border-slate-100 pt-3">
              <div className="text-xs font-bold text-slate-600 mb-1.5">
                Recent Grace Failover Broadcasts
              </div>
              {(recentFailovers as FailoverNotification[]).map((f) => (
                <div
                  key={f.id}
                  className="text-[11px] text-slate-500 flex justify-between"
                >
                  <span>
                    {f.customer_phone} → {f.recipients.length} recipients
                  </span>
                  <span>{new Date(f.delivered_at).toLocaleString()}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent Quotes Ledger + GST Proforma PDF */}
      {(recentQuotes ?? []).length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">
              Recent Proforma Quotes &amp; Orders
            </h2>
            <Link
              href="/dashboard/studio"
              className="text-xs font-semibold text-emerald-700 hover:underline"
            >
              Simulate Order →
            </Link>
          </div>
          <div className="divide-y divide-slate-100 text-xs">
            {(recentQuotes as Quote[]).map((q) => (
              <div
                key={q.id}
                className="flex flex-wrap items-center justify-between gap-3 py-2.5"
              >
                <div>
                  <span className="font-mono font-bold text-slate-900">
                    {q.quote_number}
                  </span>{" "}
                  <span
                    className={`ml-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                      q.status === "confirmed"
                        ? "bg-emerald-100 text-emerald-800"
                        : q.status === "expired"
                        ? "bg-red-100 text-red-700"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {q.status}
                  </span>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {q.line_items.length} line item(s) · Total ₹
                    {Number(q.total_inr).toLocaleString("en-IN")} ({q.tax_type})
                    · Margin Protected ₹{Number(q.margin_protected_inr)}
                  </div>
                </div>
                <a
                  href={`/api/quotes/${q.id}/pdf`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <FileDown className="h-3.5 w-3.5 text-emerald-700" />
                  PDF
                </a>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-500">
          Loading KPIs...
        </div>
      }
    >
      <DashboardOverviewContent />
    </Suspense>
  );
}
