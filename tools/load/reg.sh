#!/usr/bin/env bash
# 一位虛構學員報名一次；輸出「結果代碼 毫秒」
i=$1; cid=$2
t0=$(date +%s%N)
r=$(psql "$DBURL" -X -q -t -A -c "select set_config('wcp.no_mail','1',false)" -c "select coalesce(x->>'status', x->>'code') from public.wcp_register('LT$(printf %04d "$i")', '壓測學員', '$cid', 'lt$i@example.invalid', '', null, '', '', '醫師') x" 2>/dev/null | tail -1)
t1=$(date +%s%N)
echo "${r:-ERROR} $(( (t1 - t0) / 1000000 ))"
