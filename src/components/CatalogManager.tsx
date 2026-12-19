"use client";

import { useState } from "react";
import {
  CheckCircle2,
  FileUp,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { CatalogItem } from "@/types/database";

export function CatalogManager({
  initialItems,
  canEdit,
}: {
  initialItems: CatalogItem[];
  canEdit: boolean;
}) {
  const [items, setItems] = useState<CatalogItem[]>(initialItems);
  const [textNote, setTextNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [ingesting, setIngesting] = useState(false);
  const [approving, setApproving] = useState(false);
  const [syncingEmbeddings, setSyncingEmbeddings] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Quick Add SKU
  const [newSku, setNewSku] = useState("");
  const [newName, setNewName] = useState("");
  const [newUnit, setNewUnit] = useState("kg");
  const [newPrice, setNewPrice] = useState("");

  const drafts = items.filter((i) => i.status === "draft_pending_approval");
  const liveItems = items.filter((i) => i.status === "live");
  const missingEmbeddingsCount = liveItems.filter((i) => !i.embedding).length;

  async function handleSyncEmbeddings() {
    setSyncingEmbeddings(true);
    setError(null);
    setBanner(null);
    try {
      const res = await fetch("/api/catalog/embed-all", { method: "POST" });
      const data = (await res.json()) as {
        ok?: boolean;
        totalMissing?: number;
        embeddedCount?: number;
        geminiKeyHealthy?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setError(data.error ?? "Embedding sync failed");
        return;
      }
      if (data.embeddedCount && data.embeddedCount > 0) {
        const listRes = await fetch("/api/catalog");
        const listJson = (await listRes.json()) as { items?: CatalogItem[] };
        if (listJson.items) setItems(listJson.items);
      }
      setBanner(
        data.geminiKeyHealthy === false
          ? `Found ${data.totalMissing ?? 0} SKU(s) without vectors, but Gemini embedding failed (check GEMINI_API_KEY).`
          : `Synced 768-dim vector embeddings for ${data.embeddedCount ?? 0}/${data.totalMissing ?? 0} SKU(s).`
      );
    } finally {
      setSyncingEmbeddings(false);
    }
  }

  async function handleIngest() {
    setIngesting(true);
    setError(null);
    setBanner(null);
    try {
      const fd = new FormData();
      if (file) fd.append("file", file);
      if (textNote.trim()) fd.append("textNote", textNote.trim());

      const res = await fetch("/api/catalog/ingest", {
        method: "POST",
        body: fd,
      });
      const data = (await res.json()) as {
        ok?: boolean;
        drafts?: CatalogItem[];
        error?: string;
        telemetry?: { modelUsed: string; latencyMs: number };
      };

      if (!res.ok || !data.ok) {
        setError(data.error ?? "Ingestion failed");
        return;
      }

      if (data.drafts) {
        setItems((prev) => {
          const map = new Map(prev.map((i) => [i.id, i]));
          for (const d of data.drafts!) map.set(d.id, d);
          return Array.from(map.values());
        });
      }
      setTextNote("");
      setFile(null);
      setBanner(
        `Nattu Kaka extracted ${data.drafts?.length ?? 0} draft SKUs via ${data.telemetry?.modelUsed ?? "Gemini"} (${data.telemetry?.latencyMs ?? 0}ms). Review & Approve below to push live.`
      );
    } finally {
      setIngesting(false);
    }
  }

  async function handleApprove(itemIds?: string[]) {
    setApproving(true);
    setError(null);
    try {
      const res = await fetch("/api/catalog/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          itemIds ? { itemIds } : { approveAllDrafts: true }
        ),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        items?: CatalogItem[];
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setError(data.error ?? "Approval failed");
        return;
      }
      if (data.items) {
        setItems((prev) => {
          const map = new Map(prev.map((i) => [i.id, i]));
          for (const u of data.items!) map.set(u.id, u);
          return Array.from(map.values());
        });
      }
      setBanner(
        `Approved & embedded ${data.items?.length ?? 0} SKU(s) into live Bagha catalog.`
      );
    } finally {
      setApproving(false);
    }
  }

  async function handlePriceUpdate(item: CatalogItem, newBasePrice: number) {
    if (!canEdit || !Number.isFinite(newBasePrice) || newBasePrice < 0) return;
    const res = await fetch("/api/catalog", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: item.id, base_price_inr: newBasePrice }),
    });
    const data = (await res.json()) as { item?: CatalogItem };
    if (res.ok && data.item) {
      setItems((prev) => prev.map((i) => (i.id === item.id ? data.item! : i)));
    }
  }

  async function handleAddSku() {
    if (!newSku.trim() || !newName.trim() || !newPrice) return;
    const res = await fetch("/api/catalog", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sku_code: newSku.trim(),
        name: newName.trim(),
        unit: newUnit.trim() || "unit",
        base_price_inr: Number(newPrice),
        synonyms: [],
        consignment_slabs: [],
        status: "live",
      }),
    });
    const data = (await res.json()) as { item?: CatalogItem; error?: string };
    if (res.ok && data.item) {
      setItems((prev) => [data.item!, ...prev]);
      setNewSku("");
      setNewName("");
      setNewPrice("");
    } else if (data.error) {
      setError(data.error);
    }
  }

  async function handleDelete(id: string) {
    const res = await fetch(`/api/catalog?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setItems((prev) => prev.filter((i) => i.id !== id));
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Rate Card &amp; Nattu Kaka Vision Ingestion
          </h1>
          <p className="text-sm text-slate-600">
            Upload rough PDFs or handwritten parchas. Drafts stay staged until an
            Owner or Admin approves them.
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            disabled={syncingEmbeddings || missingEmbeddingsCount === 0}
            onClick={handleSyncEmbeddings}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {syncingEmbeddings ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5 text-emerald-700" />
            )}
            Sync Vector Embeddings ({missingEmbeddingsCount})
          </button>
        )}
      </div>

      {banner && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
          {banner}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* Gemini Vision Uploader */}
      {canEdit && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/40 p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-amber-950">
            <Sparkles className="h-4 w-4 text-amber-600" />
            Nattu Kaka Rough Rate Sheet / Handwritten Parcha Parser
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Upload Image (JPG/PNG) or PDF
              </label>
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-amber-300 bg-white px-4 py-4 text-xs font-medium text-slate-700 hover:bg-amber-50/40">
                <FileUp className="h-4 w-4 text-amber-600" />
                {file ? file.name : "Choose handwritten photo or rate PDF"}
                <input
                  type="file"
                  accept="image/*,.pdf"
                  className="hidden"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                />
              </label>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Or Paste Rough Mandi Rate Text
              </label>
              <textarea
                rows={3}
                value={textNote}
                onChange={(e) => setTextNote(e.target.value)}
                placeholder="e.g. TMT 8mm ₹58/kg (500kg+ ₹55), Cement Ambuja OPC ₹390/bag"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
              />
            </div>
          </div>

          <button
            type="button"
            disabled={ingesting || (!file && !textNote.trim())}
            onClick={handleIngest}
            className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
          >
            {ingesting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {ingesting ? "Extracting via Gemini Vision..." : "Extract to Staging Drafts"}
          </button>
        </div>
      )}

      {/* Pending Owner Approval Queue */}
      {drafts.length > 0 && (
        <div className="rounded-2xl border border-amber-300 bg-white p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-amber-900">
              Pending Owner Approval ({drafts.length} staged)
            </h2>
            {canEdit && (
              <button
                type="button"
                disabled={approving}
                onClick={() => handleApprove()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                {approving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                Approve All &amp; Embed (OK 👍)
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-100">
            {drafts.map((d) => (
              <div
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-xs"
              >
                <div>
                  <span className="font-mono font-bold text-slate-900">
                    {d.sku_code}
                  </span>{" "}
                  — <span className="font-semibold">{d.name}</span>{" "}
                  <span className="text-slate-500">
                    (₹{d.base_price_inr}/{d.unit})
                  </span>
                </div>
                {canEdit && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={approving}
                      onClick={() => handleApprove([d.id])}
                      className="rounded-lg bg-emerald-700 px-2.5 py-1 font-semibold text-white hover:bg-emerald-800"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(d.id)}
                      className="rounded-lg border border-red-200 px-2.5 py-1 font-semibold text-red-600 hover:bg-red-50"
                    >
                      Discard
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Quick Add Live SKU */}
      {canEdit && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 grid gap-3 sm:grid-cols-6 sm:items-end">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              SKU Code
            </label>
            <input
              type="text"
              value={newSku}
              onChange={(e) => setNewSku(e.target.value)}
              placeholder="TMT-8MM"
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Product Name
            </label>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="TMT Steel Bar 8mm"
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Unit
            </label>
            <input
              type="text"
              value={newUnit}
              onChange={(e) => setNewUnit(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Base Price (₹)
            </label>
            <input
              type="number"
              value={newPrice}
              onChange={(e) => setNewPrice(e.target.value)}
              placeholder="58"
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>
          <button
            type="button"
            onClick={handleAddSku}
            className="inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
          >
            <Plus className="h-3.5 w-3.5" /> Add Live SKU
          </button>
        </div>
      )}

      {/* Live Rate Card Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-500 uppercase">
            <tr>
              <th className="px-4 py-3">SKU</th>
              <th className="px-4 py-3">Item &amp; Synonyms</th>
              <th className="px-4 py-3">Base Rate (₹)</th>
              <th className="px-4 py-3">Consignment Slabs</th>
              <th className="px-4 py-3">Vector</th>
              {canEdit && <th className="px-4 py-3 text-right">Delete</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {liveItems.map((item) => (
              <tr key={item.id} className="hover:bg-slate-50/60">
                <td className="px-4 py-3 font-mono font-bold text-slate-900">
                  {item.sku_code}
                </td>
                <td className="px-4 py-3">
                  <div className="font-semibold text-slate-900">{item.name}</div>
                  <div className="text-[11px] text-slate-500">
                    {(item.synonyms ?? []).join(", ") || "—"}
                  </div>
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-1">
                    <span>₹</span>
                    <input
                      type="number"
                      disabled={!canEdit}
                      defaultValue={item.base_price_inr}
                      onBlur={(e) => {
                        const val = Number(e.target.value);
                        if (val !== Number(item.base_price_inr)) {
                          handlePriceUpdate(item, val);
                        }
                      }}
                      className="w-20 rounded border border-slate-200 px-2 py-1 text-xs font-semibold"
                    />
                    <span className="text-slate-500">/{item.unit}</span>
                  </div>
                </td>
                <td className="px-4 py-3 font-mono text-[11px] text-slate-600">
                  {(item.consignment_slabs ?? [])
                    .map(
                      (s) =>
                        `${s.min_qty}${s.max_qty ? `-${s.max_qty}` : "+"}: ₹${s.unit_price_inr}`
                    )
                    .join(" | ") || "Standard"}
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      item.embedding
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-slate-100 text-slate-500"
                    }`}
                  >
                    {item.embedding ? "768d" : "Trigram"}
                  </span>
                </td>
                {canEdit && (
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => handleDelete(item.id)}
                      className="rounded p-1 text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
