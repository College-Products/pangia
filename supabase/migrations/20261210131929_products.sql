-- Products (the Products tab). Ids are kept from the Sheet (for example p-32c), because the
-- shipments log and rental moves refer to products by id.
-- Aliases are the other names a product goes by in orders and notes, for example "3.2 cb".

create table public.products (
  id text primary key check (id ~ '^[A-Za-z0-9-]{2,64}$'),
  name text not null check (char_length(name) between 2 and 80),
  -- Lowercase letters and digits only, so two products can't share a name.
  name_key text not null unique,
  category text not null default 'Other'
    check (category in ('Combo', 'Fridge', 'Microwave', 'Loft', 'Bed', 'Safe', 'Parts', 'Other')),
  aliases text[] not null default '{}',
  active boolean not null default true,
  notes text check (char_length(notes) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
create trigger products_touch before update on public.products
  for each row execute function app_private.touch_updated_at();

alter table public.products enable row level security;

create policy "products: inventory reads" on public.products for select to authenticated
  using ((select app_private.has_cap('inventory')));
create policy "products: editors insert" on public.products for insert to authenticated
  with check ((select app_private.has_cap('inventory.edit')));
create policy "products: editors update" on public.products for update to authenticated
  using ((select app_private.has_cap('inventory.edit')))
  with check ((select app_private.has_cap('inventory.edit')));

-- No deletes: a product is marked inactive, because old shipments still point to it.
grant select, insert, update on public.products to authenticated;
revoke all on public.products from anon;
