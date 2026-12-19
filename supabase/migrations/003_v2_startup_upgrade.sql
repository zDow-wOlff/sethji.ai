-- seth.ji (sethji.ai) — V2.1 Startup-Hardening Migration
-- Idempotent: safe to re-run in Supabase Dashboard SQL Editor

-- ---------------------------------------------------------------------------
-- 1. CATALOG TAX METADATA (HSN + PER-SKU GST SLAB)
-- ---------------------------------------------------------------------------

alter table public.catalog_items
  add column if not exists hsn_code text,
  add column if not exists gst_rate_pct numeric not null default 18
    check (gst_rate_pct in (0, 5, 12, 18, 28));

-- ---------------------------------------------------------------------------
-- 2. META 24H CUSTOMER-SERVICE WINDOW TRACKING
-- ---------------------------------------------------------------------------

alter table public.customers
  add column if not exists last_inbound_at timestamptz;

alter table public.staff_members
  add column if not exists last_inbound_at timestamptz;

-- ---------------------------------------------------------------------------
-- 3. BILLING SUBSCRIPTION & OVERAGE CAP GUARDRAIL
-- ---------------------------------------------------------------------------

alter table public.organizations
  add column if not exists razorpay_subscription_id text,
  add column if not exists overage_cap_inr numeric not null default 1500;

-- ---------------------------------------------------------------------------
-- 4. PINCODE GEOCODING CACHE TABLE
-- ---------------------------------------------------------------------------

create table if not exists public.pincode_cache (
  pincode text primary key,
  city text not null,
  state text not null,
  lat double precision not null,
  lng double precision not null,
  source text not null default 'curated',
  updated_at timestamptz not null default now()
);

alter table public.pincode_cache enable row level security;

drop policy if exists "pincode_cache_select" on public.pincode_cache;
create policy "pincode_cache_select" on public.pincode_cache
  for select to authenticated
  using (true);
-- Writes performed by server service_role only.

-- ---------------------------------------------------------------------------
-- 5. QUOTES LEDGER TABLE (MULTI-ITEM + CGST/SGST/IGST + MARGIN PROTECTED)
-- ---------------------------------------------------------------------------

create table if not exists public.quotes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  conversation_id uuid references public.conversations(id) on delete set null,
  quote_number text not null,
  line_items jsonb not null default '[]'::jsonb,
  subtotal_inr numeric not null default 0,
  discount_pct numeric not null default 0,
  discount_inr numeric not null default 0,
  freight_inr numeric not null default 0,
  tax_type text not null default 'CGST_SGST'
    check (tax_type in ('CGST_SGST', 'IGST')),
  cgst_inr numeric not null default 0,
  sgst_inr numeric not null default 0,
  igst_inr numeric not null default 0,
  total_inr numeric not null default 0,
  margin_protected_inr numeric not null default 0,
  status text not null default 'sent'
    check (status in ('draft', 'sent', 'confirmed', 'expired', 'superseded')),
  valid_until timestamptz not null default (now() + interval '24 hours'),
  created_at timestamptz not null default now()
);

create index if not exists idx_quotes_org_created on public.quotes (organization_id, created_at desc);
create index if not exists idx_quotes_customer_status on public.quotes (customer_id, status);

alter table public.quotes enable row level security;

drop policy if exists "quotes_select" on public.quotes;
create policy "quotes_select" on public.quotes
  for select to authenticated
  using (organization_id in (select public.get_user_org_ids()));

drop policy if exists "quotes_insert" on public.quotes;
create policy "quotes_insert" on public.quotes
  for insert to authenticated
  with check (organization_id in (select public.get_user_org_ids()));

drop policy if exists "quotes_update" on public.quotes;
create policy "quotes_update" on public.quotes
  for update to authenticated
  using (public.is_org_admin(organization_id))
  with check (public.is_org_admin(organization_id));

drop policy if exists "quotes_delete" on public.quotes;
create policy "quotes_delete" on public.quotes
  for delete to authenticated
  using (public.is_org_admin(organization_id));

do $$
begin
  alter publication supabase_realtime add table public.quotes;
exception when duplicate_object then null;
end $$;
