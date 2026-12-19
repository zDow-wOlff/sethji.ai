-- seth.ji (sethji.ai) — Sprint 1 Multi-Tenant Schema & Zero-Recursion RLS
-- Idempotent: safe to re-run in Supabase Dashboard SQL Editor

create extension if not exists pgcrypto;
create extension if not exists vector;
create extension if not exists pg_trgm;

-- ---------------------------------------------------------------------------
-- 1. TABLES
-- ---------------------------------------------------------------------------

create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  owner_name text not null,
  owner_phone text not null,
  business_persona text not null default 'mid_20_50'
    check (business_persona in ('small', 'mid_20_50', 'large')),
  base_pincode text,
  base_city text,
  base_lat double precision,
  base_lng double precision,
  subscription_status text not null default 'TRIAL_ACTIVE'
    check (subscription_status in ('TRIAL_ACTIVE', 'GRACE_FAILOVER', 'SUSPENDED', 'ACTIVE_PAID')),
  trial_starts_at timestamptz not null default now(),
  trial_ends_at timestamptz not null default (now() + interval '7 days'),
  grace_ends_at timestamptz not null default (now() + interval '22 days'),
  plan_tier text not null default 'trial',
  negotiation_regular_cap numeric not null default 5 check (negotiation_regular_cap >= 0 and negotiation_regular_cap <= 50),
  negotiation_new_cap numeric not null default 10 check (negotiation_new_cap >= 0 and negotiation_new_cap <= 50),
  negotiation_steps int not null default 3 check (negotiation_steps >= 1 and negotiation_steps <= 6),
  onboarding_completed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.staff_members (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  name text not null,
  phone text not null,
  role text not null default 'employee'
    check (role in ('owner', 'admin', 'employee')),
  department_pod text not null default 'General',
  notify_on_escalation boolean not null default true,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (organization_id, phone)
);

create table if not exists public.delivery_radius_slabs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  min_km numeric not null check (min_km >= 0),
  max_km numeric not null check (max_km > min_km),
  freight_fee_inr numeric not null check (freight_fee_inr >= 0),
  escalate_above_max boolean not null default true,
  created_at timestamptz not null default now(),
  unique (organization_id, min_km, max_km)
);

create table if not exists public.catalog_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  sku_code text not null,
  name text not null,
  synonyms text[] not null default '{}',
  unit text not null default 'unit',
  base_price_inr numeric not null check (base_price_inr >= 0),
  consignment_slabs jsonb not null default '[]'::jsonb,
  status text not null default 'draft_pending_approval'
    check (status in ('draft_pending_approval', 'live')),
  embedding vector(768),
  source_file_url text,
  approved_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (organization_id, sku_code)
);

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  phone text not null,
  name text,
  shop_name text,
  city text,
  pincode text,
  is_registered_regular boolean not null default false,
  source_channel text not null default 'direct',
  last_order_summary text,
  detected_language text not null default 'hinglish',
  created_at timestamptz not null default now(),
  unique (organization_id, phone)
);

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  chathead text not null check (chathead in ('bagha', 'nattu_kaka')),
  current_negotiation_step int not null default 0 check (current_negotiation_step >= 0),
  active_quote_context jsonb,
  status text not null default 'open'
    check (status in ('open', 'awaiting_owner', 'closed')),
  updated_at timestamptz not null default now()
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  chathead text not null check (chathead in ('bagha', 'nattu_kaka')),
  sender_type text not null
    check (sender_type in ('customer', 'bagha', 'owner', 'staff', 'nattu_kaka', 'system')),
  sender_name text,
  sender_phone text,
  body text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.escalations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  reason text not null
    check (reason in ('discount_above_cap', 'out_of_radius', 'unlisted_sku', 'credit_request', 'low_rag_confidence')),
  requested_summary jsonb not null default '{}'::jsonb,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'countered', 'rejected')),
  owner_decision_note text,
  counter_price_inr numeric,
  resolved_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table if not exists public.failover_notifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  customer_phone text not null,
  message_body text not null,
  recipients jsonb not null default '[]'::jsonb,
  delivered_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 2. INDEXES & UPDATED_AT TRIGGERS
-- ---------------------------------------------------------------------------

create index if not exists idx_organizations_owner_user_id on public.organizations (owner_user_id);
create index if not exists idx_staff_members_org_id on public.staff_members (organization_id);
create index if not exists idx_staff_members_user_id on public.staff_members (user_id);
create index if not exists idx_delivery_radius_slabs_org_id on public.delivery_radius_slabs (organization_id);
create index if not exists idx_catalog_items_org_status on public.catalog_items (organization_id, status);
create index if not exists idx_catalog_items_name_trgm on public.catalog_items using gin (name gin_trgm_ops);
create index if not exists idx_catalog_items_sku_trgm on public.catalog_items using gin (sku_code gin_trgm_ops);
create index if not exists idx_catalog_items_embedding_hnsw on public.catalog_items using hnsw (embedding vector_cosine_ops);
create index if not exists idx_customers_org_id on public.customers (organization_id);
create index if not exists idx_conversations_org_id on public.conversations (organization_id);
create index if not exists idx_messages_conversation_created on public.messages (conversation_id, created_at);
create index if not exists idx_messages_org_id on public.messages (organization_id);
create index if not exists idx_escalations_org_status on public.escalations (organization_id, status);
create index if not exists idx_failover_notifications_org_id on public.failover_notifications (organization_id);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_organizations_updated_at on public.organizations;
create trigger trg_organizations_updated_at
  before update on public.organizations
  for each row execute function public.set_updated_at();

drop trigger if exists trg_catalog_items_updated_at on public.catalog_items;
create trigger trg_catalog_items_updated_at
  before update on public.catalog_items
  for each row execute function public.set_updated_at();

drop trigger if exists trg_conversations_updated_at on public.conversations;
create trigger trg_conversations_updated_at
  before update on public.conversations
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 3. ZERO-RECURSION RLS HELPER & POLICIES
-- ---------------------------------------------------------------------------

create or replace function public.get_user_org_ids()
returns setof uuid
language sql
security definer
stable
set search_path = public
as $$
  select id from public.organizations where owner_user_id = auth.uid()
  union
  select organization_id from public.staff_members where user_id = auth.uid() and active = true;
$$;

revoke all on function public.get_user_org_ids() from public;
grant execute on function public.get_user_org_ids() to authenticated;

alter table public.organizations enable row level security;
alter table public.staff_members enable row level security;
alter table public.delivery_radius_slabs enable row level security;
alter table public.catalog_items enable row level security;
alter table public.customers enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.escalations enable row level security;
alter table public.failover_notifications enable row level security;

-- organizations
drop policy if exists "orgs_select" on public.organizations;
create policy "orgs_select" on public.organizations
  for select to authenticated
  using (id in (select public.get_user_org_ids()));

drop policy if exists "orgs_insert" on public.organizations;
create policy "orgs_insert" on public.organizations
  for insert to authenticated
  with check (owner_user_id = auth.uid());

drop policy if exists "orgs_update" on public.organizations;
create policy "orgs_update" on public.organizations
  for update to authenticated
  using (id in (select public.get_user_org_ids()))
  with check (id in (select public.get_user_org_ids()));

drop policy if exists "orgs_delete" on public.organizations;
create policy "orgs_delete" on public.organizations
  for delete to authenticated
  using (owner_user_id = auth.uid());

-- staff_members
drop policy if exists "staff_select" on public.staff_members;
create policy "staff_select" on public.staff_members
  for select to authenticated
  using (organization_id in (select public.get_user_org_ids()));

drop policy if exists "staff_insert" on public.staff_members;
create policy "staff_insert" on public.staff_members
  for insert to authenticated
  with check (organization_id in (select public.get_user_org_ids()));

drop policy if exists "staff_update" on public.staff_members;
create policy "staff_update" on public.staff_members
  for update to authenticated
  using (organization_id in (select public.get_user_org_ids()))
  with check (organization_id in (select public.get_user_org_ids()));

drop policy if exists "staff_delete" on public.staff_members;
create policy "staff_delete" on public.staff_members
  for delete to authenticated
  using (organization_id in (select public.get_user_org_ids()));

-- delivery_radius_slabs
drop policy if exists "radius_select" on public.delivery_radius_slabs;
create policy "radius_select" on public.delivery_radius_slabs
  for select to authenticated
  using (organization_id in (select public.get_user_org_ids()));

drop policy if exists "radius_insert" on public.delivery_radius_slabs;
create policy "radius_insert" on public.delivery_radius_slabs
  for insert to authenticated
  with check (organization_id in (select public.get_user_org_ids()));

drop policy if exists "radius_update" on public.delivery_radius_slabs;
create policy "radius_update" on public.delivery_radius_slabs
  for update to authenticated
  using (organization_id in (select public.get_user_org_ids()))
  with check (organization_id in (select public.get_user_org_ids()));

drop policy if exists "radius_delete" on public.delivery_radius_slabs;
create policy "radius_delete" on public.delivery_radius_slabs
  for delete to authenticated
  using (organization_id in (select public.get_user_org_ids()));

-- catalog_items
drop policy if exists "catalog_select" on public.catalog_items;
create policy "catalog_select" on public.catalog_items
  for select to authenticated
  using (organization_id in (select public.get_user_org_ids()));

drop policy if exists "catalog_insert" on public.catalog_items;
create policy "catalog_insert" on public.catalog_items
  for insert to authenticated
  with check (organization_id in (select public.get_user_org_ids()));

drop policy if exists "catalog_update" on public.catalog_items;
create policy "catalog_update" on public.catalog_items
  for update to authenticated
  using (organization_id in (select public.get_user_org_ids()))
  with check (organization_id in (select public.get_user_org_ids()));

drop policy if exists "catalog_delete" on public.catalog_items;
create policy "catalog_delete" on public.catalog_items
  for delete to authenticated
  using (organization_id in (select public.get_user_org_ids()));

-- customers
drop policy if exists "customers_select" on public.customers;
create policy "customers_select" on public.customers
  for select to authenticated
  using (organization_id in (select public.get_user_org_ids()));

drop policy if exists "customers_insert" on public.customers;
create policy "customers_insert" on public.customers
  for insert to authenticated
  with check (organization_id in (select public.get_user_org_ids()));

drop policy if exists "customers_update" on public.customers;
create policy "customers_update" on public.customers
  for update to authenticated
  using (organization_id in (select public.get_user_org_ids()))
  with check (organization_id in (select public.get_user_org_ids()));

drop policy if exists "customers_delete" on public.customers;
create policy "customers_delete" on public.customers
  for delete to authenticated
  using (organization_id in (select public.get_user_org_ids()));

-- conversations
drop policy if exists "conversations_select" on public.conversations;
create policy "conversations_select" on public.conversations
  for select to authenticated
  using (organization_id in (select public.get_user_org_ids()));

drop policy if exists "conversations_insert" on public.conversations;
create policy "conversations_insert" on public.conversations
  for insert to authenticated
  with check (organization_id in (select public.get_user_org_ids()));

drop policy if exists "conversations_update" on public.conversations;
create policy "conversations_update" on public.conversations
  for update to authenticated
  using (organization_id in (select public.get_user_org_ids()))
  with check (organization_id in (select public.get_user_org_ids()));

drop policy if exists "conversations_delete" on public.conversations;
create policy "conversations_delete" on public.conversations
  for delete to authenticated
  using (organization_id in (select public.get_user_org_ids()));

-- messages
drop policy if exists "messages_select" on public.messages;
create policy "messages_select" on public.messages
  for select to authenticated
  using (organization_id in (select public.get_user_org_ids()));

drop policy if exists "messages_insert" on public.messages;
create policy "messages_insert" on public.messages
  for insert to authenticated
  with check (organization_id in (select public.get_user_org_ids()));

drop policy if exists "messages_update" on public.messages;
create policy "messages_update" on public.messages
  for update to authenticated
  using (organization_id in (select public.get_user_org_ids()))
  with check (organization_id in (select public.get_user_org_ids()));

drop policy if exists "messages_delete" on public.messages;
create policy "messages_delete" on public.messages
  for delete to authenticated
  using (organization_id in (select public.get_user_org_ids()));

-- escalations
drop policy if exists "escalations_select" on public.escalations;
create policy "escalations_select" on public.escalations
  for select to authenticated
  using (organization_id in (select public.get_user_org_ids()));

drop policy if exists "escalations_insert" on public.escalations;
create policy "escalations_insert" on public.escalations
  for insert to authenticated
  with check (organization_id in (select public.get_user_org_ids()));

drop policy if exists "escalations_update" on public.escalations;
create policy "escalations_update" on public.escalations
  for update to authenticated
  using (organization_id in (select public.get_user_org_ids()))
  with check (organization_id in (select public.get_user_org_ids()));

drop policy if exists "escalations_delete" on public.escalations;
create policy "escalations_delete" on public.escalations
  for delete to authenticated
  using (organization_id in (select public.get_user_org_ids()));

-- failover_notifications
drop policy if exists "failover_select" on public.failover_notifications;
create policy "failover_select" on public.failover_notifications
  for select to authenticated
  using (organization_id in (select public.get_user_org_ids()));

drop policy if exists "failover_insert" on public.failover_notifications;
create policy "failover_insert" on public.failover_notifications
  for insert to authenticated
  with check (organization_id in (select public.get_user_org_ids()));

drop policy if exists "failover_update" on public.failover_notifications;
create policy "failover_update" on public.failover_notifications
  for update to authenticated
  using (organization_id in (select public.get_user_org_ids()))
  with check (organization_id in (select public.get_user_org_ids()));

drop policy if exists "failover_delete" on public.failover_notifications;
create policy "failover_delete" on public.failover_notifications
  for delete to authenticated
  using (organization_id in (select public.get_user_org_ids()));