-- seth.ji (sethji.ai) — Additive Migration 004: IndiaMART Lead Webhook & Idempotency Expansion
-- Idempotent: safe to re-run in Supabase Dashboard SQL Editor

alter table public.organization_integrations
  add column if not exists indiamart_webhook_secret text;

alter table public.processed_webhook_events
  drop constraint if exists processed_webhook_events_provider_check;

alter table public.processed_webhook_events
  add constraint processed_webhook_events_provider_check
  check (provider in ('whatsapp', 'razorpay', 'indiamart'));
