# seth.ji (sethji.ai) — Production Deployment Guide

## 1. Runtime Prerequisites
- **Node.js:** Use **Node 22 LTS** (`>=22.0.0` enforced in `package.json` `engines`) on Vercel & local production builds (Next.js 16.5.3 + `@supabase/supabase-js` v2.109+ native `WebSocket`).
- **Root Directory:** Set Vercel Project Root Directory to `sethji`.

## 2. Database Migrations (Supabase Cloud)
Run all idempotent SQL scripts in **Supabase Dashboard → SQL Editor** in strict numerical order:
1. `supabase/migrations/001_initial_schema.sql`
2. `supabase/migrations/002_complete_platform.sql`
3. `supabase/migrations/003_v2_startup_upgrade.sql`
4. `supabase/migrations/004_indiamart_and_billing.sql`
5. `supabase/migrations/005_rate_limit_and_health.sql`

Verify all 5 migrations via `GET /api/health` (`migration002Applied` through `migration005Applied` all `true`).

Then seed demo data if needed:
```powershell
npx tsx --experimental-websocket scripts/seed-demo.ts
```

## 3. Meta WhatsApp Utility Templates Pre-Submission
Before enabling `ENABLE_LIVE_WHATSAPP=true`, submit all 5 `UTILITY` templates documented in `docs/META_UTILITY_TEMPLATES.md` in Meta Business Manager and confirm **Approved (`UTILITY`)** status:
1. `sethji_utility_notification` (2 params)
2. `sethji_staff_escalation_alert` (3 params)
3. `sethji_grace_failover_alert` (3 params)
4. `sethji_quote_followup` (3 params)
5. `sethji_escalation_resolution` (3 params)

## 4. Environment Variables (Vercel)
Configure all keys from `.env.example`:
- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- `GEMINI_API_KEY`, `GEMINI_PRIMARY_MODEL=gemini-4-hydrogen`, `GEMINI_FALLBACK_MODELS=gemini-3.7-flash,gemini-3.5-flash,gemini-3.5-flash-lite`, `GEMINI_EMBEDDING_MODEL=gemini-embedding-001`
- `ENABLE_LIVE_WHATSAPP=true` (keep `false` in staging/simulator)
- `NEXT_PUBLIC_APP_URL=https://sethji.ai`
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `RAZORPAY_PLAN_GROWTH_ID`, `RAZORPAY_PLAN_SCALE_ID`
- `META_VERIFY_TOKEN`, `META_APP_SECRET`, `INDIAMART_WEBHOOK_SECRET`
- `CRON_SECRET` (used by Vercel Cron calling `/api/cron/lifecycle`)

## 5. Webhook Endpoints
- **Meta WhatsApp Cloud API:** `https://sethji.ai/api/webhooks/whatsapp` (`GET` challenge + `POST` `X-Hub-Signature-256`)
- **Razorpay Billing Webhook:** `https://sethji.ai/api/webhooks/razorpay` (`POST` `x-razorpay-signature`)
- **IndiaMART Push API Webhook:** `https://sethji.ai/api/webhooks/indiamart` (`POST` `x-indiamart-secret`)
- **Health Check:** `https://sethji.ai/api/health`
