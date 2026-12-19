"use client";

import { useMemo, useState } from "react";
import { Check, Copy, Link2, Loader2, PhoneCall, QrCode, Save } from "lucide-react";

interface WhatsAppSettingsClientProps {
  orgName: string;
  appUrl: string;
  liveWhatsAppEnabled: boolean;
  canEdit: boolean;
  initialConfig: {
    migrationRequired: boolean;
    whatsapp_phone_number_id: string;
    whatsapp_waba_id: string;
    whatsapp_display_phone: string;
    whatsapp_verify_token: string;
    hasAccessToken: boolean;
    hasAppSecret: boolean;
    hasIndiaMartSecret?: boolean;
  };
}

const CHANNELS = [
  { id: "indiamart", label: "IndiaMART Lead Button" },
  { id: "tradeindia", label: "TradeIndia Catalog" },
  { id: "counter_qr", label: "Shop Counter QR" },
  { id: "visiting_card", label: "Visiting Card QR" },
  { id: "direct", label: "Direct Broadcast" },
];

export function WhatsAppSettingsClient({
  orgName,
  appUrl,
  liveWhatsAppEnabled,
  canEdit,
  initialConfig,
}: WhatsAppSettingsClientProps) {
  const [phoneNumberId, setPhoneNumberId] = useState(
    initialConfig.whatsapp_phone_number_id
  );
  const [wabaId, setWabaId] = useState(initialConfig.whatsapp_waba_id);
  const [displayPhone, setDisplayPhone] = useState(
    initialConfig.whatsapp_display_phone
  );
  const [verifyToken, setVerifyToken] = useState(
    initialConfig.whatsapp_verify_token || "sethji_verify_2026"
  );
  const [accessToken, setAccessToken] = useState("");
  const [appSecret, setAppSecret] = useState("");
  const [indiaMartSecret, setIndiaMartSecret] = useState("");
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const [selectedChannel, setSelectedChannel] = useState("indiamart");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const webhookUrl = `${appUrl.replace(/\/$/, "")}/api/webhooks/whatsapp`;
  const indiaMartWebhookUrl = `${appUrl.replace(/\/$/, "")}/api/webhooks/indiamart`;

  const trackableWaLink = useMemo(() => {
    const digits = displayPhone.replace(/\D/g, "") || "919826011001";
    const prefill = encodeURIComponent(
      `Namaste ${orgName}! [ref:${selectedChannel}] Rate list aur quote chahiye.`
    );
    return `https://wa.me/${digits}?text=${prefill}`;
  }, [displayPhone, orgName, selectedChannel]);

  const qrImageUrl = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(
    trackableWaLink
  )}`;

  async function copyText(key: string, value: string) {
    await navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  }

  async function handleSave() {
    setSaving(true);
    setStatus(null);
    try {
      const res = await fetch("/api/settings/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          whatsapp_phone_number_id: phoneNumberId,
          whatsapp_waba_id: wabaId,
          whatsapp_display_phone: displayPhone,
          whatsapp_verify_token: verifyToken,
          whatsapp_access_token: accessToken,
          whatsapp_app_secret: appSecret,
          indiamart_webhook_secret: indiaMartSecret,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      setStatus(
        res.ok && data.ok
          ? "Saved Meta WhatsApp Cloud API credentials securely (server-only table)."
          : data.error ?? "Failed to save"
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <PhoneCall className="h-5 w-5 text-emerald-700" />
            WhatsApp Cloud API &amp; Trackable QR Links
          </h1>
          <p className="text-sm text-slate-600">
            Live Sending Mode:{" "}
            <strong
              className={
                liveWhatsAppEnabled ? "text-emerald-700" : "text-amber-700"
              }
            >
              {liveWhatsAppEnabled
                ? "LIVE (ENABLE_LIVE_WHATSAPP=true)"
                : "SIMULATOR SAFE MODE (ENABLE_LIVE_WHATSAPP=false)"}
            </strong>
          </p>
        </div>
      </div>

      {initialConfig.migrationRequired && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          Run <code>supabase/migrations/002_complete_platform.sql</code> in your
          Supabase SQL Editor to enable encrypted server-only storage in{" "}
          <code>organization_integrations</code>.
        </div>
      )}

      {status && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
          {status}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Meta Cloud API Form */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <h2 className="text-sm font-bold text-slate-900">
            Meta Cloud API Webhook &amp; Secrets
          </h2>

          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1.5 text-xs">
            <div className="font-semibold text-slate-700">
              Webhook Callback URL
            </div>
            <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-slate-900">
              <span className="truncate">{webhookUrl}</span>
              <button
                type="button"
                onClick={() => copyText("webhook", webhookUrl)}
                className="shrink-0 rounded border border-slate-300 bg-white px-2 py-1 text-[10px] font-semibold"
              >
                {copiedKey === "webhook" ? "Copied" : "Copy"}
              </button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Phone Number ID
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={phoneNumberId}
                onChange={(e) => setPhoneNumberId(e.target.value)}
                placeholder="109823456789012"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                WABA ID (Optional)
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={wabaId}
                onChange={(e) => setWabaId(e.target.value)}
                placeholder="1029384756"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Business WhatsApp Number
              </label>
              <input
                type="tel"
                disabled={!canEdit}
                value={displayPhone}
                onChange={(e) => setDisplayPhone(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Verify Token
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={verifyToken}
                onChange={(e) => setVerifyToken(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                System User Access Token{" "}
                {initialConfig.hasAccessToken && "(Saved — enter to rotate)"}
              </label>
              <input
                type="password"
                disabled={!canEdit}
                value={accessToken}
                onChange={(e) => setAccessToken(e.target.value)}
                placeholder="EAAG..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Meta App Secret (HMAC Verification){" "}
                {initialConfig.hasAppSecret && "(Saved — enter to rotate)"}
              </label>
              <input
                type="password"
                disabled={!canEdit}
                value={appSecret}
                onChange={(e) => setAppSecret(e.target.value)}
                placeholder="app_secret..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono"
              />
            </div>
            <div className="sm:col-span-2 border-t border-slate-100 pt-3">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                IndiaMART Push API Secret Key (<code>x-indiamart-secret</code>){" "}
                {initialConfig.hasIndiaMartSecret && "(Saved — enter to rotate)"}
              </label>
              <input
                type="password"
                disabled={!canEdit}
                value={indiaMartSecret}
                onChange={(e) => setIndiaMartSecret(e.target.value)}
                placeholder="indiamart_secret_..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono"
              />
              <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                <span className="truncate font-mono">{indiaMartWebhookUrl}</span>
                <button
                  type="button"
                  onClick={() => copyText("indiamart", indiaMartWebhookUrl)}
                  className="shrink-0 rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700"
                >
                  {copiedKey === "indiamart" ? "Copied" : "Copy URL"}
                </button>
              </div>
            </div>
          </div>

          {canEdit && (
            <button
              type="button"
              disabled={saving || !phoneNumberId.trim()}
              onClick={handleSave}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              Save WhatsApp Credentials
            </button>
          )}
        </div>

        {/* Trackable QR & Link Generator */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <QrCode className="h-4 w-4 text-emerald-700" />
            Trackable Buyer Attribution Links &amp; QR
          </h2>
          <p className="text-xs text-slate-600">
            Generate channel-tagged <code>wa.me</code> links so Bagha tracks
            whether new buyers come from IndiaMART, TradeIndia, or your counter
            QR.
          </p>

          <div className="flex flex-wrap gap-1.5">
            {CHANNELS.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedChannel(c.id)}
                className={`rounded-full px-3 py-1 text-xs font-semibold border transition ${
                  selectedChannel === c.id
                    ? "bg-emerald-700 text-white border-emerald-700"
                    : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={qrImageUrl}
              alt="WhatsApp QR"
              width={140}
              height={140}
              className="rounded-lg border border-slate-200 bg-white p-1.5"
            />
            <div className="flex-1 space-y-2 min-w-0 w-full">
              <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Link2 className="h-3.5 w-3.5 text-emerald-700" />
                {CHANNELS.find((c) => c.id === selectedChannel)?.label}
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-2 font-mono text-[11px] text-slate-700 break-all">
                {trackableWaLink}
              </div>
              <button
                type="button"
                onClick={() => copyText("walink", trackableWaLink)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                {copiedKey === "walink" ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedKey === "walink" ? "Copied Link" : "Copy Attribution Link"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
