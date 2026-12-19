"use client";

import { useMemo, useState } from "react";
import { Loader2, Plus, Save, Sliders, Trash2 } from "lucide-react";
import { computeNegotiationLadder } from "@/lib/pricing/quoteEngine";
import type { DeliveryRadiusSlab, Organization } from "@/types/database";

export function SettingsManager({
  org,
  initialSlabs,
  canEdit,
}: {
  org: Organization;
  initialSlabs: DeliveryRadiusSlab[];
  canEdit: boolean;
}) {
  const [name, setName] = useState(org.name);
  const [ownerName, setOwnerName] = useState(org.owner_name);
  const [ownerPhone, setOwnerPhone] = useState(org.owner_phone);
  const [basePincode, setBasePincode] = useState(org.base_pincode ?? "452001");
  const [baseCity, setBaseCity] = useState(org.base_city ?? "Indore");
  const [regularCap, setRegularCap] = useState(
    Number(org.negotiation_regular_cap)
  );
  const [newCap, setNewCap] = useState(Number(org.negotiation_new_cap));
  const [steps, setSteps] = useState(org.negotiation_steps);
  const [slabs, setSlabs] = useState(
    initialSlabs.map((s) => ({
      min_km: Number(s.min_km),
      max_km: Number(s.max_km),
      freight_fee_inr: Number(s.freight_fee_inr),
      escalate_above_max: s.escalate_above_max,
    }))
  );
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const regularLadder = useMemo(
    () => computeNegotiationLadder(regularCap, steps),
    [regularCap, steps]
  );
  const newLadder = useMemo(
    () => computeNegotiationLadder(newCap, steps),
    [newCap, steps]
  );

  async function handleSave() {
    setSaving(true);
    setStatus(null);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          owner_name: ownerName,
          owner_phone: ownerPhone,
          base_pincode: basePincode,
          base_city: baseCity,
          negotiation_regular_cap: regularCap,
          negotiation_new_cap: newCap,
          negotiation_steps: steps,
          radiusSlabs: slabs,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      setStatus(
        res.ok && data.ok
          ? "Saved pricing & delivery rules."
          : data.error ?? "Failed to save"
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <Sliders className="h-5 w-5 text-emerald-700" />
            Negotiation Guardrails &amp; Delivery Radius
          </h1>
          <p className="text-sm text-slate-600">
            Bagha enforces these caps deterministically—zero LLM math overrides.
          </p>
        </div>

        {canEdit && (
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            Save Changes
          </button>
        )}
      </div>

      {status && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-medium text-emerald-800">
          {status}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <h2 className="text-sm font-bold text-slate-900">
            Organization &amp; Dispatch Base
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Business Name
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Owner Name
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Owner Phone
              </label>
              <input
                type="tel"
                disabled={!canEdit}
                value={ownerPhone}
                onChange={(e) => setOwnerPhone(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Base Pincode
              </label>
              <input
                type="text"
                maxLength={6}
                disabled={!canEdit}
                value={basePincode}
                onChange={(e) => setBasePincode(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Base City
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={baseCity}
                onChange={(e) => setBaseCity(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <h2 className="text-sm font-bold text-slate-900">
            Step-Negotiation Caps &amp; Ladder
          </h2>
          <div>
            <div className="flex justify-between text-xs font-semibold">
              <span>Registered Regular Cap</span>
              <span className="text-emerald-700">{regularCap}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={25}
              step={0.5}
              disabled={!canEdit}
              value={regularCap}
              onChange={(e) => setRegularCap(Number(e.target.value))}
              className="w-full accent-emerald-700"
            />
            <div className="font-mono text-xs text-slate-600">
              {regularLadder.map((p) => `${p}%`).join(" → ")}
            </div>
          </div>

          <div>
            <div className="flex justify-between text-xs font-semibold">
              <span>New Buyer Welcome Cap</span>
              <span className="text-amber-700">{newCap}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={25}
              step={0.5}
              disabled={!canEdit}
              value={newCap}
              onChange={(e) => setNewCap(Number(e.target.value))}
              className="w-full accent-amber-600"
            />
            <div className="font-mono text-xs text-slate-600">
              {newLadder.map((p) => `${p}%`).join(" → ")}
            </div>
          </div>

          <div>
            <div className="flex justify-between text-xs font-semibold">
              <span>Negotiation Steps</span>
              <span>{steps}</span>
            </div>
            <input
              type="range"
              min={1}
              max={6}
              step={1}
              disabled={!canEdit}
              value={steps}
              onChange={(e) => setSteps(Number(e.target.value))}
              className="w-full accent-emerald-700"
            />
          </div>
        </div>
      </div>

      {/* Radius Slabs */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">
            Delivery Radius Freight Slabs
          </h2>
          {canEdit && (
            <button
              type="button"
              onClick={() => {
                const lastMax = slabs[slabs.length - 1]?.max_km ?? 0;
                setSlabs((prev) => [
                  ...prev,
                  {
                    min_km: lastMax,
                    max_km: lastMax + 50,
                    freight_fee_inr: 3200,
                    escalate_above_max: true,
                  },
                ]);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Plus className="h-3.5 w-3.5" /> Add Slab
            </button>
          )}
        </div>

        <div className="space-y-2.5">
          {slabs.map((slab, idx) => (
            <div
              key={idx}
              className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-5 sm:items-center"
            >
              <input
                type="number"
                disabled={!canEdit}
                value={slab.min_km}
                onChange={(e) => {
                  const next = [...slabs];
                  next[idx] = { ...slab, min_km: Number(e.target.value) };
                  setSlabs(next);
                }}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
              <input
                type="number"
                disabled={!canEdit}
                value={slab.max_km}
                onChange={(e) => {
                  const next = [...slabs];
                  next[idx] = { ...slab, max_km: Number(e.target.value) };
                  setSlabs(next);
                }}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
              <input
                type="number"
                disabled={!canEdit}
                value={slab.freight_fee_inr}
                onChange={(e) => {
                  const next = [...slabs];
                  next[idx] = {
                    ...slab,
                    freight_fee_inr: Number(e.target.value),
                  };
                  setSlabs(next);
                }}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
              <label className="flex items-center gap-1.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  disabled={!canEdit}
                  checked={slab.escalate_above_max}
                  onChange={(e) => {
                    const next = [...slabs];
                    next[idx] = {
                      ...slab,
                      escalate_above_max: e.target.checked,
                    };
                    setSlabs(next);
                  }}
                />
                Escalate above max
              </label>
              <div className="flex justify-end">
                {canEdit && slabs.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setSlabs((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="rounded p-1 text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
