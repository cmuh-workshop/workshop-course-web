-- 分組演練：角色計算與當天缺席調整
\set ON_ERROR_STOP 1
begin;
\ir _fixture.sql
do $$
begin
  assert public.wcp_osce_role(1, 0, 0) = 'SR' and public.wcp_osce_role(2, 0, 0) = 'Supervisor' and public.wcp_osce_role(3, 0, 0) = 'Observer', '第 1 站第 1 輪角色';
  assert public.wcp_osce_role(1, 1, 0) = 'Supervisor' and public.wcp_osce_role(2, 1, 0) = 'SR', '第 2 站角色對調';
  assert public.wcp_osce_role(3, 0, 1) = 'SR' and public.wcp_osce_role(4, 0, 1) = 'Supervisor', '第 2 輪角色';
  perform public.wcp_osce_swap_do('CI-1', 1, 0, 0, 2, 4, 'ci');
  assert public.wcp_osce_rolex('CI-1', 1, 4, 0, 0) = 'Supervisor' and public.wcp_osce_rolex('CI-1', 1, 2, 0, 0) = 'Observer', '缺席調整後角色互換';
  assert public.wcp_osce_rolex('CI-1', 1, 4, 0, 1) = 'Supervisor', '只影響那一輪';
  perform public.wcp_osce_swap_do('CI-1', 1, 0, 0, null, null, 'ci');
  assert public.wcp_osce_rolex('CI-1', 1, 2, 0, 0) = 'Supervisor', '還原';
end $$;
select 'ok 04_osce';
rollback;
