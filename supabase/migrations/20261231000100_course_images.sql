/* 課程說明的圖片：公開讀取的 course-images 資料夾（單張 5 MB、只收圖片）；只有承辦人可以上傳、刪除 */
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('course-images', 'course-images', true, 5242880, array['image/png', 'image/jpeg', 'image/gif', 'image/webp'])
    on conflict (id) do update set public = true, file_size_limit = 5242880, allowed_mime_types = array['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
    execute $p$create policy "course images admin upload" on storage.objects for insert to authenticated
      with check (bucket_id = 'course-images' and public.is_admin())$p$;
    execute $p$create policy "course images admin delete" on storage.objects for delete to authenticated
      using (bucket_id = 'course-images' and public.is_admin())$p$;
  end if;
end $$;
