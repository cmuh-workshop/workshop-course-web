select pg_get_functiondef('public.pre_submit(text,text,text,jsonb)'::regprocedure) ~ 'wcp_cancel_req_send' as pre_submit_ok,
       pg_get_functiondef('public.pre_form(text,text,text)'::regprocedure) ~ 'cancel_req' as pre_form_ok;
select course_id, public.wcp_cancel_mode(audience_rule) as mode, to_char(public.wcp_cancel_deadline(course_id) at time zone 'Asia/Taipei','MM/DD HH24:MI') as deadline
from public.courses where coalesce(preconfirm_on, false) and status in ('open','closed','running');
