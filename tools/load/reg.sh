#!/usr/bin/env bash
# 一位虛構學員報名一次；輸出「結果代碼 毫秒」（錯誤時輸出 ERROR:原因類別，不含資料）
i=$1; cid=$2
t0=$(date +%s%N)
out=$(psql "${REGURL:-$DBURL}" -X -q -t -A -c "select set_config('wcp.no_mail','1',true); select coalesce(x->>'status', x->>'code') from public.wcp_register('LT$(printf %04d "$i")', '壓測學員', '$cid', 'lt$i@example.invalid', '', null, '', '', '醫師') x" 2>&1)
t1=$(date +%s%N)
r=$(echo "$out" | tail -1)
case "$r" in registered|waitlisted|[A-Z_]*) ;; *) r="ERROR:$(echo "$out" | grep -oiE 'too many|timeout|max client|remaining connection|could not|refused|deadlock|serializ|lock' | head -1 | tr ' ' '_')";; esac
echo "${r:-ERROR} $(( (t1 - t0) / 1000000 ))"
