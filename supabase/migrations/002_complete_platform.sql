-- seth.ji (sethji.ai) — Additive Migration 002: Role-Scoped RLS, Hybrid RAG RPC, Secrets Isolation, Billing & Idempotency
-- Idempotent: safe to re-run in Supabase Dashboard SQL Editor

-- ---------------------------------------------------------------------------
-- 1. ADDITIVE BILLING & METERING COLUMNS ON ORGANIZATIONS
-- ---------------------------------------------------------------------------

alter table public.organizations
  add column if not exists monthly_reply_count int not null default 0,
  add column if not exists monthly_reply_limit int not null default 1500,
  add column if not exists billing_cycle_start timestamptz not null default now(),
  add column if not exists razorpay_plan_id text,
  add column if not exists gst_percent numeric not null default 18;

-- ---------------------------------------------------------------------------
-- 2. SERVER-ONLY INTEGRATION SECRETS TABLE (NO CLIENT RLS POLICIES)
-- ---------------------------------------------------------------------------

create table if not exists public.organization_integrations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null unique references public.organizations(id) on delete cascade,
  whatsapp_phone_number_id text unique,
  whatsapp_waba_id text,
  whatsapp_display_phone text,
  whatsapp_access_token text,
  whatsapp_verify_token text,
  whatsapp_app_secret text,
  razorpay_customer_id text,
  razorpay_subscription_id text,
  webhook_connected boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.organization_integrations enable row level security;
-- Intentionally NO client SELECT/INSERT/UPDATE/DELETE policies: service role only.

drop trigger if exists trg_org_integrations_updated_at on public.organization_integrations;
create trigger trg_org_integrations_updated_at
  before update on public.organization_integrations
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 3. WEBHOOK IDEMPOTENCY TABLE
-- ---------------------------------------------------------------------------

create table if not exists public.processed_webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('whatsapp', 'razorpay')),
  event_id text not null,
  organization_id uuid references public.organizations(id) on delete cascade,
  processed_at timestamptz not null default now(),
  unique (provider, event_id)
);

alter table public.processed_webhook_events enable row level security;
-- Service role only.

-- ---------------------------------------------------------------------------
-- 4. CONVERSATION UNIQUENESS FOR RACE-FREE WEBHOOK UPSERTS
-- ---------------------------------------------------------------------------

create unique index if not exists idx_conversations_open_customer_chathead
  on public.conversations (organization_id, customer_id, chathead)
  where customer_id is not null and status in ('open', 'awaiting_owner');

create unique index if not exists idx_conversations_nattu_kaka_org
  on public.conversations (organization_id, chathead)
  where chathead = 'nattu_kaka' and customer_id is null;

-- ---------------------------------------------------------------------------
-- 5. ADMIN ROLE HELPER & HARDENED RLS POLICIES
-- ---------------------------------------------------------------------------

create or replace function public.is_org_admin(org_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.organizations
    where id = org_id and owner_user_id = auth.uid()
  )
  or exists (
    select 1 from public.staff_members
    where organization_id = org_id
      and user_id = auth.uid()
      and active = true
      and role in ('owner', 'admin')
  );
$$;

revoke all on function public.is_org_admin(uuid) from public;
grant execute on function public.is_org_admin(uuid) to authenticated;

-- Tighten mutations on organizations, staff_members, delivery_radius_slabs, catalog_items, escalations
drop policy if exists "orgs_update" on public.organizations;
create policy "orgs_update" on public.organizations
  for update to authenticated
  using (public.is_org_admin(id))
  with check (public.is_org_admin(id));

drop policy if exists "staff_insert" on public.staff_members;
create policy "staff_insert" on public.staff_members
  for insert to authenticated
  with check (public.is_org_admin(organization_id));

drop policy if exists "staff_update" on public.staff_members;
create policy "staff_update" on public.staff_members
  for update to authenticated
  using (public.is_org_admin(organization_id))
  with check (public.is_org_admin(organization_id));

drop policy if exists "staff_delete" on public.staff_members;
create policy "staff_delete" on public.staff_members
  for delete to authenticated
  using (public.is_org_admin(organization_id));

drop policy if exists "radius_insert" on public.delivery_radius_slabs;
create policy "radius_insert" on public.delivery_radius_slabs
  for insert to authenticated
  with check (public.is_org_admin(organization_id));

drop policy if exists "radius_update" on public.delivery_radius_slabs;
create policy "radius_update" on public.delivery_radius_slabs
  for update to authenticated
  using (public.is_org_admin(organization_id))
  with check (public.is_org_admin(organization_id));

drop policy if exists "radius_delete" on public.delivery_radius_slabs;
create policy "radius_delete" on public.delivery_radius_slabs
  for delete to authenticated
  using (public.is_org_admin(organization_id));

drop policy if exists "catalog_insert" on public.catalog_items;
create policy "catalog_insert" on public.catalog_items
  for insert to authenticated
  with check (public.is_org_admin(organization_id));

drop policy if exists "catalog_update" on public.catalog_items;
create policy "catalog_update" on public.catalog_items
  for update to authenticated
  using (public.is_org_admin(organization_id))
  with check (public.is_org_admin(organization_id));

drop policy if exists "catalog_delete" on public.catalog_items;
create policy "catalog_delete" on public.catalog_items
  for delete to authenticated
  using (public.is_org_admin(organization_id));

drop policy if exists "escalations_update" on public.escalations;
create policy "escalations_update" on public.escalations
  for update to authenticated
  using (public.is_org_admin(organization_id))
  with check (public.is_org_admin(organization_id));

drop policy if exists "escalations_delete" on public.escalations;
create policy "escalations_delete" on public.escalations
  for delete to authenticated
  using (public.is_org_admin(organization_id));

-- ---------------------------------------------------------------------------
-- 6. HYBRID CATALOG SEARCH RPC (TRIGRAM + SYNONYM + PGVECTOR COSINE)
-- ---------------------------------------------------------------------------

create or replace function public.hybrid_catalog_search(
  p_org_id uuid,
  p_query_text text,
  p_query_embedding vector(768) default null,
  p_match_count int default 5
)
returns table (
  id uuid,
  sku_code text,
  name text,
  synonyms text[],
  unit text,
  base_price_inr numeric,
  consignment_slabs jsonb,
  trigram_score double precision,
  vector_score double precision,
  combined_score double precision
)
language sql
stable
security definer
set search_path = public
as $$
  with q as (
    select trim(coalesce(p_query_text, '')) as query_text
  ),
  scored as (
    select
      c.id,
      c.sku_code,
      c.name,
      c.synonyms,
      c.unit,
      c.base_price_inr,
      c.consignment_slabs,
      greatest(
        case when lower(c.sku_code) = lower(q.query_text) then 1.0 else 0.0 end,
        similarity(lower(c.sku_code), lower(q.query_text)),
        similarity(lower(c.name), lower(q.query_text)),
        coalesce((
          select max(similarity(lower(syn), lower(q.query_text)))
          from unnest(c.synonyms) as syn
        ), 0.0),
        case
          when q.query_text <> '' and (
            lower(c.name) like '%' || lower(q.query_text) || '%'
            or lower(c.sku_code) like '%' || lower(q.query_text) || '%'
            or exists (
              select 1 from unnest(c.synonyms) as syn
              where lower(syn) like '%' || lower(q.query_text) || '%'
                 or lower(q.query_text) like '%' || lower(syn) || '%'
            )
          ) then 0.85
          else 0.0
        end
      )::double precision as trigram_score,
      case
        when p_query_embedding is not null and c.embedding is not null
          then greatest(0.0, 1.0 - (c.embedding <=> p_query_embedding))::double precision
        else 0.0
      end as vector_score
    from public.catalog_items c, q
    where c.organization_id = p_org_id
      and c.status = 'live'
  )
  select
    s.id,
    s.sku_code,
    s.name,
    s.synonyms,
    s.unit,
    s.base_price_inr,
    s.consignment_slabs,
    s.trigram_score,
    s.vector_score,
    case
      when s.vector_score > 0 then greatest(s.trigram_score, (0.45 * s.trigram_score + 0.55 * s.vector_score))
      else s.trigram_score
    end as combined_score
  from scored s
  order by combined_score desc, s.trigram_score desc
  limit greatest(1, least(p_match_count, 20));
$$;

revoke all on function public.hybrid_catalog_search(uuid, text, vector(768), int) from public;
grant execute on function public.hybrid_catalog_search(uuid, text, vector(768), int) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 7. STORAGE BUCKET FOR ROUGH RATE SHEETS / HANDWRITTEN PARCHAS
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public)
values ('catalog-uploads', 'catalog-uploads', false)
on conflict (id) do nothing;

drop policy if exists "catalog_uploads_select" on storage.objects;
create policy "catalog_uploads_select" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'catalog-uploads'
    and (storage.foldername(name))[1] in (select public.get_user_org_ids()::text)
  );

drop policy if exists "catalog_uploads_insert" on storage.objects;
create policy "catalog_uploads_insert" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'catalog-uploads'
    and (storage.foldername(name))[1] in (select public.get_user_org_ids()::text)
  );

-- ---------------------------------------------------------------------------
-- 8. REALTIME PUBLICATION FOR LIVE STUDIO & ESCALATION BRIDGE
-- ---------------------------------------------------------------------------

do $$
begin
  alter publication supabase_realtime add table public.messages;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.escalations;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.catalog_items;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.failover_notifications;
exception when duplicate_object then null;
end $$;
