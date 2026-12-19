"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Loader2,
  MapPin,
  Plus,
  Sliders,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import { computeNegotiationLadder } from "@/lib/pricing/quoteEngine";
import { lookupPincode } from "@/lib/pricing/pincodeGeocoder";
import type { BusinessPersona, StaffRole } from "@/types/database";

interface RadiusSlabDraft {
  min_km: number;
  max_km: number;
  freight_fee_inr: number;
  escalate_above_max: boolean;
}

interface StaffDraft {
  name: string;
  phone: string;
  role: StaffRole;
  department_pod: string;
  notify_on_escalation: boolean;
}

interface OnboardingWizardProps {
  defaultOwnerName: string;
  initialOrg?: {
    name: string;
    owner_name: string;
    owner_phone: string;
    business_persona: BusinessPersona;
    base_pincode: string | null;
    base_city: string | null;
    negotiation_regular_cap: number;
    negotiation_new_cap: number;
    negotiation_steps: number;
  } | null;
}

const STEPS = [
  { id: 1, title: "Business & Location", icon: Building2 },
  { id: 2, title: "Delivery Radius Slabs", icon: MapPin },
  { id: 3, title: "Step-Negotiation Rules", icon: Sliders },
  { id: 4, title: "Staff Roster & Pods", icon: Users },
];

export function OnboardingWizard({
  defaultOwnerName,
  initialOrg,
}: OnboardingWizardProps) {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Step 1
  const [businessName, setBusinessName] = useState(initialOrg?.name ?? "");
  const [ownerName, setOwnerName] = useState(
    initialOrg?.owner_name ?? defaultOwnerName
  );
  const [ownerPhone, setOwnerPhone] = useState(
    initialOrg?.owner_phone ?? "+91"
  );
  const [businessPersona, setBusinessPersona] = useState<BusinessPersona>(
    initialOrg?.business_persona ?? "mid_20_50"
  );
  const [basePincode, setBasePincode] = useState(
    initialOrg?.base_pincode ?? "452001"
  );
  const [baseCity, setBaseCity] = useState(initialOrg?.base_city ?? "Indore");

  // Step 2
  const [radiusSlabs, setRadiusSlabs] = useState<RadiusSlabDraft[]>([
    { min_km: 0, max_km: 20, freight_fee_inr: 500, escalate_above_max: false },
    { min_km: 20, max_km: 60, freight_fee_inr: 1400, escalate_above_max: false },
    { min_km: 60, max_km: 120, freight_fee_inr: 2800, escalate_above_max: true },
  ]);

  // Step 3
  const [regularCap, setRegularCap] = useState(
    initialOrg?.negotiation_regular_cap ?? 5
  );
  const [newCap, setNewCap] = useState(initialOrg?.negotiation_new_cap ?? 10);
  const [negotiationSteps, setNegotiationSteps] = useState(
    initialOrg?.negotiation_steps ?? 3
  );

  // Step 4
  const [staffMembers, setStaffMembers] = useState<StaffDraft[]>([
    {
      name: "Operations Admin",
      phone: "+919826011002",
      role: "admin",
      department_pod: "Operations",
      notify_on_escalation: true,
    },
    {
      name: "Sales Lead",
      phone: "+919826011003",
      role: "employee",
      department_pod: "Sales",
      notify_on_escalation: true,
    },
  ]);

  const geoPreview = useMemo(() => lookupPincode(basePincode), [basePincode]);
  const regularLadder = useMemo(
    () => computeNegotiationLadder(regularCap, negotiationSteps),
    [regularCap, negotiationSteps]
  );
  const newLadder = useMemo(
    () => computeNegotiationLadder(newCap, negotiationSteps),
    [newCap, negotiationSteps]
  );

  function handlePincodeChange(val: string) {
    const cleaned = val.replace(/\D/g, "").slice(0, 6);
    setBasePincode(cleaned);
    const hit = lookupPincode(cleaned);
    if (hit) {
      setBaseCity(hit.city);
    }
  }

  function handleCsvUpload(csvText: string) {
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const parsedRows: StaffDraft[] = [];
    for (const line of lines) {
      const cols = line.split(",").map((c) => c.trim());
      if (cols.length < 2) continue;
      if (cols[0].toLowerCase() === "name" && cols[1].toLowerCase() === "phone") {
        continue;
      }
      const rawRole = (cols[2] ?? "employee").toLowerCase();
      const role: StaffRole =
        rawRole === "admin" || rawRole === "owner" ? rawRole : "employee";
      parsedRows.push({
        name: cols[0],
        phone: cols[1],
        role,
        department_pod: cols[3] || "General",
        notify_on_escalation: true,
      });
    }

    if (parsedRows.length > 0) {
      setStaffMembers((prev) => [...prev, ...parsedRows]);
    }
  }

  async function handleFinish() {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessName,
          ownerName,
          ownerPhone,
          businessPersona,
          basePincode,
          baseCity,
          radiusSlabs,
          negotiationRegularCap: regularCap,
          negotiationNewCap: newCap,
          negotiationSteps,
          staffMembers,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error ?? "Failed to complete onboarding");
        setSubmitting(false);
        return;
      }
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* Progress Bar */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {STEPS.map((s) => {
          const Icon = s.icon;
          const active = step === s.id;
          const done = step > s.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setStep(s.id)}
              className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-3 text-left transition ${
                active
                  ? "border-emerald-700 bg-emerald-50 text-emerald-950 shadow-sm"
                  : done
                  ? "border-emerald-200 bg-white text-emerald-800"
                  : "border-slate-200 bg-white text-slate-500"
              }`}
            >
              <div
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${
                  active
                    ? "bg-emerald-700 text-white"
                    : done
                    ? "bg-emerald-100 text-emerald-700"
                    : "bg-slate-100 text-slate-500"
                }`}
              >
                {done ? <CheckCircle2 className="h-4 w-4" /> : <Icon className="h-4 w-4" />}
              </div>
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-wider opacity-70">
                  Step {s.id}
                </div>
                <div className="truncate text-xs font-semibold">{s.title}</div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Main Step Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-6">
        {step === 1 && (
          <div className="space-y-5">
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Business Profile &amp; Dispatch Base
              </h2>
              <p className="text-sm text-slate-600">
                Configure your godown/shop pincode for deterministic Haversine
                freight quotes.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Business / Firm Name
                </label>
                <input
                  type="text"
                  required
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder="Shree Balaji Hardware & Steel"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Owner Name
                </label>
                <input
                  type="text"
                  required
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Owner WhatsApp Phone (E.164)
                </label>
                <input
                  type="tel"
                  required
                  value={ownerPhone}
                  onChange={(e) => setOwnerPhone(e.target.value)}
                  placeholder="+919826011001"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Base Dispatch Pincode
                </label>
                <input
                  type="text"
                  maxLength={6}
                  value={basePincode}
                  onChange={(e) => handlePincodeChange(e.target.value)}
                  placeholder="452001"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-mono"
                />
                {geoPreview ? (
                  <p className="mt-1 text-xs text-emerald-700 font-medium">
                    Geocoded: {geoPreview.city}, {geoPreview.state} (
                    {geoPreview.lat.toFixed(4)}, {geoPreview.lng.toFixed(4)})
                  </p>
                ) : (
                  <p className="mt-1 text-xs text-amber-700">
                    Custom pincode — enter city manually below.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Base City
                </label>
                <input
                  type="text"
                  value={baseCity}
                  onChange={(e) => setBaseCity(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-2">
                Team Size Persona
              </label>
              <div className="grid gap-3 sm:grid-cols-3">
                {[
                  {
                    id: "small" as const,
                    title: "Small (1–19)",
                    desc: "Owner-led shop or agency",
                  },
                  {
                    id: "mid_20_50" as const,
                    title: "Mid-Sized (20–50)",
                    desc: "Recommended: Sales + Dispatch pods",
                  },
                  {
                    id: "large" as const,
                    title: "Large (50+)",
                    desc: "Multi-branch distributor",
                  },
                ].map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setBusinessPersona(p.id)}
                    className={`rounded-xl border p-3.5 text-left transition ${
                      businessPersona === p.id
                        ? "border-emerald-700 bg-emerald-50 ring-2 ring-emerald-700/20"
                        : "border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <div className="text-sm font-bold text-slate-900">
                      {p.title}
                    </div>
                    <div className="text-xs text-slate-600 mt-0.5">{p.desc}</div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Delivery Radius &amp; Freight Slabs
                </h2>
                <p className="text-sm text-slate-600">
                  Bagha computes Haversine km from {baseCity} ({basePincode}) and
                  applies exact freight fees.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const lastMax =
                    radiusSlabs[radiusSlabs.length - 1]?.max_km ?? 0;
                  setRadiusSlabs((prev) => [
                    ...prev,
                    {
                      min_km: lastMax,
                      max_km: lastMax + 50,
                      freight_fee_inr: 3500,
                      escalate_above_max: true,
                    },
                  ]);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Plus className="h-3.5 w-3.5" /> Add Slab
              </button>
            </div>

            <div className="space-y-3">
              {radiusSlabs.map((slab, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:grid-cols-5 sm:items-end"
                >
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Min km
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={slab.min_km}
                      onChange={(e) => {
                        const next = [...radiusSlabs];
                        next[idx] = { ...slab, min_km: Number(e.target.value) };
                        setRadiusSlabs(next);
                      }}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Max km
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={slab.max_km}
                      onChange={(e) => {
                        const next = [...radiusSlabs];
                        next[idx] = { ...slab, max_km: Number(e.target.value) };
                        setRadiusSlabs(next);
                      }}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Freight (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={slab.freight_fee_inr}
                      onChange={(e) => {
                        const next = [...radiusSlabs];
                        next[idx] = {
                          ...slab,
                          freight_fee_inr: Number(e.target.value),
                        };
                        setRadiusSlabs(next);
                      }}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700 pb-2">
                    <input
                      type="checkbox"
                      checked={slab.escalate_above_max}
                      onChange={(e) => {
                        const next = [...radiusSlabs];
                        next[idx] = {
                          ...slab,
                          escalate_above_max: e.target.checked,
                        };
                        setRadiusSlabs(next);
                      }}
                    />
                    Escalate above max
                  </label>
                  <div className="flex justify-end pb-1">
                    {radiusSlabs.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setRadiusSlabs((prev) =>
                            prev.filter((_, i) => i !== idx)
                          )
                        }
                        className="rounded-lg p-1.5 text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-6">
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Profit-Maximizing Step-Negotiation Guardrails
              </h2>
              <p className="text-sm text-slate-600">
                Bagha starts at 0% discount and steps up only when a buyer
                negotiates—never revealing your max cap upfront.
              </p>
            </div>

            <div className="grid gap-6 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    Registered Regular Cap
                  </span>
                  <span className="text-lg font-extrabold text-emerald-700">
                    {regularCap}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={25}
                  step={0.5}
                  value={regularCap}
                  onChange={(e) => setRegularCap(Number(e.target.value))}
                  className="w-full accent-emerald-700"
                />
                <div className="text-xs text-slate-600">
                  Ladder Preview:{" "}
                  <span className="font-mono font-semibold text-slate-900">
                    {regularLadder.map((p) => `${p}%`).join(" → ")}
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-amber-800">
                    New Buyer Welcome Cap
                  </span>
                  <span className="text-lg font-extrabold text-amber-700">
                    {newCap}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={25}
                  step={0.5}
                  value={newCap}
                  onChange={(e) => setNewCap(Number(e.target.value))}
                  className="w-full accent-amber-600"
                />
                <div className="text-xs text-slate-600">
                  Ladder Preview:{" "}
                  <span className="font-mono font-semibold text-slate-900">
                    {newLadder.map((p) => `${p}%`).join(" → ")}
                  </span>
                </div>
                <p className="text-[11px] text-amber-800">
                  Always framed as a &ldquo;One-Time First-Consignment Welcome
                  Rate&rdquo;.
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Autonomous Negotiation Steps (1–6)
                </span>
                <span className="text-sm font-bold text-slate-900">
                  {negotiationSteps} {negotiationSteps === 1 ? "step (0% only)" : "steps"}
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={6}
                step={1}
                value={negotiationSteps}
                onChange={(e) => setNegotiationSteps(Number(e.target.value))}
                className="w-full accent-emerald-700"
              />
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  20–50 Employee Staff Roster &amp; Department Pods
                </h2>
                <p className="text-sm text-slate-600">
                  Only <strong>Owner</strong> and <strong>Admin</strong> accounts
                  can approve rate sheets or resolve escalations.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                  <Upload className="h-3.5 w-3.5" />
                  Bulk CSV Upload
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      file.text().then(handleCsvUpload);
                    }}
                  />
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setStaffMembers((prev) => [
                      ...prev,
                      {
                        name: "",
                        phone: "+91",
                        role: "employee",
                        department_pod: "Sales",
                        notify_on_escalation: true,
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Staff
                </button>
              </div>
            </div>

            <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] text-slate-600">
              CSV Format: <code>name,phone,role,department_pod</code> (e.g.{" "}
              <code>Mahesh Verma,+919826011003,employee,Sales</code>)
            </div>

            <div className="space-y-2.5">
              {staffMembers.map((member, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-2 gap-2.5 rounded-xl border border-slate-200 p-3 sm:grid-cols-12 sm:items-center"
                >
                  <input
                    type="text"
                    placeholder="Full name"
                    value={member.name}
                    onChange={(e) => {
                      const next = [...staffMembers];
                      next[idx] = { ...member, name: e.target.value };
                      setStaffMembers(next);
                    }}
                    className="sm:col-span-3 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="tel"
                    placeholder="+9198..."
                    value={member.phone}
                    onChange={(e) => {
                      const next = [...staffMembers];
                      next[idx] = { ...member, phone: e.target.value };
                      setStaffMembers(next);
                    }}
                    className="sm:col-span-3 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
                  />
                  <select
                    value={member.role}
                    onChange={(e) => {
                      const next = [...staffMembers];
                      next[idx] = {
                        ...member,
                        role: e.target.value as StaffRole,
                      };
                      setStaffMembers(next);
                    }}
                    className="sm:col-span-2 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                  >
                    <option value="admin">Admin</option>
                    <option value="employee">Employee</option>
                  </select>
                  <input
                    type="text"
                    placeholder="Pod (Sales/Dispatch)"
                    value={member.department_pod}
                    onChange={(e) => {
                      const next = [...staffMembers];
                      next[idx] = { ...member, department_pod: e.target.value };
                      setStaffMembers(next);
                    }}
                    className="sm:col-span-2 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                  <label className="sm:col-span-1 flex items-center gap-1 text-[11px] text-slate-600">
                    <input
                      type="checkbox"
                      checked={member.notify_on_escalation}
                      onChange={(e) => {
                        const next = [...staffMembers];
                        next[idx] = {
                          ...member,
                          notify_on_escalation: e.target.checked,
                        };
                        setStaffMembers(next);
                      }}
                    />
                    Alert
                  </label>
                  <div className="sm:col-span-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        setStaffMembers((prev) =>
                          prev.filter((_, i) => i !== idx)
                        )
                      }
                      className="rounded-lg p-1 text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
            {error}
          </div>
        )}

        {/* Navigation Footer */}
        <div className="flex items-center justify-between border-t border-slate-100 pt-4">
          <button
            type="button"
            disabled={step === 1}
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back
          </button>

          {step < 4 ? (
            <button
              type="button"
              onClick={() => setStep((s) => Math.min(4, s + 1))}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              Continue <ArrowRight className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting}
              onClick={handleFinish}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-6 py-2.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              {submitting ? "Saving Workspace..." : "Launch Dashboard"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
