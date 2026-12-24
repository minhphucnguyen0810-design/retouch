-- Lưu người vào link app: mỗi máy (trình duyệt) một dòng, vào lại chỉ cập nhật giờ.
-- Bảng nằm trong schema riêng, không mở ra API. Bên ngoài chỉ gọi được hai hàm ở cuối file.
create schema if not exists visits_private;
revoke all on schema visits_private from public;

create table if not exists visits_private.visitors (
  id uuid primary key,
  name text,
  device text not null default '',
  first_in timestamptz not null default now(),
  last_in timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  is_out boolean not null default false,
  visits integer not null default 1
);
alter table visits_private.visitors enable row level security;

-- Chỉ lưu mã băm của khóa xem danh sách. Khóa thật không nằm trong repo.
create table if not exists visits_private.owner_key (
  only_row boolean primary key default true check (only_row),
  key_hash bytea not null
);
alter table visits_private.owner_key enable row level security;

-- App gọi hàm này lúc mở, mỗi phút khi đang mở, và lúc rời đi (p_out = true).
create or replace function public.visit_ping(p_id uuid, p_device text default '', p_out boolean default false, p_name text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_device text := left(coalesce(p_device, ''), 60);
  v_name text := nullif(left(btrim(coalesce(p_name, '')), 40), '');
begin
  if p_id is null then return; end if;
  update visits_private.visitors v set
    name = coalesce(v_name, v.name),
    device = case when v_device = '' then v.device else v_device end,
    -- vắng quá 5 phút rồi quay lại thì tính là một lần vào mới
    visits = v.visits + (case when not p_out and v.last_seen < now() - interval '5 minutes' then 1 else 0 end),
    last_in = case when not p_out and v.last_seen < now() - interval '5 minutes' then now() else v.last_in end,
    last_seen = now(),
    is_out = p_out
  where v.id = p_id;
  if found or p_out then return; end if;
  -- chặn việc bơm dữ liệu rác làm đầy bộ nhớ
  if (select count(*) from visits_private.visitors) >= 20000 then return; end if;
  insert into visits_private.visitors (id, name, device) values (p_id, v_name, v_device)
  on conflict (id) do nothing;
end $$;

-- Trang xem danh sách gọi hàm này. Sai khóa thì báo lỗi, không trả dòng nào.
create or replace function public.visit_list(p_key text)
returns table (id uuid, name text, device text, first_in timestamptz, last_in timestamptz, last_seen timestamptz, online boolean, visits integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from visits_private.owner_key k where k.key_hash = sha256(convert_to(coalesce(p_key, ''), 'UTF8'))) then
    raise exception 'wrong key' using errcode = '42501';
  end if;
  return query
    select v.id, v.name, v.device, v.first_in, v.last_in, v.last_seen,
           (not v.is_out and v.last_seen > now() - interval '150 seconds'), v.visits
    from visits_private.visitors v order by v.last_seen desc limit 1000;
end $$;

revoke all on function public.visit_ping(uuid, text, boolean, text) from public;
revoke all on function public.visit_list(text) from public;
grant execute on function public.visit_ping(uuid, text, boolean, text) to anon;
grant execute on function public.visit_list(text) to anon;
