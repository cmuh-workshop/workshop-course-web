-- 講義檔案上限由 20 MB 提高到 50 MB（Supabase 免費方案的單檔上限）
do $$
begin
  if to_regclass('storage.buckets') is not null then
    update storage.buckets set file_size_limit = 52428800 where id = 'materials';
  end if;
end $$;
