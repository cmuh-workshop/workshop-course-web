/* 階段二（12/12）：承辦人通知與取消復原
   - reg_events：學員自行取消、回無法出席、候補轉正等異動，總控台首頁顯示「報名異動」讓承辦人第一時間知道
   - 承辦人取消後 10 分鐘內可復原：恢復原狀態；因這次取消而轉正的人，若轉正信還沒寄出就退回候補第一位
   - 學員自行取消也套用 48 小時遞補規則 */

create table if not exists public.reg_events (
  id         bigserial primary key,
  course_id  text not null,
  reg_id     text,
  kind       text not null,     -- self_cancel／pre_no_cancel／pre_no／promoted／admin_cancel
  actor      text not null default '',
  data       jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  seen_at    timestamptz,
  undone_at  timestamptz
);
alter table public.reg_events enable row level security;
create index if not exists reg_events_unseen on public.reg_events (created_at desc) where seen_at is null;
create index if not exists reg_events_reg on public.reg_events (reg_id, created_at desc);

-- 學員端與系統造成的異動才記為「待看」；承辦人自己在總控台做的不另外通知
create or replace function public.reg_events_on_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_admin text := nullif(auth.jwt() ->> 'email', ''); v_kind text;
begin
  if new.status is not distinct from old.status then return new; end if;
  if old.status = 'waitlisted' and new.status = 'registered' then v_kind := 'promoted';
  elsif new.status = 'cancelled' and v_admin is null then
    v_kind := case when coalesce(new.cancel_reason, '') like '%無法出席%' then 'pre_no_cancel' else 'self_cancel' end;
  end if;
  if v_kind is null then return new; end if;
  insert into public.reg_events (course_id, reg_id, kind, actor, data, seen_at)
  values (new.course_id, new.reg_id, v_kind, coalesce(v_admin, ''),
          jsonb_build_object('prev', old.status, 'reason', new.cancel_reason, 'by_admin', v_admin is not null),
          case when v_kind = 'promoted' and v_admin is not null then now() end);
  return new;
end $$;
drop trigger if exists registrations_events on public.registrations;
create trigger registrations_events after update of status on public.registrations
  for each row execute function public.reg_events_on_change();

-- 回無法出席但沒有自動取消（課程關閉了自動取消）：通知承辦人處理
create or replace function public.reg_events_on_pre() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.will_attend is false and (tg_op = 'INSERT' or old.will_attend is distinct from false)
     and exists (select 1 from public.registrations r where r.reg_id = new.reg_id and r.status = 'registered') then
    insert into public.reg_events (course_id, reg_id, kind) values (new.course_id, new.reg_id, 'pre_no');
  end if;
  return new;
end $$;
drop trigger if exists pre_confirms_events on public.pre_confirms;
create trigger pre_confirms_events after insert or update of will_attend on public.pre_confirms
  for each row execute function public.reg_events_on_pre();

create or replace function public.admin_cancel_registration(p_reg text, p_reason text, p_promote boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_r public.registrations%rowtype; v_promo text; v_first timestamptz; v_go boolean;
begin
  perform public.admin_require();
  select * into v_r from public.registrations where reg_id = p_reg;
  if not found then return jsonb_build_object('ok', false, 'message', '找不到這筆報名'); end if;
  if v_r.status = 'cancelled' then return jsonb_build_object('ok', false, 'message', '這筆報名已經取消'); end if;
  perform 1 from public.courses where course_id = v_r.course_id for update;
  update public.registrations set status = 'cancelled', cancelled_at = now(),
         cancel_reason = left(coalesce(nullif(p_reason, ''), '承辦人取消'), 200)
   where reg_id = p_reg;
  v_first := public.wcp_first_start(v_r.course_id);
  v_go := v_r.status in ('registered', 'pending')
          and (v_first is null or now() < v_first)
          and case when p_promote is null then (v_first is null or now() < v_first - interval '48 hours') else p_promote end;
  if v_go then v_promo := public.wcp_promote_next(v_r.course_id, v_r.job_category); end if;
  -- 記下這次取消（10 分鐘內可復原）：原狀態、遞補了誰
  insert into public.reg_events (course_id, reg_id, kind, actor, data, seen_at)
  values (v_r.course_id, p_reg, 'admin_cancel', coalesce(auth.jwt() ->> 'email', ''),
          jsonb_build_object('prev', v_r.status, 'wno', v_r.waitlist_no, 'promoted', v_promo), now());
  return jsonb_build_object('ok', true, 'promoted_reg_id', v_promo, 'promote_skipped', v_r.status in ('registered', 'pending') and not v_go);
end $$;

create or replace function public.wcp_cancel(p_emp text, p_reg text, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_r     public.registrations%rowtype;
  v_promo text;
begin
  select * into v_r from public.registrations where reg_id = p_reg and emp_id = public.wcp_norm_emp(p_emp);
  if not found then return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '找不到這筆報名'); end if;
  if v_r.status = 'cancelled' then return jsonb_build_object('ok', false, 'code', 'ALREADY', 'message', '這筆報名已經取消'); end if;
  perform 1 from public.courses where course_id = v_r.course_id for update;
  if exists (select 1 from public.sessions where course_id = v_r.course_id and date is not null and date < (now() at time zone 'Asia/Taipei')::date) then
    return jsonb_build_object('ok', false, 'code', 'STARTED', 'message', '課程已開始，請聯絡承辦人取消');
  end if;
  update public.registrations set status = 'cancelled', cancelled_at = now(), cancel_reason = left(coalesce(p_reason, ''), 200)
   where reg_id = p_reg;
  -- 開課前 48 小時內不自動遞補（承辦人首頁會出現「有空位可遞補」）
  if v_r.status in ('registered', 'pending')
     and now() < coalesce(public.wcp_first_start(v_r.course_id) - interval '48 hours', 'infinity'::timestamptz) then
    v_promo := public.wcp_promote_next(v_r.course_id, v_r.job_category);
  end if;
  return jsonb_build_object('ok', true, 'promoted_reg_id', v_promo);
end $$;

create or replace function public.admin_events_feed() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return jsonb_build_object(
    'unseen', (select count(*) from public.reg_events where seen_at is null),
    'items', coalesce((select jsonb_agg(x order by x ->> 'at' desc) from (
      select jsonb_build_object('id', ev.id, 'kind', ev.kind, 'at', public.wcp_tp(ev.created_at), 'course_id', ev.course_id,
               'title', c.title, 'name', r.name, 'status', r.status, 'reason', ev.data ->> 'reason',
               'first_txt', public.wcp_md_dow(public.wcp_first_start(ev.course_id))) x
        from public.reg_events ev
        left join public.courses c on c.course_id = ev.course_id
        left join public.registrations r on r.reg_id = ev.reg_id
       where ev.seen_at is null order by ev.created_at desc limit 50) q), '[]'::jsonb));
end $$;

create or replace function public.admin_events_seen(p_ids bigint[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  perform public.admin_require();
  update public.reg_events set seen_at = now() where seen_at is null and (p_ids is null or id = any (p_ids));
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'seen', v_n);
end $$;

-- 承辦人取消後 10 分鐘內復原
create or replace function public.admin_undo_cancel(p_reg text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ev public.reg_events%rowtype; r public.registrations%rowtype; v_p text; v_prev text; v_wno int;
  v_back boolean := false; v_kept boolean := false; v_mail_sent boolean := false;
begin
  perform public.admin_require();
  select * into ev from public.reg_events where reg_id = p_reg and kind = 'admin_cancel' and undone_at is null
   order by created_at desc limit 1;
  if not found then raise exception '找不到可以復原的取消紀錄'; end if;
  if now() > ev.created_at + interval '10 minutes' then raise exception '已超過 10 分鐘，不能復原；需要的話請用「手動新增」把這位學員加回來'; end if;
  select * into r from public.registrations where reg_id = p_reg for update;
  if r.status <> 'cancelled' then raise exception '這筆報名目前不是取消狀態'; end if;
  if now() >= coalesce(public.wcp_first_start(r.course_id), 'infinity'::timestamptz) then raise exception '課程已經開始，不能復原'; end if;
  perform 1 from public.courses where course_id = r.course_id for update;
  perform set_config('wcp.no_mail', '1', true);
  -- 取消信還沒寄出就不寄
  update public.mail_queue set status = 'skipped' where reg_id = p_reg and kind = 'cancelled' and status in ('queued', 'held') and created_at >= ev.created_at;
  v_mail_sent := exists (select 1 from public.mail_queue where reg_id = p_reg and kind = 'cancelled' and status in ('sent', 'sending') and created_at >= ev.created_at);
  -- 因這次取消而轉正的人：轉正信還沒寄出就退回候補第一位，已寄出就保留（會超收）
  v_p := ev.data ->> 'promoted';
  if v_p is not null and exists (select 1 from public.registrations where reg_id = v_p and status = 'registered') then
    if exists (select 1 from public.mail_queue where reg_id = v_p and kind = 'promoted' and status in ('sent', 'sending') and created_at >= ev.created_at) then
      v_kept := true;
    else
      update public.mail_queue set status = 'skipped' where reg_id = v_p and kind = 'promoted' and status in ('queued', 'held') and created_at >= ev.created_at;
      select coalesce(min(waitlist_no), 1) into v_wno from public.registrations where course_id = r.course_id and status = 'waitlisted';
      update public.registrations set waitlist_no = waitlist_no + 1 where course_id = r.course_id and status = 'waitlisted' and waitlist_no >= v_wno;
      update public.registrations set status = 'waitlisted', waitlist_no = v_wno where reg_id = v_p;
      v_back := true;
    end if;
  end if;
  v_prev := coalesce(ev.data ->> 'prev', 'registered');
  update public.registrations set status = v_prev, cancelled_at = null, cancel_reason = '',
         waitlist_no = case when v_prev = 'waitlisted' then (ev.data ->> 'wno')::int else null end
   where reg_id = p_reg;
  perform set_config('wcp.no_mail', '', true);
  update public.reg_events set undone_at = now() where id = ev.id;
  -- 復原造成的轉正／取消異動不再通知
  update public.reg_events set seen_at = now() where seen_at is null and reg_id in (p_reg, v_p) and created_at >= ev.created_at;
  insert into public.audit_log (actor, action, table_name, record_id, after)
  values (coalesce(auth.jwt() ->> 'email', ''), 'registration.undo_cancel', 'registrations', p_reg,
          jsonb_build_object('restored', v_prev, 'promoted_back', v_back, 'promoted_kept', v_kept));
  return jsonb_build_object('ok', true, 'name', r.name, 'restored', v_prev, 'promoted_name', (select name from public.registrations where reg_id = v_p),
                            'promoted_back', v_back, 'promoted_kept', v_kept, 'cancel_mail_sent', v_mail_sent);
end $$;

revoke all on function public.admin_events_feed(), public.admin_events_seen(bigint[]), public.admin_undo_cancel(text) from public, anon;
grant execute on function public.admin_events_feed(), public.admin_events_seen(bigint[]), public.admin_undo_cancel(text) to authenticated;

/* ---------- 每天早上的「報名異動摘要」信（寄給承辦人，前一天沒有異動就不寄） ---------- */
create or replace function public.mail_daily_digest() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_from timestamptz; v_rows jsonb; v_n int := 0; a record;
begin
  select coalesce((value ->> 'at')::timestamptz, now() - interval '1 day') into v_from from public.app_settings where key = 'digest_last_at';
  v_from := coalesce(v_from, now() - interval '1 day');
  select coalesce(jsonb_agg(jsonb_build_object('at', to_char(ev.created_at at time zone 'Asia/Taipei', 'MM/DD HH24:MI'), 'kind', ev.kind,
           'title', c.title, 'name', r.name, 'first', public.wcp_md_dow(public.wcp_first_start(ev.course_id)), 'reason', ev.data ->> 'reason')
           order by c.title, ev.created_at), '[]'::jsonb)
    into v_rows
    from public.reg_events ev left join public.courses c on c.course_id = ev.course_id left join public.registrations r on r.reg_id = ev.reg_id
   where ev.created_at >= v_from and ev.created_at <= now() and ev.kind in ('self_cancel', 'pre_no_cancel', 'pre_no', 'promoted') and ev.undone_at is null;
  insert into public.app_settings (key, value, updated_at) values ('digest_last_at', jsonb_build_object('at', now() + interval '1 microsecond'), now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  if jsonb_array_length(v_rows) = 0 then return jsonb_build_object('sent', 0); end if;
  for a in select email from public.admins where active loop
    perform public.mail_enqueue('alert', null, '', a.email, '承辦人',
      jsonb_build_object('digest', v_rows, 'title', '報名異動摘要', 'at', public.wcp_tp(now()),
                         'vac', public.wcp_digest_vacancies()), 'digest');
    v_n := v_n + 1;
  end loop;
  return jsonb_build_object('sent', v_n, 'rows', jsonb_array_length(v_rows));
end $$;

-- 摘要信附上「開課前 48 小時內有空位可遞補」的課
create or replace function public.wcp_digest_vacancies() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('title', c.title, 'n', (public.wcp_vacancy(c) ->> 'n')::int, 'first', public.wcp_md_dow(public.wcp_first_start(c.course_id)))), '[]'::jsonb)
    from public.courses c
   where c.status not in ('draft', 'cancelled') and now() < public.wcp_first_start(c.course_id)
     and exists (select 1 from public.registrations r where r.course_id = c.course_id and r.status = 'waitlisted')
     and (public.wcp_vacancy(c) ->> 'n')::int > 0 $$;
revoke all on function public.mail_daily_digest(), public.wcp_digest_vacancies() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('wcp-mail-digest', '43 0 * * *', 'select public.mail_daily_digest()');  -- 台灣時間 08:43
  end if;
end $$;
