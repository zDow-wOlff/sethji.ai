"use client";

import { useState } from "react";
import { Loader2, Plus, Trash2, Users } from "lucide-react";
import type { StaffMember, StaffRole } from "@/types/database";

export function StaffManager({
  initialStaff,
  canEdit,
}: {
  initialStaff: StaffMember[];
  canEdit: boolean;
}) {
  const [staff, setStaff] = useState<StaffMember[]>(initialStaff);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("+91");
  const [role, setRole] = useState<StaffRole>("employee");
  const [pod, setPod] = useState("Sales");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleAdd() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/staff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          phone,
          role,
          department_pod: pod,
          notify_on_escalation: true,
          active: true,
        }),
      });
      const data = (await res.json()) as { staff?: StaffMember; error?: string };
      if (!res.ok || !data.staff) {
        setError(data.error ?? "Failed to add staff");
      } else {
        setStaff((prev) => {
          const filtered = prev.filter((s) => s.id !== data.staff!.id);
          return [...filtered, data.staff!];
        });
        setName("");
        setPhone("+91");
      }
    } finally {
      setSaving(false);
    }
  }

  async function toggleNotify(member: StaffMember) {
    const res = await fetch("/api/staff", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: member.id,
        name: member.name,
        phone: member.phone,
        role: member.role,
        department_pod: member.department_pod,
        notify_on_escalation: !member.notify_on_escalation,
        active: member.active,
      }),
    });
    const data = (await res.json()) as { staff?: StaffMember };
    if (res.ok && data.staff) {
      setStaff((prev) =>
        prev.map((s) => (s.id === member.id ? data.staff! : s))
      );
    }
  }

  async function handleDelete(id: string) {
    const res = await fetch(`/api/staff?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setStaff((prev) => prev.filter((s) => s.id !== id));
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <Users className="h-5 w-5 text-emerald-700" />
            Staff Roster &amp; Department Pods
          </h1>
          <p className="text-sm text-slate-600">
            Active members receive deduplicated Grace Failover alerts and pod
            escalation pings.
          </p>
        </div>
      </div>

      {canEdit && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 grid gap-3 sm:grid-cols-6 sm:items-end">
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Staff Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Rohan Kulkarni"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              WhatsApp Phone
            </label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+919826011009"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Role
            </label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as StaffRole)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            >
              <option value="employee">Employee</option>
              <option value="admin">Admin</option>
              <option value="owner">Owner</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Pod
            </label>
            <input
              type="text"
              value={pod}
              onChange={(e) => setPod(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <button
            type="button"
            disabled={saving || !name.trim()}
            onClick={handleAdd}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Plus className="h-3.5 w-3.5" />
            )}
            Add
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700">
          {error}
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-500 uppercase">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Phone</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Department Pod</th>
              <th className="px-4 py-3">Escalation Alerts</th>
              {canEdit && <th className="px-4 py-3 text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {staff.map((m) => (
              <tr key={m.id} className="hover:bg-slate-50/70">
                <td className="px-4 py-3 font-semibold text-slate-900">
                  {m.name}
                </td>
                <td className="px-4 py-3 font-mono text-slate-600">
                  {m.phone}
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                      m.role === "owner"
                        ? "bg-amber-100 text-amber-800"
                        : m.role === "admin"
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {m.role}
                  </span>
                </td>
                <td className="px-4 py-3 text-slate-700">{m.department_pod}</td>
                <td className="px-4 py-3">
                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() => toggleNotify(m)}
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      m.notify_on_escalation
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-slate-100 text-slate-500"
                    }`}
                  >
                    {m.notify_on_escalation ? "Enabled" : "Muted"}
                  </button>
                </td>
                {canEdit && (
                  <td className="px-4 py-3 text-right">
                    {m.role !== "owner" && (
                      <button
                        type="button"
                        onClick={() => handleDelete(m.id)}
                        className="rounded p-1 text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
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
