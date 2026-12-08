/* 講師資訊：講師課前確認、講義（上傳檔案或貼連結）、講師專屬頁、課後回饋與回覆、感謝信
   - 講師用專屬連結（lecturer.html?cid=課程&key=講師金鑰）進入，不需登入；看不到學員個人資料，只有人數與分布
   - 檔案存在 Storage 的 materials 資料夾（公開讀取）；上傳前先取一次性上傳碼（30 分鐘內有效） */

create table public.app_settings (key text primary key, value jsonb not null, updated_at timestamptz not null default now());
alter table public.app_settings enable row level security;
insert into public.app_settings (key, value) values ('lecturer_prep_questions', '[{"id":"g_prep","section":"一、課程內容與學員準備","type":"text","text":"希望學員上課前具備哪些基礎，或先完成哪些準備？","req":false,"help":"例如：先閱讀指定文章、先看線上影片。沒有請填「無」。"},{"id":"g_device","section":"一、課程內容與學員準備","type":"multi","text":"學員是否需要自備設備？（可複選）","req":true,"opts":["筆記型電腦","平板或手機","不需要自備設備"],"other":true},{"id":"g_software","section":"一、課程內容與學員準備","type":"text","text":"需要學員事先安裝或註冊的軟體、帳號","req":false,"help":"例如：ChatGPT、Google 帳號。院內電腦可能無法安裝軟體，請一併說明。沒有請填「無」。"},{"id":"g_bring","section":"一、課程內容與學員準備","type":"single","text":"是否請學員帶自己的工作案例或資料來上課？","req":true,"opts":["是，請學員帶來","否，課堂使用講師提供的範例"]},{"id":"g_bring_1","section":"一、課程內容與學員準備","type":"text","text":"請說明學員要帶的資料格式與注意事項","req":false,"help":"上一題選「是」時填寫。請提醒學員資料須去識別化，不可含病人個資。"},{"id":"g_pc","section":"二、場地與設備","type":"single","text":"投影時使用哪一台電腦？","req":true,"opts":["講師自備電腦","使用院方電腦"]},{"id":"g_port","section":"二、場地與設備","type":"multi","text":"講師電腦的投影接頭（可複選）","req":false,"opts":["HDMI","USB Type-C","講師會自備轉接頭"],"other":true,"help":"使用講師自備電腦時填寫。"},{"id":"g_equip","section":"二、場地與設備","type":"multi","text":"需要院方準備的設備（可複選）","req":false,"opts":["麥克風","簡報筆","第二螢幕／延伸螢幕","白板與白板筆","講桌延長線","網路（Wi-Fi 帳號）"]},{"id":"g_equip_1","section":"二、場地與設備","type":"text","text":"其他需要院方準備的設備或教材","req":false,"help":"上方沒有列出的請填在這裡，沒有可免填。"},{"id":"g_seat","section":"二、場地與設備","type":"single","text":"座位安排方式","req":true,"opts":["分組","教室型（面向講台）","皆可"],"other":true},{"id":"g_seat_1","section":"二、場地與設備","type":"text","text":"分組的話，幾人一組？","req":false,"help":"座位選「分組」時填寫，例如：4 人一組。"},{"id":"g_rec","section":"三、錄影與講義授權","type":"single","text":"課程可以錄影嗎？","req":true,"opts":["可以全程錄製","可以部分錄製","不同意錄製"]},{"id":"g_rec_1","section":"三、錄影與講義授權","type":"multi","text":"可錄製的範圍（可複選）","req":false,"opts":["簡報畫面","講師聲音","講師本人影像","實作操作畫面"],"help":"同意錄製時填寫。"},{"id":"g_rec_2","section":"三、錄影與講義授權","type":"text","text":"有沒有哪些段落需要暫停錄製？","req":false,"help":"例如：示範登入個人帳號、顯示其他醫院資料的畫面。沒有請填「無」。"},{"id":"g_rec_use","section":"三、錄影與講義授權","type":"multi","text":"錄影（音）檔可用於哪些用途？（可複選）","req":false,"opts":["僅供院內存檔，不公開","上傳院內教學平台，供本院同仁觀看","提供給無法到場的報名學員補課","作為後續線上課程教材"],"help":"同意錄製時填寫。"},{"id":"g_slides","section":"三、錄影與講義授權","type":"single","text":"是否同意提供簡報檔或講義？","req":true,"opts":["同意提供簡報檔，並可影印講義給學員","僅同意影印講義，不提供簡報原始檔","不提供"]},{"id":"g_slides_1","section":"三、錄影與講義授權","type":"text","text":"簡報或講義預計於哪一天前提供？","req":false,"help":"方便院方印製或上傳平台。"},{"id":"g_mask","section":"三、錄影與講義授權","type":"single","text":"簡報或錄影內容中，是否有需要遮蔽或剪除的畫面？","req":true,"opts":["沒有","有，需要遮蔽或剪除"]},{"id":"g_mask_1","section":"三、錄影與講義授權","type":"text","text":"請說明需要遮蔽或剪除的內容","req":false,"help":"上一題選「有」時填寫。"},{"id":"g_lecturers","section":"四、講師行程與接待","type":"single","text":"當天到場授課的講師共幾位（含您本人）？","req":true,"opts":["1 位（僅本人）","2 位","3 位"],"other":true},{"id":"g_lecturers_1","section":"四、講師行程與接待","type":"text","text":"其他到場講師的姓名與職稱","req":false,"help":"上一題選 2 位以上時填寫，例如：王小明 主治醫師。"},{"id":"g_assist","section":"四、講師行程與接待","type":"single","text":"有助教或工作人員隨行嗎？共幾位？","req":true,"opts":["沒有","1 位","2 位","3 位"],"other":true,"help":"講師以外協助操作、發放教材的人員。"},{"id":"g_transport","section":"四、講師行程與接待","type":"single","text":"當天的交通方式","req":true,"opts":["開車","高鐵","台鐵","計程車或他人接送"],"other":true},{"id":"g_car","section":"四、講師行程與接待","type":"text","text":"車牌號碼（院方代為登記停車）","req":false,"help":"交通方式選「開車」時填寫，例如：ABC-1234；多輛車請全部列出。"},{"id":"g_station","section":"四、講師行程與接待","type":"text","text":"預計抵達車站的班次或時間","req":false,"help":"搭乘高鐵、台鐵時填寫，例如：高鐵台中站 07:20 抵達。"},{"id":"g_arrive","section":"四、講師行程與接待","type":"text","text":"預計幾點抵達上課地點？","req":true,"help":"有多個單元請分別註明，例如：第一單元 07:45、第二單元 08:00。"},{"id":"g_meal","section":"四、講師行程與接待","type":"single","text":"講師的餐點需求","req":true,"opts":["葷食","素食（蛋奶素）","素食（全素）","不需要"],"other":true,"help":"有飲食禁忌（例如不吃牛、過敏）請選「其他」說明。"},{"id":"g_meal_1","section":"四、講師行程與接待","type":"text","text":"其他講師、助教的餐點需求","req":false,"help":"例如：葷食 1 份、素食 1 份。不需要請填「無」。"},{"id":"g_drink","section":"四、講師行程與接待","type":"single","text":"需要為講師（及隨行人員）準備飲品嗎？","req":true,"opts":["需要，黑咖啡","需要，拿鐵","需要，茶","不需要"],"other":true},{"id":"g_note","section":"五、其他","type":"text","text":"其他想補充或提醒承辦人的事項","req":false}]'::jsonb) on conflict (key) do nothing;

create table public.lecturer_prep (
  course_id text not null references public.courses(course_id) on delete cascade,
  lecturer_id text not null references public.lecturers(lecturer_id) on delete cascade,
  answers jsonb not null default '{}'::jsonb, submitted_at timestamptz not null default now(),
  primary key (course_id, lecturer_id));
create table public.lecturer_replies (
  course_id text not null references public.courses(course_id) on delete cascade,
  lecturer_id text not null references public.lecturers(lecturer_id) on delete cascade,
  text text not null, submitted_at timestamptz not null default now(),
  primary key (course_id, lecturer_id));
create table public.materials (
  material_id text primary key,
  course_id text not null references public.courses(course_id) on delete cascade,
  session_id text not null references public.sessions(session_id) on delete cascade,
  title text not null, url text not null default '', storage_path text not null default '',
  kind text not null default 'file' check (kind in ('file', 'link', 'video')),
  visible_phase text not null default 'before' check (visible_phase in ('before', 'after')),
  uploaded_by text not null default '', uploaded_at timestamptz not null default now());
create index materials_course on public.materials (course_id);
create table public.material_tickets (
  ticket text primary key, course_id text not null, lecturer_id text not null default '',
  created_at timestamptz not null default now(), used_at timestamptz);
alter table public.lecturer_prep enable row level security;
alter table public.lecturer_replies enable row level security;
alter table public.materials enable row level security;
alter table public.material_tickets enable row level security;

-- 一鍵成真課程：沿用舊系統的講師課前確認題目（一鍵成真版＋交通題）
update public.courses set prep_questions = '[{"id":"q2","section":"一、學員課前準備","type":"multi","text":"第一單元（11/13）：學員在自己筆電需要安裝哪些 AI 工具？（可複選）","req":true,"opts":["ChatGPT","Claude","Gemini","Microsoft Copilot"],"other":true},{"id":"q3","section":"一、學員課前準備","type":"single","text":"上述 AI 工具使用免費版即可，還是需要付費方案？","req":true,"opts":["免費版即可","建議付費版，免費版也能上課","必須付費版"],"other":true},{"id":"q6","section":"一、學員課前準備","type":"single","text":"是否請學員帶一個自己的工作需求或範例資料來上課？","req":true,"opts":["是，請學員帶來","否，課堂統一使用講師提供的範例"],"help":"課程會把工作需求轉化成網頁工具與儀表板。"},{"id":"q6_1","section":"一、學員課前準備","type":"text","text":"請說明學員要帶的資料格式與注意事項","req":false,"help":"例如：Excel 報表、去識別化的資料。請勿使用含病人個資的資料。"},{"id":"q4","section":"一、學員課前準備","type":"single","text":"第二單元（12/18）Apps Script 實作，學員應使用哪一種 Google 帳號？","req":true,"opts":["請統一使用個人 Gmail","個人 Gmail 或學校／機構帳號皆可"],"other":true,"help":"學校／機構帳號可能被管理員停用 Apps Script 或外部連線功能。"},{"id":"q7a","section":"一、學員課前準備","type":"multi","text":"「Apps Script 以及連接器」會串接哪些服務？（可複選）","req":true,"opts":["Google 試算表","Google 表單","Gmail","Google 日曆","Google 雲端硬碟","LINE","Make.com"],"other":true,"help":"方便院方提醒學員事先確認這些服務的帳號可以使用。"},{"id":"q8a","section":"一、學員課前準備","type":"single","text":"有 2 位學員只報名第二單元（沒有上第一單元），他們需要先做什麼準備嗎？","req":true,"opts":["可以直接參加，不需額外準備","建議先自學第一單元內容（請講師提供資料）","建議兩個單元都參加"],"other":true},{"id":"q9","section":"二、場地與設備","type":"single","text":"投影時使用哪一台電腦？","req":true,"opts":["講師自備電腦","使用院方電腦"]},{"id":"q9_1","section":"二、場地與設備","type":"multi","text":"講師電腦的投影接頭（可複選）","req":false,"opts":["HDMI","USB Type-C","講師會自備轉接頭"],"other":true,"help":"使用講師自備電腦時填寫。"},{"id":"q9_2","section":"二、場地與設備","type":"multi","text":"需要院方準備的設備（可複選）","req":false,"opts":["麥克風","簡報筆","第二螢幕／延伸螢幕","白板與白板筆","講桌延長線"]},{"id":"q9_3","section":"二、場地與設備","type":"text","text":"其他需要院方準備的設備","req":false,"help":"上方沒有列出的設備請填在這裡，沒有可免填。"},{"id":"q11","section":"二、場地與設備","type":"single","text":"座位安排方式","req":true,"opts":["分組","個人座位","皆可"],"other":true},{"id":"q11_1","section":"二、場地與設備","type":"text","text":"分組的話，幾人一組？","req":false,"help":"座位選「分組」時填寫，例如：4 人一組。"},{"id":"q14","section":"三、錄影與講義授權","type":"single","text":"現場課程可以全程錄製嗎？","req":true,"opts":["可以全程錄製","可以部分錄製","不同意錄製"]},{"id":"q14_1","section":"三、錄影與講義授權","type":"multi","text":"可錄製的範圍（可複選）","req":false,"opts":["簡報畫面","講師聲音","講師本人影像","實作操作畫面"],"help":"同意錄製時填寫。"},{"id":"q14_2","section":"三、錄影與講義授權","type":"text","text":"有沒有哪些段落需要暫停錄製？","req":false,"help":"例如：示範時登入個人帳號、顯示其他醫院資料的畫面。若無請填「無」。"},{"id":"q14_3","section":"三、錄影與講義授權","type":"single","text":"錄影由誰負責？","req":false,"opts":["院方負責錄影","講師自行錄製後提供檔案","皆可"]},{"id":"q15","section":"三、錄影與講義授權","type":"multi","text":"錄影（音）檔可用於哪些用途？（可複選）","req":false,"opts":["僅供院內存檔，不公開","上傳院內教學平台，供本院同仁觀看","作為本工作坊第三、四單元線上課程教材"]},{"id":"q15_1","section":"三、錄影與講義授權","type":"single","text":"已報名的學員若因時間無法到場，可以觀看錄影補課嗎？","req":false,"opts":["可以，提供錄影檔給無法到場的報名學員","可以，但僅限在院內教學平台觀看","不可以，錄影僅供存檔"]},{"id":"q16","section":"三、錄影與講義授權","type":"single","text":"是否同意提供演講檔案（簡報）及講義影印？","req":true,"opts":["同意提供簡報檔，並可影印講義給學員","僅同意影印講義，不提供簡報原始檔","不同意（資料涉及來源隱私）"]},{"id":"q16_1","section":"三、錄影與講義授權","type":"text","text":"講義或簡報預計於哪一天前提供？","req":false,"help":"方便院方印製或上傳平台。"},{"id":"q17","section":"三、錄影與講義授權","type":"single","text":"簡報或錄影內容中，是否有需要遮蔽或剪除的畫面？","req":true,"opts":["沒有","有，需要遮蔽或剪除"]},{"id":"q17_1","section":"三、錄影與講義授權","type":"text","text":"請說明需要遮蔽或剪除的內容","req":false,"help":"上一題選「有」時填寫，例如：其他醫院資料、個人帳號資訊。"},{"id":"q18","section":"三、錄影與講義授權","type":"text","text":"其他想補充或提醒承辦人的事項","req":false},{"id":"q20","section":"四、講師行程與接待","type":"single","text":"吳醫師會有助教隨行協助嗎？","req":true,"opts":["會，有助教隨行","不會，講師一人前來"]},{"id":"q20_1","section":"四、講師行程與接待","type":"single","text":"隨行助教人數","req":false,"opts":["1 位","2 位","3 位"],"other":true},{"id":"q21","section":"四、講師行程與接待","type":"single","text":"講師的餐點需求","req":true,"opts":["葷食","素食（蛋奶素）","素食（全素）"],"other":true,"help":"有飲食禁忌（例如不吃牛、過敏）請選「其他」說明。"},{"id":"q21_1","section":"四、講師行程與接待","type":"text","text":"助教的餐點需求","req":false,"help":"例如：葷食 1 份、素食 1 份。不需要請填「無」。"},{"id":"q22a","section":"四、講師行程與接待","type":"single","text":"第一單元（11/13）預計幾點抵達中國附醫教學部？","req":true,"opts":["07:00","07:15","07:30","07:45","08:00"],"other":true,"help":"課程 08:10 開始。"},{"id":"q22b","section":"四、講師行程與接待","type":"single","text":"第二單元（12/18）預計幾點抵達中國附醫教學部？","req":true,"opts":["07:00","07:15","07:30","07:45","08:00"],"other":true,"help":"課程 08:10 開始。"},{"id":"q23","section":"四、講師行程與接待","type":"single","text":"需要為講師（及助教）準備咖啡嗎？","req":true,"opts":["需要，黑咖啡","需要，拿鐵","不需要"],"other":true},{"id":"g_transport","section":"四、講師行程與接待","type":"single","text":"當天的交通方式","req":true,"opts":["開車","高鐵","台鐵","計程車或他人接送"],"other":true},{"id":"g_car","section":"四、講師行程與接待","type":"text","text":"車牌號碼（院方代為登記停車）","req":false,"help":"交通方式選「開車」時填寫，例如：ABC-1234；多輛車請全部列出。"},{"id":"g_station","section":"四、講師行程與接待","type":"text","text":"預計抵達車站的班次或時間","req":false,"help":"搭乘高鐵、台鐵時填寫，例如：高鐵台中站 07:20 抵達。"}]'::jsonb
 where title like '一鍵成真%' and (prep_questions is null or jsonb_typeof(prep_questions) <> 'array' or jsonb_array_length(prep_questions) = 0);

/* ---------- 共用 ---------- */
-- 依題目清理答案（與舊系統 PreconfirmService.cleanAnswers 相同）：只留題目有的 id；必填未填、選項不符、超過字數列為錯誤
create function public.wcp_clean_answers(p_qs jsonb, p_ans jsonb, p_req boolean) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare q jsonb; v jsonb; out jsonb := '{}'::jsonb; errs text[] := '{}'; t text; n numeric; a jsonb; okall boolean; others int; arr jsonb;
begin
  p_ans := coalesce(p_ans, '{}'::jsonb);
  for q in select * from jsonb_array_elements(coalesce(p_qs, '[]'::jsonb)) loop
    v := p_ans -> (q ->> 'id');
    if v is null or v = 'null'::jsonb or v = '""'::jsonb or v = '[]'::jsonb then
      if p_req and coalesce((q ->> 'req')::boolean, false) then errs := errs || ('請回答「' || (q ->> 'text') || '」'); end if;
      continue;
    end if;
    if q ->> 'type' = 'single' then
      t := v #>> '{}';
      if jsonb_typeof(v) = 'string' and ((q -> 'opts') ? t or (coalesce((q ->> 'other')::boolean, false) and t like '其他：%' and length(trim(substr(t, 4))) > 0)) then
        out := out || jsonb_build_object(q ->> 'id', case when t like '其他：%' and not (q -> 'opts') ? t then left('其他：' || trim(substr(t, 4)), 500) else t end);
      else errs := errs || ('「' || (q ->> 'text') || '」的答案不在選項中'); end if;
    elsif q ->> 'type' = 'multi' then
      arr := case when jsonb_typeof(v) = 'array' then v else jsonb_build_array(v) end; okall := true; others := 0;
      for a in select * from jsonb_array_elements(arr) loop
        t := a #>> '{}';
        if jsonb_typeof(a) <> 'string' then okall := false;
        elsif not (q -> 'opts') ? t then
          if coalesce((q ->> 'other')::boolean, false) and t like '其他：%' and length(trim(substr(t, 4))) > 0 then others := others + 1; else okall := false; end if;
        end if;
      end loop;
      if not okall or others > 1 then errs := errs || ('「' || (q ->> 'text') || '」的答案不在選項中');
      else out := out || jsonb_build_object(q ->> 'id', (select jsonb_agg(case when (q -> 'opts') ? (x #>> '{}') then x else to_jsonb(left('其他：' || trim(substr(x #>> '{}', 4)), 500)) end) from jsonb_array_elements(arr) x));
      end if;
    elsif q ->> 'type' = 'scale' then
      begin n := (v #>> '{}')::numeric; exception when others then n := null; end;
      if n is null or n < 1 or n > 5 or n <> floor(n) then errs := errs || ('「' || (q ->> 'text') || '」請選 1 到 5');
      else out := out || jsonb_build_object(q ->> 'id', n::int); end if;
    else
      t := v #>> '{}';
      if length(t) > 500 then errs := errs || ('「' || (q ->> 'text') || '」最多 500 字');
      else out := out || jsonb_build_object(q ->> 'id', trim(t)); end if;
    end if;
  end loop;
  return jsonb_build_object('answers', out, 'errs', to_jsonb(errs));
end $$;

-- 講師課前確認題目：講師專屬 → 課程共用 → 預設範本
create function public.wcp_prep_qs(p_course text, p_lid text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select c.prep_questions_by -> p_lid from public.courses c where c.course_id = p_course and p_lid is not null and p_lid <> ''
        and jsonb_typeof(c.prep_questions_by -> p_lid) = 'array' and jsonb_array_length(c.prep_questions_by -> p_lid) > 0),
    (select c.prep_questions from public.courses c where c.course_id = p_course and jsonb_typeof(c.prep_questions) = 'array' and jsonb_array_length(c.prep_questions) > 0),
    (select value from public.app_settings where key = 'lecturer_prep_questions'), '[]'::jsonb) $$;

-- 這門課的講師（依第一次出現的單元排序），附授課單元
create function public.wcp_course_lecs(p_course text) returns table (lecturer_id text, ord bigint, seqs jsonb, units jsonb)
language sql stable security definer set search_path = '' as $$
  with x as (
    select ids.id, s.seq, row_number() over (order by s.seq, ids.n) as rn,
           case when (select count(*) from public.sessions z where z.course_id = p_course) > 1 then '第 ' || s.seq || ' 單元' else '全程' end as unit
      from public.sessions s cross join lateral jsonb_array_elements_text(s.lecturer_ids) with ordinality as ids(id, n)
     where s.course_id = p_course and exists (select 1 from public.lecturers l where l.lecturer_id = ids.id))
  select id, min(rn), jsonb_agg(seq order by seq), jsonb_agg(unit order by seq) from x group by id order by min(rn) $$;

create function public.wcp_lec_pub(p_course text, p_key text) returns public.lecturers
language plpgsql stable security definer set search_path = '' as $$
declare l public.lecturers%rowtype;
begin
  if coalesce(p_key, '') !~ '^[0-9a-fA-F-]{32,36}$' then return null; end if;
  select x.* into l from public.lecturers x join public.wcp_course_lecs(p_course) c on c.lecturer_id = x.lecturer_id
   where x.access_key = p_key::uuid and exists (select 1 from public.courses k where k.course_id = p_course and k.status <> 'draft');
  return l;
end $$;

create function public.wcp_mat_list(p_course text, p_lid text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('material_id', m.material_id, 'session_id', m.session_id, 'title', m.title,
      'file_url', m.url, 'storage_path', m.storage_path, 'kind', m.kind, 'visible_phase', m.visible_phase,
      'uploaded_at', public.wcp_tp(m.uploaded_at), 'uploaded_by', coalesce(l.name, ''), 'lecturer_id', m.uploaded_by, 'mine', m.uploaded_by = coalesce(p_lid, ''))
    order by m.uploaded_at), '[]'::jsonb)
  from public.materials m left join public.lecturers l on l.lecturer_id = m.uploaded_by where m.course_id = p_course $$;

-- 新增講義（講師與承辦人共用）。檔案已先上傳到 Storage（storage_path 必須以這張上傳碼開頭）
create function public.wcp_mat_add(p_course text, p_lid text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare errs text[] := '{}'; v_url text := trim(coalesce(p ->> 'url', '')); v_path text := trim(coalesce(p ->> 'storage_path', ''));
  v_tk text; v_id text; v_max int; v_phase text := coalesce(nullif(p ->> 'visible_phase', ''), 'before'); v_kind text;
begin
  if not exists (select 1 from public.sessions where session_id = p ->> 'session_id' and course_id = p_course) then errs := errs || '請選擇單元'::text; end if;
  if trim(coalesce(p ->> 'title', '')) = '' then errs := errs || '請填講義名稱'::text; end if;
  if v_url <> '' and v_url !~* '^https?://\S+$' then errs := errs || '連結需以 http:// 或 https:// 開頭'::text; end if;
  if v_url = '' and v_path = '' then errs := errs || '請選擇檔案或貼上連結'::text; end if;
  if v_phase not in ('before', 'after') then errs := errs || '公開時間不正確'::text; end if;
  if v_url = '' and v_path <> '' then
    v_tk := split_part(v_path, '/', 2);
    if split_part(v_path, '/', 1) <> 't' or not exists (select 1 from public.material_tickets t where t.ticket = v_tk and t.course_id = p_course
        and t.lecturer_id = coalesce(p_lid, '') and t.used_at is null and t.created_at > now() - interval '2 hours') then
      errs := errs || '上傳逾時，請重新選擇檔案'::text;
    end if;
  end if;
  if cardinality(errs) > 0 then return jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '講義資料有誤', 'details', to_jsonb(errs)); end if;
  if v_tk is not null then update public.material_tickets set used_at = now() where ticket = v_tk; end if;
  perform pg_advisory_xact_lock(hashtext('mat|' || p_course));
  select coalesce(max(substring(material_id from '-M(\d+)$')::int), 0) into v_max from public.materials where course_id = p_course;
  v_id := p_course || '-M' || lpad((v_max + 1)::text, 3, '0');
  v_kind := case when p ->> 'kind' = 'video' then 'video' when v_url <> '' then 'link' else 'file' end;
  insert into public.materials (material_id, course_id, session_id, title, url, storage_path, kind, visible_phase, uploaded_by)
  values (v_id, p_course, p ->> 'session_id', left(trim(p ->> 'title'), 200), v_url, case when v_url = '' then v_path else '' end, v_kind, v_phase, coalesce(p_lid, ''));
  return jsonb_build_object('ok', true, 'material_id', v_id);
end $$;

-- Storage 上傳檢查：路徑 t/<上傳碼>/<檔名>，上傳碼 2 小時內有效、未用過
create function public.wcp_mat_ticket_ok(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select split_part(p_name, '/', 1) = 't' and exists (select 1 from public.material_tickets t
    where t.ticket = split_part(p_name, '/', 2) and t.used_at is null and t.created_at > now() - interval '2 hours') $$;
grant execute on function public.wcp_mat_ticket_ok(text) to anon, authenticated;

do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit) values ('materials', 'materials', true, 20971520)
      on conflict (id) do update set public = true, file_size_limit = 20971520;
    execute $p$create policy "materials upload with ticket" on storage.objects for insert to anon, authenticated
      with check (bucket_id = 'materials' and public.wcp_mat_ticket_ok(name))$p$;
    execute $p$create policy "materials admin delete" on storage.objects for delete to authenticated
      using (bucket_id = 'materials' and public.is_admin())$p$;
  end if;
end $$;

/* ---------- 講師專屬頁（不需登入，以講師金鑰驗證） ---------- */
create function public.lec_open(p_course text, p_key text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare l public.lecturers%rowtype; c public.courses%rowtype; v_now timestamptz := now();
begin
  l := public.wcp_lec_pub(p_course, p_key);
  if l.lecturer_id is null then return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', '連結無效，請洽承辦人'); end if;
  select * into c from public.courses where course_id = p_course;
  return jsonb_build_object('ok', true,
    'lecturer', jsonb_build_object('lecturer_id', l.lecturer_id, 'name', l.name, 'title', coalesce(l.title, '')),
    'course', jsonb_build_object('course_id', c.course_id, 'title', c.title, 'venue', c.venue, 'mode', c.mode,
      'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', s.session_id, 'seq', s.seq, 'title', coalesce(s.title, ''), 'date', coalesce(s.date::text, ''),
          'start_time', coalesce(to_char(s.start_time, 'HH24:MI'), ''), 'end_time', coalesce(to_char(s.end_time, 'HH24:MI'), ''),
          'venue', coalesce(nullif(s.venue, ''), c.venue, ''), 'materials_due_at', public.wcp_tp(s.materials_due_at), 'mine', s.lecturer_ids ? l.lecturer_id) order by s.seq)
        from public.sessions s where s.course_id = c.course_id), '[]'::jsonb)),
    'prep', jsonb_build_object('questions', public.wcp_prep_qs(c.course_id, l.lecturer_id),
      'answers', coalesce((select answers from public.lecturer_prep where course_id = c.course_id and lecturer_id = l.lecturer_id), '{}'::jsonb),
      'submitted_at', coalesce((select public.wcp_tp(submitted_at) from public.lecturer_prep where course_id = c.course_id and lecturer_id = l.lecturer_id), '')),
    'materials', public.wcp_mat_list(c.course_id, l.lecturer_id),
    'report', public.wcp_lec_report(c.course_id, l.lecturer_id),
    'reply', jsonb_build_object('text', coalesce((select text from public.lecturer_replies where course_id = c.course_id and lecturer_id = l.lecturer_id), ''),
      'submitted_at', coalesce((select public.wcp_tp(submitted_at) from public.lecturer_replies where course_id = c.course_id and lecturer_id = l.lecturer_id), '')),
    'stats', (select jsonb_build_object('registered', count(*) filter (where r.status = 'registered'), 'waitlisted', count(*) filter (where r.status = 'waitlisted'),
        'capacity', c.capacity,
        'by_job', coalesce((select jsonb_object_agg(k, n) from (select coalesce(nullif(regexp_replace(job_category, '（.*）$', ''), ''), '未填') k, count(*) n
            from public.registrations where course_id = c.course_id and status = 'registered' group by 1) z), '{}'::jsonb),
        'by_unit', coalesce((select jsonb_object_agg(k, n) from (select coalesce(nullif(split_part(regexp_replace(trim(coalesce(unit, '')), '[\s　]+', ' ', 'g'), ' ', 1), ''), '未填') k, count(*) n
            from public.registrations where course_id = c.course_id and status = 'registered' group by 1) z), '{}'::jsonb),
        'presurvey', public.wcp_pre_stats(c.course_id))
      from public.registrations r where r.course_id = c.course_id));
end $$;

create function public.lec_submit_prep(p_course text, p_key text, p_answers jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l public.lecturers%rowtype; v jsonb;
begin
  l := public.wcp_lec_pub(p_course, p_key);
  if l.lecturer_id is null then return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', '連結無效，請洽承辦人'); end if;
  v := public.wcp_clean_answers(public.wcp_prep_qs(p_course, l.lecturer_id), p_answers, true);
  if jsonb_array_length(v -> 'errs') > 0 then return jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '請檢查以下題目', 'details', v -> 'errs'); end if;
  insert into public.lecturer_prep (course_id, lecturer_id, answers, submitted_at) values (p_course, l.lecturer_id, v -> 'answers', now())
    on conflict (course_id, lecturer_id) do update set answers = excluded.answers, submitted_at = now();
  return jsonb_build_object('ok', true, 'submitted_at', public.wcp_tp(now()));
end $$;

create function public.lec_submit_reply(p_course text, p_key text, p_text text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l public.lecturers%rowtype; t text := trim(coalesce(p_text, ''));
begin
  l := public.wcp_lec_pub(p_course, p_key);
  if l.lecturer_id is null then return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', '連結無效，請洽承辦人'); end if;
  if t = '' then return jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '請填寫回覆內容', 'details', jsonb_build_array('請填寫回覆內容')); end if;
  if length(t) > 2000 then return jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '回覆最多 2000 字', 'details', jsonb_build_array('回覆最多 2000 字')); end if;
  insert into public.lecturer_replies (course_id, lecturer_id, text, submitted_at) values (p_course, l.lecturer_id, t, now())
    on conflict (course_id, lecturer_id) do update set text = excluded.text, submitted_at = now();
  return jsonb_build_object('ok', true, 'submitted_at', public.wcp_tp(now()));
end $$;

create function public.lec_ticket(p_course text, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l public.lecturers%rowtype; v text := replace(gen_random_uuid()::text, '-', '');
begin
  l := public.wcp_lec_pub(p_course, p_key);
  if l.lecturer_id is null then return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', '連結無效，請洽承辦人'); end if;
  delete from public.material_tickets where created_at < now() - interval '1 day';
  insert into public.material_tickets (ticket, course_id, lecturer_id) values (v, p_course, l.lecturer_id);
  return jsonb_build_object('ok', true, 'ticket', v);
end $$;

create function public.lec_add_material(p_course text, p_key text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l public.lecturers%rowtype;
begin
  l := public.wcp_lec_pub(p_course, p_key);
  if l.lecturer_id is null then return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', '連結無效，請洽承辦人'); end if;
  return public.wcp_mat_add(p_course, l.lecturer_id, p);
end $$;

create function public.lec_delete_material(p_course text, p_key text, p_mid text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l public.lecturers%rowtype;
begin
  l := public.wcp_lec_pub(p_course, p_key);
  if l.lecturer_id is null then return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', '連結無效，請洽承辦人'); end if;
  delete from public.materials where material_id = p_mid and course_id = p_course and uploaded_by = l.lecturer_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', '只能刪除自己上傳的講義'); end if;
  return jsonb_build_object('ok', true, 'material_id', p_mid, 'deleted', true);
end $$;

/* ---------- 學員課前確認單（資料表與統計；填寫頁另外上線） ---------- */
create table if not exists public.pre_confirms (
  reg_id text primary key references public.registrations(reg_id) on delete cascade,
  course_id text not null references public.courses(course_id) on delete cascade,
  will_attend boolean not null default true, answers jsonb not null default '{}'::jsonb, submitted_at timestamptz not null default now());
alter table public.pre_confirms enable row level security;

create or replace function public.wcp_pre_stats(p_course text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with reg as (select reg_id from public.registrations where course_id = p_course and status = 'registered'),
  rows as (select p.* from public.pre_confirms p join reg using (reg_id)),
  qs as (select q, ord from public.courses c, jsonb_array_elements(case when jsonb_typeof(c.presurvey_questions) = 'array' then c.presurvey_questions else '[]'::jsonb end) with ordinality as t(q, ord) where c.course_id = p_course)
  select jsonb_build_object('registered', (select count(*) from reg), 'total', (select count(*) from rows),
    'will_attend', (select count(*) from rows where will_attend), 'wont_attend', (select count(*) from rows where not will_attend),
    'questions', coalesce((select jsonb_agg(case when q ->> 'type' = 'text' then
        jsonb_build_object('id', q ->> 'id', 'text', q ->> 'text', 'type', 'text',
          'texts', coalesce((select jsonb_agg(r.answers ->> (q ->> 'id')) from rows r where coalesce(r.answers ->> (q ->> 'id'), '') <> ''), '[]'::jsonb))
      else jsonb_build_object('id', q ->> 'id', 'text', q ->> 'text', 'type', q ->> 'type',
          'counts', (select jsonb_object_agg(k, (select count(*) from rows r, jsonb_array_elements_text(case when jsonb_typeof(r.answers -> (q ->> 'id')) = 'array'
                then r.answers -> (q ->> 'id') when r.answers ? (q ->> 'id') then jsonb_build_array(r.answers -> (q ->> 'id')) else '[]'::jsonb end) a where a = k))
            from jsonb_array_elements_text(case when q ->> 'type' = 'scale' then '["1","2","3","4","5"]'::jsonb else coalesce(q -> 'opts', '[]'::jsonb) end) k))
      end order by ord) from qs), '[]'::jsonb)) $$;

/* ---------- 講師課後回饋：只含講師授課的單元；問卷截止後才提供 ---------- */
create function public.wcp_lec_report(p_course text, p_lid text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('course_title', c.title, 'sessions', coalesce((select jsonb_agg(x order by seq) from (
    select s.seq, case when not (c.status not in ('draft', 'cancelled') and (s.survey_due_at is null or now() >= s.survey_due_at)) then
        jsonb_build_object('session_id', s.session_id, 'session_title', coalesce(s.title, ''), 'date', coalesce(s.date::text, ''), 'due_at', public.wcp_tp(s.survey_due_at), 'available', false)
      else jsonb_build_object('session_id', s.session_id, 'session_title', coalesce(s.title, ''), 'date', coalesce(s.date::text, ''), 'due_at', public.wcp_tp(s.survey_due_at), 'available', true,
        'checked_in', (select count(*) from public.attendance a join public.registrations r on r.reg_id = a.reg_id and r.status = 'registered'
                        where a.session_id = s.session_id and a.check_in_at is not null),
        'responses', (select count(*) from public.survey_responses v where v.session_id = s.session_id),
        'lecturer_questions', coalesce((select jsonb_agg(jsonb_build_object('id', q ->> 'id', 'text', q ->> 'text',
            'dist', (select jsonb_object_agg(k::text, (select count(*) from public.survey_responses v where v.session_id = s.session_id and (v.answers ->> (q ->> 'id')) = k::text)) from generate_series(1, 5) k),
            'avg', (select round(avg((v.answers ->> (q ->> 'id'))::numeric), 1) from public.survey_responses v where v.session_id = s.session_id and (v.answers ->> (q ->> 'id')) ~ '^[1-5]$'))
            order by o) from jsonb_array_elements(coalesce(s.survey_questions, '[]'::jsonb)) with ordinality as t(q, o) where q ->> 'type' = 'scale' and q ->> 'aspect' = '講師'), '[]'::jsonb),
        'comments', coalesce((select jsonb_agg(jsonb_build_object('question_text', q ->> 'text', 'text', v.answers ->> (q ->> 'id')) order by o, v.submitted_at)
            from jsonb_array_elements(coalesce(s.survey_questions, '[]'::jsonb)) with ordinality as t(q, o) join public.survey_responses v on v.session_id = s.session_id
           where q ->> 'type' = 'textarea' and trim(coalesce(v.answers ->> (q ->> 'id'), '')) <> ''), '[]'::jsonb)) end as x
    from public.sessions s where s.course_id = c.course_id and s.lecturer_ids ? p_lid) z), '[]'::jsonb))
  from public.courses c where c.course_id = p_course $$;

/* ---------- 學員看講義：已報名（正取）才看得到；「課後公開」的在單元結束後才出現 ---------- */
create function public.course_materials(p_course text, p_emp text, p_name text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_emp text := public.wcp_norm_emp(p_emp);
begin
  if not exists (select 1 from public.registrations r where r.course_id = p_course and r.emp_id = v_emp and r.status = 'registered'
                   and public.wcp_norm_name(r.name) = public.wcp_norm_name(coalesce(p_name, ''))) then
    return jsonb_build_object('ok', true, 'materials', '[]'::jsonb);
  end if;
  return jsonb_build_object('ok', true, 'materials', coalesce((select jsonb_agg(jsonb_build_object('material_id', m.material_id, 'session_id', m.session_id,
      'title', m.title, 'file_url', m.url, 'storage_path', m.storage_path, 'kind', m.kind, 'visible_phase', m.visible_phase) order by m.uploaded_at)
    from public.materials m join public.sessions s on s.session_id = m.session_id
   where m.course_id = p_course and (m.visible_phase = 'before' or now() >= coalesce(public.wcp_s_end(s), 'infinity'::timestamptz))), '[]'::jsonb));
end $$;

/* ---------- 總控台：講師資訊分頁 ---------- */
create function public.admin_lg_lec_dash(p_course text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  if not exists (select 1 from public.courses where course_id = p_course) then raise exception '找不到課程'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('lecturer_id', l.lecturer_id, 'name', l.name, 'title', coalesce(l.title, ''), 'email', coalesce(l.email, ''),
      'sessions', x.seqs, 'units', x.units, 'key', l.access_key::text,
      'prep_custom', exists (select 1 from public.courses c where c.course_id = p_course and jsonb_typeof(c.prep_questions_by -> l.lecturer_id) = 'array' and jsonb_array_length(c.prep_questions_by -> l.lecturer_id) > 0),
      'prep_count', jsonb_array_length(public.wcp_prep_qs(p_course, l.lecturer_id)),
      'prep_done', p.lecturer_id is not null, 'prep_at', coalesce(public.wcp_tp(p.submitted_at), ''),
      'prep_answers', case when p.lecturer_id is null then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('id', q ->> 'id', 'section', coalesce(q ->> 'section', ''), 'text', q ->> 'text',
            'answer', case when jsonb_typeof(p.answers -> (q ->> 'id')) = 'array' then (select string_agg(a, '、') from jsonb_array_elements_text(p.answers -> (q ->> 'id')) a) else p.answers ->> (q ->> 'id') end) order by o)
          from jsonb_array_elements(public.wcp_prep_qs(p_course, l.lecturer_id)) with ordinality as t(q, o)
         where p.answers ? (q ->> 'id') and p.answers -> (q ->> 'id') not in ('""'::jsonb, '[]'::jsonb, 'null'::jsonb)), '[]'::jsonb) end,
      'materials', (select count(*) from public.materials m where m.course_id = p_course and m.uploaded_by = l.lecturer_id),
      'mats', coalesce((select jsonb_agg(jsonb_build_object('material_id', m.material_id, 'session_id', m.session_id, 'title', m.title, 'file_url', m.url, 'storage_path', m.storage_path,
            'kind', m.kind, 'visible_phase', m.visible_phase, 'uploaded_at', public.wcp_tp(m.uploaded_at)) order by m.uploaded_at)
          from public.materials m where m.course_id = p_course and m.uploaded_by = l.lecturer_id), '[]'::jsonb)) order by x.ord)
    from public.wcp_course_lecs(p_course) x join public.lecturers l on l.lecturer_id = x.lecturer_id
    left join public.lecturer_prep p on p.course_id = p_course and p.lecturer_id = l.lecturer_id), '[]'::jsonb);
end $$;

create function public.admin_lg_lec_replies(p_course text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return coalesce((select jsonb_agg(jsonb_build_object('lecturer_id', lecturer_id, 'text', text, 'submitted_at', public.wcp_tp(submitted_at)))
    from public.lecturer_replies where course_id = p_course), '[]'::jsonb);
end $$;

create function public.admin_lg_prep_editor(p_course text, p_lid text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.courses%rowtype; v_name text;
begin
  perform public.admin_require();
  select * into c from public.courses where course_id = p_course;
  if not found then raise exception '找不到課程'; end if;
  if coalesce(p_lid, '') <> '' then
    select l.name into v_name from public.wcp_course_lecs(p_course) x join public.lecturers l on l.lecturer_id = x.lecturer_id where x.lecturer_id = p_lid;
    if v_name is null then raise exception '找不到這位講師'; end if;
    return jsonb_build_object('lecturer_id', p_lid, 'lecturer_name', v_name,
      'custom', jsonb_typeof(c.prep_questions_by -> p_lid) = 'array' and jsonb_array_length(c.prep_questions_by -> p_lid) > 0,
      'questions', public.wcp_prep_qs(p_course, p_lid), 'course_questions', public.wcp_prep_qs(p_course, null),
      'default_questions', (select value from public.app_settings where key = 'lecturer_prep_questions'));
  end if;
  return jsonb_build_object('custom', jsonb_typeof(c.prep_questions) = 'array' and jsonb_array_length(c.prep_questions) > 0,
    'questions', public.wcp_prep_qs(p_course, null), 'default_questions', (select value from public.app_settings where key = 'lecturer_prep_questions'));
end $$;

-- 承辦人編輯的題目：整理欄位、檢查內容；保留原題號，讓已填的答案仍對得上
create function public.wcp_prep_clean(p_qs jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare errs text[] := '{}'; out jsonb := '[]'::jsonb; q jsonb; i int := 0; v_id text; used text[] := '{}'; seen text[] := '{}'; seq int := 1;
  x jsonb; opts jsonb; o text; n text;
begin
  if jsonb_typeof(p_qs) <> 'array' then raise exception '題目格式不正確：題目格式不正確'; end if;
  if jsonb_array_length(p_qs) = 0 then errs := errs || '至少需要 1 題'::text; end if;
  if jsonb_array_length(p_qs) > 80 then errs := errs || '最多 80 題'::text; end if;
  select coalesce(array_agg(e ->> 'id'), '{}') into used from jsonb_array_elements(p_qs) e where coalesce(e ->> 'id', '') ~ '^[A-Za-z0-9_]{1,30}$';
  for q in select * from jsonb_array_elements(p_qs) loop
    i := i + 1; n := '第 ' || i || ' 題'; v_id := coalesce(q ->> 'id', '');
    if v_id !~ '^[A-Za-z0-9_]{1,30}$' or v_id = any(seen) then
      while ('n' || seq) = any(used) loop seq := seq + 1; end loop;
      v_id := 'n' || seq; used := used || v_id;
    end if;
    seen := seen || v_id;
    x := jsonb_build_object('id', v_id, 'section', left(trim(coalesce(q ->> 'section', '')), 60), 'type', coalesce(q ->> 'type', ''),
      'text', left(trim(coalesce(q ->> 'text', '')), 300), 'req', coalesce(q -> 'req' = 'true'::jsonb, false));
    if trim(coalesce(q ->> 'help', '')) <> '' then x := x || jsonb_build_object('help', left(trim(q ->> 'help'), 300)); end if;
    if x ->> 'text' = '' then errs := errs || (n || '缺少題目'); end if;
    if not (x ->> 'type' = any(array['single', 'multi', 'text', 'scale'])) then errs := errs || (n || '題型不正確'); end if;
    if x ->> 'type' in ('single', 'multi') then
      opts := '[]'::jsonb;
      for o in select left(trim(e), 200) from jsonb_array_elements_text(case when jsonb_typeof(q -> 'opts') = 'array' then q -> 'opts' else '[]'::jsonb end) e loop
        if o <> '' and not opts ? o then opts := opts || to_jsonb(o); end if;
      end loop;
      x := x || jsonb_build_object('opts', opts);
      if q -> 'other' = 'true'::jsonb then x := x || '{"other": true}'::jsonb; end if;
      if jsonb_array_length(opts) < (case when x ? 'other' then 1 else 2 end) then errs := errs || (n || '至少需要 2 個選項（或 1 個選項加「其他」）'); end if;
    end if;
    out := out || jsonb_build_array(x);
  end loop;
  if cardinality(errs) > 0 then raise exception '%', '請檢查以下題目：' || array_to_string(errs, '；'); end if;
  return out;
end $$;

create function public.admin_lg_prep_save(p_course text, p_qs jsonb, p_default boolean, p_lid text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.courses%rowtype; v jsonb; v_by jsonb;
begin
  perform public.admin_require();
  select * into c from public.courses where course_id = p_course for update;
  if not found then raise exception '找不到課程'; end if;
  if coalesce(p_lid, '') <> '' then
    if not exists (select 1 from public.wcp_course_lecs(p_course) where lecturer_id = p_lid) then raise exception '找不到這位講師'; end if;
    v_by := case when jsonb_typeof(c.prep_questions_by) = 'object' then c.prep_questions_by else '{}'::jsonb end;
    if p_qs is null or p_qs = 'null'::jsonb then v_by := v_by - p_lid; v := null; else v := public.wcp_prep_clean(p_qs); v_by := v_by || jsonb_build_object(p_lid, v); end if;
    update public.courses set prep_questions_by = v_by, updated_at = now() where course_id = p_course;
    return jsonb_build_object('count', coalesce(jsonb_array_length(v), 0), 'lecturer_id', p_lid, 'reset', v is null);
  end if;
  v := public.wcp_prep_clean(p_qs);
  update public.courses set prep_questions = v, updated_at = now() where course_id = p_course;
  if p_default then
    insert into public.app_settings (key, value, updated_at) values ('lecturer_prep_questions', v, now())
      on conflict (key) do update set value = excluded.value, updated_at = now();
  end if;
  return jsonb_build_object('count', jsonb_array_length(v), 'as_default', coalesce(p_default, false));
end $$;

create function public.admin_lg_mat_ticket(p_course text, p_lid text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v text := replace(gen_random_uuid()::text, '-', '');
begin
  perform public.admin_require();
  if not exists (select 1 from public.wcp_course_lecs(p_course) where lecturer_id = p_lid) then raise exception '這位講師不在本課程'; end if;
  insert into public.material_tickets (ticket, course_id, lecturer_id) values (v, p_course, p_lid);
  return jsonb_build_object('ticket', v);
end $$;

create function public.admin_lg_mat_add(p_course text, p_lid text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  perform public.admin_require();
  if not exists (select 1 from public.wcp_course_lecs(p_course) where lecturer_id = p_lid) then raise exception '這位講師不在本課程'; end if;
  v := public.wcp_mat_add(p_course, p_lid, p);
  if not (v ->> 'ok')::boolean then raise exception '%', '講義資料有誤：' || (select string_agg(e, '；') from jsonb_array_elements_text(v -> 'details') e); end if;
  return v;
end $$;

create function public.admin_lg_mat_delete(p_mid text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.materials%rowtype;
begin
  perform public.admin_require();
  delete from public.materials where material_id = p_mid returning * into m;
  if m.material_id is null then raise exception '找不到這份講義'; end if;
  return jsonb_build_object('material_id', m.material_id, 'deleted', true, 'storage_path', m.storage_path);
end $$;

/* ---------- 講師感謝信 ---------- */
alter table public.mail_queue drop constraint mail_queue_kind_check;
alter table public.mail_queue add constraint mail_queue_kind_check
  check (kind in ('reg_ok', 'waitlist', 'promoted', 'cancelled', 'test', 'reminder', 'notice', 'survey', 'survey_nag', 'thanks'));
create unique index mail_queue_thanks_once on public.mail_queue (course_id, lower(to_email)) where kind = 'thanks';

create function public.admin_lg_send_thanks(p_course text, p_ids text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_bad text[]; v_n int := 0; v_k int; l record; v_no text[] := '{}';
begin
  perform public.admin_require();
  if coalesce(cardinality(p_ids), 0) = 0 then raise exception '請選擇這門課的講師'; end if;
  select array_agg(i) into v_bad from unnest(p_ids) i where not exists (select 1 from public.wcp_course_lecs(p_course) x where x.lecturer_id = i);
  if v_bad is not null then raise exception '%', '請選擇這門課的講師：' || array_to_string(v_bad, '、') || ' 不是這門課的講師'; end if;
  for l in select * from public.lecturers where lecturer_id = any(p_ids) loop
    if coalesce(l.email, '') = '' then v_no := v_no || l.name; continue; end if;
    insert into public.mail_queue (kind, reg_id, course_id, to_email, to_name, extra, status, created_by)
    values ('thanks', null, p_course, l.email, l.name, jsonb_build_object('lecturer_id', l.lecturer_id, 'key', l.access_key::text), 'queued', coalesce(auth.jwt() ->> 'email', ''))
    on conflict do nothing;
    get diagnostics v_k = row_count; v_n := v_n + v_k;
  end loop;
  return jsonb_build_object('queued', v_n, 'no_email', to_jsonb(v_no));
end $$;

-- 寄信資料：感謝信沒有報名紀錄，課程由佇列的 course_id 帶入
create or replace function public.wcp_mail_data(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  m public.mail_queue%rowtype;
  r public.registrations%rowtype;
  v jsonb;
begin
  select * into m from public.mail_queue where mail_id = p_id;
  if not found then return null; end if;
  v := jsonb_build_object('mail_id', m.mail_id, 'kind', m.kind, 'to_email', m.to_email, 'to_name', m.to_name,
                          'extra', m.extra, 'attempts', m.attempts, 'reg_id', m.reg_id);
  if m.reg_id is null then
    if m.kind = 'thanks' then
      return v || jsonb_build_object('course', (select jsonb_build_object('course_id', c.course_id, 'title', c.title, 'venue', c.venue, 'mode', c.mode,
                 'online_url', c.online_url, 'cert_item', c.cert_item, 'cert_hours', c.cert_hours) from public.courses c where c.course_id = m.course_id), 'sessions', '[]'::jsonb);
    end if;
    return v;
  end if;
  select * into r from public.registrations where reg_id = m.reg_id;
  return v || jsonb_build_object(
    'status', r.status, 'waitlist_no', r.waitlist_no, 'alt_email', r.alt_email, 'emp_id', r.emp_id,
    'survey_done', m.kind in ('survey', 'survey_nag') and exists (select 1 from public.survey_responses x where x.response_id = (m.extra ->> 'session_id') || '|' || r.reg_id),
    'course', (select jsonb_build_object('course_id', c.course_id, 'title', c.title, 'venue', c.venue, 'mode', c.mode,
                 'online_url', c.online_url, 'cert_item', c.cert_item, 'cert_hours', c.cert_hours)
               from public.courses c where c.course_id = r.course_id),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', s.session_id, 'title', s.title, 'date', s.date,
                 'start_time', to_char(s.start_time, 'HH24:MI'), 'end_time', to_char(s.end_time, 'HH24:MI'),
                 'venue', s.venue) order by s.date nulls last, s.seq)
               from public.registration_sessions rs join public.sessions s on s.session_id = rs.session_id
               where rs.reg_id = r.reg_id), '[]'::jsonb));
end $$;

/* ---------- 權限 ---------- */
revoke all on function public.wcp_clean_answers(jsonb, jsonb, boolean), public.wcp_prep_qs(text, text), public.wcp_course_lecs(text),
  public.wcp_lec_pub(text, text), public.wcp_mat_list(text, text), public.wcp_mat_add(text, text, jsonb), public.wcp_pre_stats(text),
  public.wcp_lec_report(text, text), public.wcp_prep_clean(jsonb) from public, anon, authenticated;
revoke all on function public.lec_open(text, text), public.lec_submit_prep(text, text, jsonb), public.lec_submit_reply(text, text, text),
  public.lec_ticket(text, text), public.lec_add_material(text, text, jsonb), public.lec_delete_material(text, text, text),
  public.course_materials(text, text, text) from public;
grant execute on function public.lec_open(text, text), public.lec_submit_prep(text, text, jsonb), public.lec_submit_reply(text, text, text),
  public.lec_ticket(text, text), public.lec_add_material(text, text, jsonb), public.lec_delete_material(text, text, text),
  public.course_materials(text, text, text) to anon, authenticated;
revoke all on function public.admin_lg_lec_dash(text), public.admin_lg_lec_replies(text), public.admin_lg_prep_editor(text, text),
  public.admin_lg_prep_save(text, jsonb, boolean, text), public.admin_lg_mat_ticket(text, text), public.admin_lg_mat_add(text, text, jsonb),
  public.admin_lg_mat_delete(text), public.admin_lg_send_thanks(text, text[]) from public, anon;
grant execute on function public.admin_lg_lec_dash(text), public.admin_lg_lec_replies(text), public.admin_lg_prep_editor(text, text),
  public.admin_lg_prep_save(text, jsonb, boolean, text), public.admin_lg_mat_ticket(text, text), public.admin_lg_mat_add(text, text, jsonb),
  public.admin_lg_mat_delete(text), public.admin_lg_send_thanks(text, text[]) to authenticated;
