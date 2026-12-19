import Link from "next/link";
import {
  ArrowRight,
  Bot,
  Calculator,
  CheckCircle2,
  FileSpreadsheet,
  Languages,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  Users,
} from "lucide-react";

export default function HomePage() {
  return (
    <div className="min-h-screen bg-[#FAF9F6] text-slate-900 flex flex-col">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-700 text-white font-bold text-lg shadow-sm">
              से
            </div>
            <div>
              <span className="text-xl font-bold tracking-tight text-slate-900">
                seth<span className="text-amber-600">.ji</span>
              </span>
              <span className="ml-2 hidden rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 border border-emerald-200 sm:inline-block">
                sethji.ai
              </span>
            </div>
          </Link>

          <nav className="flex items-center gap-3 sm:gap-5">
            <Link
              href="/pricing"
              className="text-sm font-medium text-slate-600 hover:text-slate-900"
            >
              Pricing
            </Link>
            <Link
              href="/login"
              className="text-sm font-semibold text-slate-700 hover:text-slate-900"
            >
              Sign in
            </Link>
            <Link
              href="/signup"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-800 transition"
            >
              Start 7-Day Free Trial
              <ArrowRight className="h-4 w-4" />
            </Link>
          </nav>
        </div>
      </header>

      {/* Hero Section */}
      <main className="flex-1">
        <section className="mx-auto max-w-6xl px-4 pt-14 pb-16 sm:px-6 lg:pt-20">
          <div className="grid gap-12 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-7 space-y-6">
              <div className="inline-flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-3.5 py-1 text-xs font-semibold text-amber-800">
                <Sparkles className="h-3.5 w-3.5 text-amber-600" />
                Built for 20–50 Employee Indian B2B Distributors &amp; Traders
              </div>

              <h1 className="text-4xl font-extrabold tracking-tight text-slate-900 sm:text-5xl leading-[1.12]">
                Your 24×7 WhatsApp{" "}
                <span className="text-emerald-700">Munim &amp; Sales Desk</span>
                —with Zero AI Math Errors.
              </h1>

              <p className="text-lg text-slate-600 leading-relaxed max-w-2xl">
                <strong>Bagha</strong> greets your buyers in Hindi, Hinglish,
                Gujarati, or Marathi, quotes exact slab prices and freight, and
                negotiates in disciplined steps. <strong>Nattu Kaka</strong>{" "}
                reads handwritten rate <em>parchas</em> and routes escalations to
                you and your staff pods.
              </p>

              <div className="flex flex-wrap items-center gap-3.5 pt-2">
                <Link
                  href="/signup"
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-6 py-3.5 text-sm font-semibold text-white shadow-md hover:bg-emerald-800 transition"
                >
                  Launch Your WhatsApp Desk
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/login"
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 transition"
                >
                  Open Live Demo (Indore Steel)
                </Link>
              </div>

              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2 text-xs font-medium text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  7-Day Full Trial (No Card Needed)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  0-Second Grace Failover Safety Net
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  Deterministic Rupee &amp; GST Engine
                </span>
              </div>
            </div>

            {/* Dual Chathead Preview Card */}
            <div className="lg:col-span-5">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xl space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Dual Chathead Architecture
                    </span>
                  </div>
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-mono text-slate-600">
                    Shree Balaji Steel
                  </span>
                </div>

                {/* Bagha Box */}
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-800">
                      <Bot className="h-4 w-4" />
                      BAGHA (Client-Facing WhatsApp)
                    </span>
                    <span className="text-[11px] font-medium text-emerald-700">
                      Hinglish · Step 1/3
                    </span>
                  </div>
                  <p className="text-xs text-slate-700 bg-white rounded-lg p-2.5 border border-emerald-100">
                    &ldquo;Namaste Ramesh ji (Sharma Traders)! Pichli 600 kg TMT
                    12mm supply ke baad aaj kya order hai? 800 kg TMT 12mm @
                    ₹52.50/kg + ₹500 freight = <strong>₹42,500 + GST</strong>
                    .&rdquo;
                  </p>
                </div>

                {/* Nattu Kaka Box */}
                <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-900">
                      <Users className="h-4 w-4" />
                      NATTU KAKA (Internal Staff &amp; Owner)
                    </span>
                    <span className="text-[11px] font-medium text-amber-800">
                      Approval Gate
                    </span>
                  </div>
                  <p className="text-xs text-slate-700 bg-white rounded-lg p-2.5 border border-amber-100">
                    &ldquo;Sethji, Patel Infra (New) asks 14% off (above 10%
                    cap). Approve, Counter ₹51.50/kg, or Reject?&rdquo;
                  </p>
                  <div className="flex gap-2">
                    <span className="rounded-md bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white">
                      Approve
                    </span>
                    <span className="rounded-md bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white">
                      Counter ₹51.50
                    </span>
                    <span className="rounded-md bg-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700">
                      Reject
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 6 Core Capabilities */}
        <section className="border-t border-slate-200 bg-white py-14">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2 className="text-2xl font-bold text-slate-900 sm:text-3xl mb-8">
              Engineered for Real Indian Mandi &amp; Factory Workflows
            </h2>
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {[
                {
                  icon: Calculator,
                  title: "Zero LLM Arithmetic",
                  desc: "AI extracts SKU and quantity only. Pure TypeScript pricing calculates consignment slabs, Haversine freight, step discounts, and 18% GST.",
                },
                {
                  icon: TrendingUp,
                  title: "5% / 10% Step Negotiation",
                  desc: "Protects margins: regulars cap at 5%, new buyers get a 10% 'One-Time First-Consignment Welcome Rate' stepped across 3 rounds.",
                },
                {
                  icon: FileSpreadsheet,
                  title: "Handwritten Parcha Vision",
                  desc: "Snap a rough PDF or handwritten rate slip in Nattu Kaka. Items stay drafted until the Owner/Admin replies OK or clicks Approve.",
                },
                {
                  icon: Languages,
                  title: "Exact Script Reciprocation",
                  desc: "Devanagari Hindi, Hinglish, Gujarati, Marathi, or English—Bagha mirrors the buyer's exact language and warmth on every turn.",
                },
                {
                  icon: Users,
                  title: "Multi-Pod Staff Routing",
                  desc: "Built for 20–50 employee teams across Sales, Dispatch, and Accounts pods—respecting Meta's 8-member group API limits.",
                },
                {
                  icon: ShieldAlert,
                  title: "0-Second Grace Failover",
                  desc: "If a trial expires, Bagha pauses cleanly and broadcasts incoming buyer leads simultaneously to Owner + active staff with zero duplicates.",
                },
              ].map((item) => (
                <div
                  key={item.title}
                  className="rounded-xl border border-slate-200 bg-[#FAF9F6] p-5 space-y-2.5"
                >
                  <item.icon className="h-6 w-6 text-emerald-700" />
                  <h3 className="font-bold text-slate-900">{item.title}</h3>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    {item.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white py-6 text-center text-xs text-slate-500">
        © 2026 seth.ji (sethji.ai) — B2B WhatsApp AI Procurement for Bharat.
      </footer>
    </div>
  );
}
