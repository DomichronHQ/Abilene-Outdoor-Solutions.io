-- Initial schema for the contractor invoice portal.
-- Money is always stored as whole cents in integer/bigint columns.
-- Every tenant table carries contractor_id and is protected by row-level security.

create extension if not exists pgcrypto;

-- The app runs tenant queries as this role (SET LOCAL ROLE portal_tenant) with
-- app.contractor_id set for the transaction. The connecting role owns the tables
-- and is used only for system work: webhooks, the public invoice page, sign-in.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'portal_tenant') then
    create role portal_tenant nologin;
  end if;
end
$$;
grant portal_tenant to current_user;

create or replace function app_contractor_id() returns uuid
language sql stable as $$
  select nullif(current_setting('app.contractor_id', true), '')::uuid
$$;

create table contractors (
  id                     uuid primary key default gen_random_uuid(),
  business_name          text not null,
  slug                   text not null unique check (slug ~ '^[a-z0-9-]+$'),
  website_url            text,
  logo_url               text,
  brand_color            text not null default '#15140f' check (brand_color ~ '^#[0-9a-fA-F]{6}$'),
  accent_color           text not null default '#f4b60a' check (accent_color ~ '^#[0-9a-fA-F]{6}$'),
  owner_email            text not null,
  owner_phone            text,
  time_zone              text not null default 'America/Chicago',
  stripe_account_id      text unique,
  charges_enabled        boolean not null default false,
  -- Texting (step 10, not built yet: waits on the EIN answer)
  twilio_subaccount_sid  text,
  messaging_service_sid  text,
  sms_status             text not null default 'not_started',
  -- Invoice defaults
  invoice_defaults       jsonb not null default '{"due_days": 7, "card_enabled": true, "other_ways_to_pay": "", "reply_to": null, "tax_rate_bps": 0}',
  next_invoice_number    integer not null default 1001,
  status                 text not null default 'active' check (status in ('active', 'cancelled')),
  cancelled_at           timestamptz,
  delete_after           timestamptz,
  created_at             timestamptz not null default now()
);

create table users (
  id             uuid primary key default gen_random_uuid(),
  contractor_id  uuid not null references contractors(id) on delete cascade,
  email          text not null unique check (email = lower(email)),
  role           text not null default 'owner' check (role in ('owner', 'staff')),
  created_at     timestamptz not null default now()
);

-- One-time sign-in links. Only the SHA-256 of the token is stored.
create table login_tokens (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users(id) on delete cascade,
  token_hash  text not null unique,
  expires_at  timestamptz not null,
  used_at     timestamptz,
  created_at  timestamptz not null default now()
);

create table customers (
  id                  uuid primary key default gen_random_uuid(),
  contractor_id       uuid not null references contractors(id) on delete cascade,
  name                text not null,
  email               text,
  phone               text,
  sms_consent_at      timestamptz,
  sms_consent_source  text,
  sms_opted_out_at    timestamptz,
  created_at          timestamptz not null default now()
);
create index customers_contractor_idx on customers (contractor_id, name);

create table invoices (
  id                 uuid primary key default gen_random_uuid(),
  contractor_id      uuid not null references contractors(id) on delete cascade,
  customer_id        uuid not null references customers(id),
  number             integer not null,
  status             text not null default 'draft'
                     check (status in ('draft', 'sent', 'viewed', 'payment_started', 'paid', 'payment_failed', 'void')),
  subtotal_cents     bigint not null default 0 check (subtotal_cents >= 0),
  tax_rate_bps       integer not null default 0 check (tax_rate_bps between 0 and 10000),
  tax_cents          bigint not null default 0 check (tax_cents >= 0),
  total_cents        bigint not null default 0 check (total_cents >= 0),
  amount_paid_cents  bigint not null default 0,
  card_enabled       boolean not null default true,
  due_date           date not null,
  public_token       text not null unique,
  note               text,
  sent_at            timestamptz,
  viewed_at          timestamptz,
  paid_at            timestamptz,
  voided_at          timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (contractor_id, number)
);
create index invoices_contractor_status_idx on invoices (contractor_id, status, due_date);

create table invoice_items (
  id                uuid primary key default gen_random_uuid(),
  contractor_id     uuid not null references contractors(id) on delete cascade,
  invoice_id        uuid not null references invoices(id) on delete cascade,
  position          integer not null,
  description       text not null,
  quantity          numeric(10, 2) not null check (quantity > 0),
  unit_price_cents  bigint not null check (unit_price_cents >= 0)
);
create index invoice_items_invoice_idx on invoice_items (invoice_id, position);

create table payments (
  id                          uuid primary key default gen_random_uuid(),
  contractor_id               uuid not null references contractors(id) on delete cascade,
  invoice_id                  uuid not null references invoices(id) on delete cascade,
  method                      text not null check (method in ('bank', 'card', 'manual')),
  amount_cents                bigint not null check (amount_cents > 0),
  status                      text not null check (status in ('processing', 'succeeded', 'failed')),
  manual_note                 text,
  stripe_checkout_session_id  text unique,
  stripe_payment_intent_id    text unique,
  received_at                 timestamptz,
  refunded_cents              bigint not null default 0,
  disputed_at                 timestamptz,
  created_at                  timestamptz not null default now()
);
create index payments_invoice_idx on payments (invoice_id);

create table messages (
  id                   uuid primary key default gen_random_uuid(),
  contractor_id        uuid references contractors(id) on delete cascade,
  invoice_id           uuid references invoices(id) on delete cascade,
  channel              text not null check (channel in ('email', 'text')),
  recipient            text not null,
  kind                 text not null check (kind in ('invoice', 'reminder', 'receipt', 'owner_notice', 'sign_in')),
  subject              text,
  body_html            text,
  provider_message_id  text,
  status               text not null,
  sent_at              timestamptz not null default now()
);
create index messages_invoice_idx on messages (invoice_id, kind);

create table webhook_events (
  id            uuid primary key default gen_random_uuid(),
  provider      text not null,
  event_id      text not null,
  event_type    text not null,
  received_at   timestamptz not null default now(),
  processed_at  timestamptz,
  unique (provider, event_id)
);

-- Row-level security: tenant role sees only rows for app.contractor_id.
alter table contractors   enable row level security;
alter table users         enable row level security;
alter table customers     enable row level security;
alter table invoices      enable row level security;
alter table invoice_items enable row level security;
alter table payments      enable row level security;
alter table messages      enable row level security;

create policy tenant_contractor on contractors for all to portal_tenant
  using (id = app_contractor_id()) with check (id = app_contractor_id());
create policy tenant_users on users for all to portal_tenant
  using (contractor_id = app_contractor_id()) with check (contractor_id = app_contractor_id());
create policy tenant_customers on customers for all to portal_tenant
  using (contractor_id = app_contractor_id()) with check (contractor_id = app_contractor_id());
create policy tenant_invoices on invoices for all to portal_tenant
  using (contractor_id = app_contractor_id()) with check (contractor_id = app_contractor_id());
create policy tenant_invoice_items on invoice_items for all to portal_tenant
  using (contractor_id = app_contractor_id()) with check (contractor_id = app_contractor_id());
create policy tenant_payments on payments for all to portal_tenant
  using (contractor_id = app_contractor_id()) with check (contractor_id = app_contractor_id());
create policy tenant_messages on messages for all to portal_tenant
  using (contractor_id = app_contractor_id()) with check (contractor_id = app_contractor_id());

grant usage on schema public to portal_tenant;
grant select, insert, update, delete on customers, invoices, invoice_items, payments, messages to portal_tenant;
grant select on users to portal_tenant;
grant select on contractors to portal_tenant;
-- Column-level: a tenant can change its own invoice defaults and bump its invoice
-- counter, but never its Stripe account, status or other platform-managed fields.
grant update (invoice_defaults, next_invoice_number) on contractors to portal_tenant;
-- Tenants never touch sign-in tokens or webhook bookkeeping.
