-- =========================================================
-- 名刺管理アプリ DB定義
-- Supabase の SQL Editor に貼り付けて、まとめて実行してください。
-- 最後の行のメールアドレスだけ、自分のものに書き換えてください。
-- =========================================================

-- ログインを許可するユーザー
create table if not exists public.allowed_users (
  email text primary key
);

-- 名刺
create table if not exists public.cards (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null default gen_random_uuid(),   -- 同一人物の名刺をまとめるID
  duplicate_candidate_id uuid references public.cards(id) on delete set null, -- 「同じ人かも？」の候補

  name text not null default '',
  name_kana text not null default '',
  name_kana_estimated boolean not null default false,  -- ふりがなが推定か
  name_romaji text not null default '',
  company text not null default '',
  department text not null default '',
  title text not null default '',

  -- [{ "type": "tel"|"fax"|"mobile"|"other", "number": "06-6453-2301", "label": "大阪オフィス" }]
  phones jsonb not null default '[]'::jsonb,
  emails text[] not null default '{}',
  urls text[] not null default '{}',
  -- [{ "label": "大阪オフィス", "postal_code": "553-0001", "address": "大阪府大阪市..." }]
  addresses jsonb not null default '[]'::jsonb,

  back_text text not null default '',     -- 裏面やその他の情報
  memo text not null default '',
  exchanged_on date not null default current_date, -- 交換日（初期値はスキャン日）

  needs_review boolean not null default false,
  review_reason text not null default '',

  source text not null default 'scan' check (source in ('scan', 'csv', 'manual')),
  drive_file_id text unique,              -- 取り込み元のGoogleドライブのファイルID
  front_path text,                        -- Storage上のパス
  back_path text,
  thumb_path text,
  pdf_path text,
  raw_ocr jsonb,                          -- AIの読み取り結果（原本）

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists cards_person_id_idx on public.cards(person_id);
create index if not exists cards_exchanged_on_idx on public.cards(exchanged_on desc);

-- 取り込みログ
create table if not exists public.import_logs (
  id uuid primary key default gen_random_uuid(),
  drive_file_id text not null,
  file_name text not null default '',
  status text not null check (status in ('processing', 'success', 'error')),
  error_message text not null default '',
  card_id uuid references public.cards(id) on delete set null,
  dismissed boolean not null default false,   -- 通知から消したか
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists import_logs_created_at_idx on public.import_logs(created_at desc);
create index if not exists import_logs_drive_file_id_idx on public.import_logs(drive_file_id);

-- updated_at の自動更新
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists cards_updated_at on public.cards;
create trigger cards_updated_at before update on public.cards
  for each row execute function public.set_updated_at();

drop trigger if exists import_logs_updated_at on public.import_logs;
create trigger import_logs_updated_at before update on public.import_logs
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------
-- アクセス制御（許可したメールアドレスのユーザーだけが読み書きできる）
-- ---------------------------------------------------------
create or replace function public.is_allowed() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.allowed_users
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

alter table public.allowed_users enable row level security;
alter table public.cards enable row level security;
alter table public.import_logs enable row level security;

drop policy if exists "allowed users manage cards" on public.cards;
create policy "allowed users manage cards" on public.cards
  for all to authenticated using (public.is_allowed()) with check (public.is_allowed());

drop policy if exists "allowed users manage import_logs" on public.import_logs;
create policy "allowed users manage import_logs" on public.import_logs
  for all to authenticated using (public.is_allowed()) with check (public.is_allowed());

drop policy if exists "allowed users read allowed_users" on public.allowed_users;
create policy "allowed users read allowed_users" on public.allowed_users
  for select to authenticated using (public.is_allowed());

-- ---------------------------------------------------------
-- Storage（名刺画像・PDF。非公開バケット）
-- ---------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('cards', 'cards', false)
on conflict (id) do nothing;

drop policy if exists "allowed users read card files" on storage.objects;
create policy "allowed users read card files" on storage.objects
  for select to authenticated using (bucket_id = 'cards' and public.is_allowed());

drop policy if exists "allowed users delete card files" on storage.objects;
create policy "allowed users delete card files" on storage.objects
  for delete to authenticated using (bucket_id = 'cards' and public.is_allowed());

-- ---------------------------------------------------------
-- ★ ここを自分のGoogleアカウントのメールアドレスに書き換えてください
-- ---------------------------------------------------------
insert into public.allowed_users (email) values ('your-address@gmail.com')
on conflict do nothing;
