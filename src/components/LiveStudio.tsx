"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileDown,
  Loader2,
  Mic,
  Send,
  ShieldAlert,
  Sparkles,
  UserCheck,
  Users,
  XCircle,
} from "lucide-react";
import { createClient } from "@/lib/supabase/clients";
import type { DeterministicQuoteResult } from "@/lib/pricing/quoteEngine";
import type { LifecycleEvaluation } from "@/lib/lifecycle/subscription";
import type {
  Customer,
  Escalation,
  FailoverNotification,
  Message,
  StaffRole,
} from "@/types/database";

interface LiveStudioProps {
  organizationId: string;
  canResolveEscalations: boolean;
  role: StaffRole;
  initialCustomers: Customer[];
  initialEscalations: Escalation[];
  initialBaghaMessages: Message[];
  initialNattuMessages: Message[];
  initialFailovers: FailoverNotification[];
  lifecycle: LifecycleEvaluation;
}

const SAMPLE_PROMPTS = [
  {
    label: "Hinglish Quote (Regular)",
    text: "Namaste bhai, 600 kg 12mm sariya 452010 pe bhejna hai, rate batayein",
  },
  {
    label: "Multi-SKU Basket",
    text: "500 kg 12mm sariya aur 50 bag cement 455001 pe bhejna hai",
  },
  {
    label: "Confirm & Book",
    text: "OK confirm book karo",
  },
  {
    label: "Devanagari Hindi",
    text: "नमस्ते जी, 100 बोरी OPC 53 सीमेंट का रेट 455001 पिनकोड के लिए बताएं",
  },
  {
    label: "Step Negotiate",
    text: "Thoda aur best rate karo bhai, 5% discount de do",
  },
  {
    label: "Escalate (>Cap 14%)",
    text: "14% discount milega toh abhi 600 kg TMT 12mm confirm karta hoon",
  },
  {
    label: "Escalate (Udhaar)",
    text: "30 days udhaar credit pe 200 bag cement bhej dijiye",
  },
];

export function LiveStudio({
  organizationId,
  canResolveEscalations,
  initialCustomers,
  initialEscalations,
  initialBaghaMessages,
  initialNattuMessages,
  initialFailovers,
  lifecycle: initialLifecycle,
}: LiveStudioProps) {
  const [customers, setCustomers] = useState<Customer[]>(initialCustomers);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(
    initialCustomers[0]?.id ?? ""
  );
  const [baghaMessages, setBaghaMessages] =
    useState<Message[]>(initialBaghaMessages);
  const [nattuMessages, setNattuMessages] =
    useState<Message[]>(initialNattuMessages);
  const [escalations, setEscalations] =
    useState<Escalation[]>(initialEscalations);
  const [failovers, setFailovers] =
    useState<FailoverNotification[]>(initialFailovers);
  const [lifecycle, setLifecycle] =
    useState<LifecycleEvaluation>(initialLifecycle);

  const [buyerInput, setBuyerInput] = useState("");
  const [nattuInput, setNattuInput] = useState("");
  const [sendingBuyer, setSendingBuyer] = useState(false);
  const [sendingNattu, setSendingNattu] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [counterPrices, setCounterPrices] = useState<Record<string, string>>(
    {}
  );
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [customPhone, setCustomPhone] = useState("");

  const activeCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) ?? customers[0],
    [customers, selectedCustomerId]
  );

  const refreshState = useCallback(
    async (custId?: string) => {
      const targetId = custId ?? selectedCustomerId;
      const res = await fetch(
        `/api/studio/state${targetId ? `?customerId=${encodeURIComponent(targetId)}` : ""}`
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        customers: Customer[];
        escalations: Escalation[];
        baghaMessages: Message[];
        nattuMessages: Message[];
        failovers: FailoverNotification[];
        lifecycle: LifecycleEvaluation;
      };
      setCustomers(data.customers);
      setEscalations(data.escalations);
      setBaghaMessages(data.baghaMessages);
      setNattuMessages(data.nattuMessages);
      setFailovers(data.failovers);
      if (data.lifecycle) setLifecycle(data.lifecycle);
    },
    [selectedCustomerId]
  );

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(`studio_${organizationId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "messages",
          filter: `organization_id=eq.${organizationId}`,
        },
        () => {
          void refreshState();
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "escalations",
          filter: `organization_id=eq.${organizationId}`,
        },
        () => {
          void refreshState();
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [organizationId, refreshState]);

  const latestInspectorMeta = useMemo(() => {
    for (let i = baghaMessages.length - 1; i >= 0; i--) {
      const msg = baghaMessages[i];
      if (msg.sender_type === "bagha" && msg.metadata) {
        return msg.metadata as {
          detectedLanguage?: string;
          customerTier?: string;
          ragTopSku?: string | null;
          ragConfidence?: number | null;
          negotiationStep?: number;
          quote?: DeterministicQuoteResult | null;
          quoteId?: string | null;
          quoteNumber?: string | null;
          quoteStatus?: string | null;
          modelUsed?: string | null;
          latencyMs?: number;
        };
      }
    }
    return null;
  }, [baghaMessages]);

  async function handleSimulateIndiaMartLead() {
    setSendingBuyer(true);
    try {
      const res = await fetch("/api/studio/bagha", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerPhone: "+919826055303",
          customerName: "Anil Gupta",
          shopName: "Gupta Constructions",
          sourceChannel: "indiamart",
          messageBody:
            "IndiaMART Inquiry: 500 kg 12mm sariya chahiye 455001 pe, welcome rate batayein",
        }),
      });
      const data = (await res.json()) as {
        result?: { customerId: string };
      };
      const nextCustId = data.result?.customerId ?? selectedCustomerId;
      if (data.result?.customerId) {
        setSelectedCustomerId(data.result.customerId);
      }
      await refreshState(nextCustId);
    } finally {
      setSendingBuyer(false);
    }
  }

  async function handleSendBuyer(textOverride?: string) {
    const bodyText = (textOverride ?? buyerInput).trim();
    if (!bodyText) return;
    const targetPhone = customPhone.trim() || activeCustomer?.phone || "+919826055101";

    setSendingBuyer(true);
    if (!textOverride) setBuyerInput("");
    try {
      const res = await fetch("/api/studio/bagha", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerPhone: targetPhone,
          messageBody: bodyText,
        }),
      });
      const data = (await res.json()) as {
        result?: { customerId: string };
      };
      const nextCustId = data.result?.customerId ?? selectedCustomerId;
      if (data.result?.customerId && data.result.customerId !== selectedCustomerId) {
        setSelectedCustomerId(data.result.customerId);
        setCustomPhone("");
      }
      await refreshState(nextCustId);
    } finally {
      setSendingBuyer(false);
    }
  }

  async function handleSendBuyerVoice(file: File) {
    const targetPhone =
      customPhone.trim() || activeCustomer?.phone || "+919826055101";
    setSendingBuyer(true);
    try {
      const fd = new FormData();
      fd.append("customerPhone", targetPhone);
      fd.append("audio", file);
      const res = await fetch("/api/studio/bagha", { method: "POST", body: fd });
      const data = (await res.json()) as {
        result?: { customerId: string };
      };
      const nextCustId = data.result?.customerId ?? selectedCustomerId;
      await refreshState(nextCustId);
    } finally {
      setSendingBuyer(false);
    }
  }

  async function handleSendNattu() {
    const text = nattuInput.trim();
    if (!text) return;
    setSendingNattu(true);
    setNattuInput("");
    try {
      await fetch("/api/studio/nattu-kaka", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messageBody: text }),
      });
      await refreshState();
    } finally {
      setSendingNattu(false);
    }
  }

  async function handleSendNattuVoice(file: File) {
    setSendingNattu(true);
    try {
      const fd = new FormData();
      fd.append("audio", file);
      await fetch("/api/studio/nattu-kaka", { method: "POST", body: fd });
      await refreshState();
    } finally {
      setSendingNattu(false);
    }
  }

  async function handleResolveEscalation(
    escalationId: string,
    decision: "approved" | "countered" | "rejected"
  ) {
    setResolvingId(escalationId);
    try {
      const counterVal = counterPrices[escalationId]
        ? Number(counterPrices[escalationId])
        : undefined;
      await fetch("/api/studio/escalations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          escalationId,
          decision,
          counterPriceInr: counterVal,
        }),
      });
      await refreshState();
    } finally {
      setResolvingId(null);
    }
  }

  const pendingEscalations = escalations.filter((e) => e.status === "pending");

  return (
    <div className="space-y-4">
      {/* Lifecycle Alert inside Studio */}
      {lifecycle.isFailoverActive && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-950 flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0" />
          <span>
            <strong>GRACE_FAILOVER Active:</strong> Bagha AI is paused. Every
            incoming buyer message triggers 0-second deduplicated broadcast to
            Owner + active staff.
          </span>
        </div>
      )}
      {lifecycle.isCompletelySuspended && (
        <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs font-medium text-red-900 flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-red-700 shrink-0" />
          <span>
            <strong>SUSPENDED (Day 23+ Cutoff):</strong> Bagha &amp; Nattu Kaka
            are offline and incoming messages are no longer forwarded.
          </span>
        </div>
      )}

      {/* Split-Screen Chatheads */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* LEFT: Bagha Client-Facing WhatsApp */}
        <section className="lg:col-span-6 flex flex-col rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden h-[680px]">
          <div className="border-b border-emerald-900/10 bg-emerald-800 px-4 py-3 text-white space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bot className="h-5 w-5 text-emerald-200" />
                <div>
                  <div className="text-sm font-bold">
                    Bagha · Buyer WhatsApp Desk
                  </div>
                  <div className="text-[11px] text-emerald-100">
                    Language-matched · Zero LLM math · Step negotiation
                  </div>
                </div>
              </div>
              <span className="rounded-full bg-emerald-950/50 px-2.5 py-0.5 text-[10px] font-semibold">
                {lifecycle.effectiveStatus}
              </span>
            </div>

            {/* Customer Switcher */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <select
                value={selectedCustomerId}
                onChange={(e) => {
                  setSelectedCustomerId(e.target.value);
                  void refreshState(e.target.value);
                }}
                className="rounded-lg bg-emerald-900/80 border border-emerald-700 px-2.5 py-1 text-xs text-white"
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name ?? c.shop_name ?? c.phone} (
                    {c.is_registered_regular ? "Regular 5%" : "New 10%"} ·{" "}
                    {c.phone})
                  </option>
                ))}
              </select>
              <input
                type="tel"
                value={customPhone}
                onChange={(e) => setCustomPhone(e.target.value)}
                placeholder="Or test new +91..."
                className="w-36 rounded-lg bg-emerald-900/60 border border-emerald-700 px-2 py-1 text-xs text-white placeholder:text-emerald-200/70"
              />
            </div>
          </div>

          {/* Quick Prompt Chips */}
          <div className="flex gap-1.5 overflow-x-auto border-b border-slate-100 bg-slate-50 px-3 py-2">
            <button
              type="button"
              disabled={sendingBuyer}
              onClick={handleSimulateIndiaMartLead}
              className="shrink-0 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
            >
              Simulate IndiaMART Lead
            </button>
            {SAMPLE_PROMPTS.map((p) => (
              <button
                key={p.label}
                type="button"
                disabled={sendingBuyer}
                onClick={() => handleSendBuyer(p.text)}
                className="shrink-0 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-emerald-500 hover:text-emerald-800"
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* Chat Messages */}
          <div className="flex-1 overflow-y-auto bg-[#EFEAE2] p-4 space-y-3">
            {baghaMessages.length === 0 ? (
              <div className="rounded-xl bg-white/90 p-4 text-center text-xs text-slate-500 shadow-xs">
                Send a WhatsApp inquiry below (or click a test prompt chip above)
                to simulate a buyer chatting with Bagha.
              </div>
            ) : (
              baghaMessages.map((msg) => {
                const isCustomer = msg.sender_type === "customer";
                const isSystem = msg.sender_type === "system";
                if (isSystem) {
                  return (
                    <div
                      key={msg.id}
                      className="mx-auto max-w-md rounded-lg bg-amber-100/90 border border-amber-300 px-3 py-1.5 text-center text-[11px] font-medium text-amber-950"
                    >
                      {msg.body}
                    </div>
                  );
                }
                return (
                  <div
                    key={msg.id}
                    className={`flex ${isCustomer ? "justify-start" : "justify-end"}`}
                  >
                    <div
                      className={`max-w-[82%] rounded-xl px-3.5 py-2.5 text-xs shadow-xs whitespace-pre-wrap ${
                        isCustomer
                          ? "bg-white text-slate-900 rounded-tl-none"
                          : "bg-[#D9FDD3] text-slate-900 rounded-tr-none"
                      }`}
                    >
                      <div className="mb-0.5 text-[10px] font-bold text-slate-500">
                        {msg.sender_name ?? msg.sender_type}
                      </div>
                      {msg.body}
                      {Boolean(
                        (msg.metadata as Record<string, unknown> | null)?.quoteId
                      ) && (
                        <div className="mt-2 pt-2 border-t border-emerald-200/70">
                          <a
                            href={`/api/quotes/${String(
                              (msg.metadata as Record<string, unknown>).quoteId
                            )}/pdf`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-emerald-800"
                          >
                            <FileDown className="h-3 w-3" />
                            GST Proforma PDF (
                            {String(
                              (msg.metadata as Record<string, unknown>)
                                .quoteNumber ?? "Quote"
                            )}
                            )
                          </a>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Buyer Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSendBuyer();
            }}
            className="border-t border-slate-200 bg-white p-3 flex items-center gap-2"
          >
            <label
              title="Upload buyer voice note (.ogg/.mp3/.wav)"
              className="cursor-pointer rounded-xl border border-slate-300 p-2 text-slate-600 hover:bg-slate-50"
            >
              <Mic className="h-4 w-4 text-emerald-700" />
              <input
                type="file"
                accept="audio/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void handleSendBuyerVoice(file);
                }}
              />
            </label>
            <input
              type="text"
              value={buyerInput}
              onChange={(e) => setBuyerInput(e.target.value)}
              placeholder="Type buyer WhatsApp message (Hindi / Hinglish / English)..."
              className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2 text-xs focus:border-emerald-600 focus:outline-none"
            />
            <button
              type="submit"
              disabled={sendingBuyer || !buyerInput.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {sendingBuyer ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              Send
            </button>
          </form>
        </section>

        {/* RIGHT: Nattu Kaka Internal Staff & Escalations */}
        <section className="lg:col-span-6 flex flex-col rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden h-[680px]">
          <div className="border-b border-amber-900/10 bg-amber-700 px-4 py-3 text-white flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-amber-100" />
              <div>
                <div className="text-sm font-bold">
                  Nattu Kaka · Internal Staff &amp; Owner Desk
                </div>
                <div className="text-[11px] text-amber-100">
                  Escalation approvals · Rate-sheet OK 👍 gate · Multi-pod alerts
                </div>
              </div>
            </div>
            <span className="rounded-full bg-amber-900/60 px-2.5 py-0.5 text-[10px] font-semibold">
              {pendingEscalations.length} Pending
            </span>
          </div>

          {/* Pending Escalation Action Cards */}
          {pendingEscalations.length > 0 && (
            <div className="border-b border-amber-200 bg-amber-50 p-3 space-y-2.5 max-h-56 overflow-y-auto">
              {pendingEscalations.map((esc) => (
                <div
                  key={esc.id}
                  className="rounded-xl border border-amber-300 bg-white p-3 space-y-2 shadow-xs"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1 font-bold text-amber-900 uppercase">
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                      {esc.reason.replace(/_/g, " ")}
                    </span>
                    <span className="text-[10px] text-slate-400">
                      {new Date(esc.created_at).toLocaleTimeString()}
                    </span>
                  </div>
                  <p className="text-xs text-slate-700">
                    {String(
                      (esc.requested_summary as Record<string, unknown>)
                        ?.summary ?? "Owner approval required"
                    )}
                  </p>
                  {canResolveEscalations && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={resolvingId === esc.id}
                        onClick={() =>
                          handleResolveEscalation(esc.id, "approved")
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800"
                      >
                        <CheckCircle2 className="h-3 w-3" /> Approve
                      </button>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          placeholder="₹ Counter"
                          value={counterPrices[esc.id] ?? ""}
                          onChange={(e) =>
                            setCounterPrices((prev) => ({
                              ...prev,
                              [esc.id]: e.target.value,
                            }))
                          }
                          className="w-24 rounded-lg border border-slate-300 px-2 py-1 text-[11px]"
                        />
                        <button
                          type="button"
                          disabled={
                            resolvingId === esc.id || !counterPrices[esc.id]
                          }
                          onClick={() =>
                            handleResolveEscalation(esc.id, "countered")
                          }
                          className="rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                        >
                          Counter
                        </button>
                      </div>
                      <button
                        type="button"
                        disabled={resolvingId === esc.id}
                        onClick={() =>
                          handleResolveEscalation(esc.id, "rejected")
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50"
                      >
                        <XCircle className="h-3 w-3" /> Reject
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Failover Notifications Feed when present */}
          {failovers.length > 0 && lifecycle.isFailoverActive && (
            <div className="border-b border-red-200 bg-red-50/70 px-3 py-2 text-[11px] text-red-900">
              <strong>Latest 0s Failover:</strong>{" "}
              {failovers[0].recipients.length} deduplicated recipients (
              {failovers[0].recipients.map((r) => `${r.name}`).join(", ")})
            </div>
          )}

          {/* Nattu Kaka Chat Feed */}
          <div className="flex-1 overflow-y-auto bg-[#FAF7F2] p-4 space-y-3">
            {nattuMessages.length === 0 ? (
              <div className="rounded-xl bg-white p-4 text-center text-xs text-slate-500 border border-slate-200">
                Nattu Kaka shows escalation cards and draft rate-sheet
                approvals here. Try typing <code>OK</code> after uploading a
                rate sheet!
              </div>
            ) : (
              nattuMessages.map((msg) => {
                const isNattu = msg.sender_type === "nattu_kaka";
                return (
                  <div
                    key={msg.id}
                    className={`flex ${isNattu ? "justify-start" : "justify-end"}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-xs shadow-xs whitespace-pre-wrap ${
                        isNattu
                          ? "bg-white border border-amber-200 text-slate-900"
                          : "bg-amber-100 text-amber-950"
                      }`}
                    >
                      <div className="mb-0.5 text-[10px] font-bold text-amber-800">
                        {msg.sender_name ?? msg.sender_type}
                      </div>
                      {msg.body}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSendNattu();
            }}
            className="border-t border-slate-200 bg-white p-3 flex items-center gap-2"
          >
            <label
              title="Upload staff voice note (.ogg/.mp3/.wav)"
              className="cursor-pointer rounded-xl border border-slate-300 p-2 text-slate-600 hover:bg-slate-50"
            >
              <Mic className="h-4 w-4 text-amber-700" />
              <input
                type="file"
                accept="audio/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void handleSendNattuVoice(file);
                }}
              />
            </label>
            <input
              type="text"
              value={nattuInput}
              onChange={(e) => setNattuInput(e.target.value)}
              placeholder='Reply to Nattu Kaka (e.g. "OK" or "👍" to approve staged drafts)...'
              className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2 text-xs focus:border-amber-600 focus:outline-none"
            />
            <button
              type="submit"
              disabled={sendingNattu || !nattuInput.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
            >
              {sendingNattu ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              Send
            </button>
          </form>
        </section>
      </div>

      {/* Collapsible AI Inspector Drawer */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
        <button
          type="button"
          onClick={() => setInspectorOpen((v) => !v)}
          className="w-full flex items-center justify-between px-4 py-3 bg-slate-900 text-white text-xs font-semibold"
        >
          <span className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-emerald-400" />
            AI Inspector Drawer (Deterministic Math &amp; Hybrid RAG Telemetry)
          </span>
          {inspectorOpen ? (
            <ChevronDown className="h-4 w-4" />
          ) : (
            <ChevronUp className="h-4 w-4" />
          )}
        </button>

        {inspectorOpen && (
          <div className="p-4 text-xs">
            {!latestInspectorMeta ? (
              <p className="text-slate-500">
                Send a message to Bagha to inspect detected language, RAG
                confidence score, negotiation step, and deterministic rupee math.
              </p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl bg-slate-50 p-3 border border-slate-200 space-y-1">
                  <div className="text-[10px] font-bold uppercase text-slate-500">
                    Language &amp; Tier
                  </div>
                  <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
                    {latestInspectorMeta.detectedLanguage ?? "hinglish"}
                  </div>
                  <div className="text-slate-600 flex items-center gap-1">
                    <UserCheck className="h-3 w-3" />
                    Tier: {latestInspectorMeta.customerTier ?? "regular"}
                  </div>
                </div>

                <div className="rounded-xl bg-slate-50 p-3 border border-slate-200 space-y-1">
                  <div className="text-[10px] font-bold uppercase text-slate-500">
                    Hybrid RAG Retrieval
                  </div>
                  <div className="font-mono font-semibold text-slate-900">
                    {latestInspectorMeta.ragTopSku ?? "No SKU matched"}
                  </div>
                  <div className="text-slate-600">
                    Confidence:{" "}
                    <strong>
                      {latestInspectorMeta.ragConfidence !== null &&
                      latestInspectorMeta.ragConfidence !== undefined
                        ? latestInspectorMeta.ragConfidence.toFixed(3)
                        : "—"}
                    </strong>{" "}
                    (Gate ≥ 0.72)
                  </div>
                </div>

                <div className="rounded-xl bg-slate-50 p-3 border border-slate-200 space-y-1">
                  <div className="text-[10px] font-bold uppercase text-slate-500">
                    Step Negotiation
                  </div>
                  <div className="font-semibold text-slate-900">
                    Step {(latestInspectorMeta.negotiationStep ?? 0) + 1} ·{" "}
                    {latestInspectorMeta.quote?.appliedDiscountPct ?? 0}% applied
                  </div>
                  <div className="font-mono text-[11px] text-slate-600">
                    Ladder:{" "}
                    {latestInspectorMeta.quote?.negotiationLadderPct
                      ?.map((p) => `${p}%`)
                      .join(" → ") ?? "—"}
                  </div>
                </div>

                <div className="rounded-xl bg-emerald-50 p-3 border border-emerald-200 space-y-1">
                  <div className="text-[10px] font-bold uppercase text-emerald-800">
                    Deterministic Quote &amp; Latency
                  </div>
                  {latestInspectorMeta.quote ? (
                    <div className="text-slate-800 space-y-0.5">
                      <div>
                        {latestInspectorMeta.quote.quantity}{" "}
                        {latestInspectorMeta.quote.unit} × ₹
                        {latestInspectorMeta.quote.unitPriceInr} = ₹
                        {latestInspectorMeta.quote.lineSubtotalInr}
                      </div>
                      <div>
                        Freight: ₹{latestInspectorMeta.quote.freightFeeInr} | GST{" "}
                        {latestInspectorMeta.quote.gstPercent}%: ₹
                        {latestInspectorMeta.quote.gstAmountInr}
                      </div>
                      <div className="font-bold text-emerald-900">
                        Total: ₹{latestInspectorMeta.quote.grandTotalInr}
                      </div>
                    </div>
                  ) : (
                    <div className="text-slate-600">No active quote</div>
                  )}
                  <div className="text-[10px] text-slate-500 pt-1">
                    {latestInspectorMeta.modelUsed ?? "gemini"} ·{" "}
                    {latestInspectorMeta.latencyMs ?? 0}ms
                  </div>
                  {latestInspectorMeta.quoteId && (
                    <a
                      href={`/api/quotes/${latestInspectorMeta.quoteId}/pdf`}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-2 inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-emerald-800"
                    >
                      <FileDown className="h-3 w-3" />
                      Download Proforma PDF
                    </a>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
