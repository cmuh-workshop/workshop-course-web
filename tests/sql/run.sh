#!/usr/bin/env bash
# 執行所有資料庫測試；任何一項失敗就回傳非 0（上線前把關）
set -euo pipefail
DB="${1:?資料庫連線字串}"
cd "$(dirname "$0")"
fail=0
for f in [0-9][0-9]_*.sql; do
  if out=$(psql "$DB" -X -q -v ON_ERROR_STOP=1 -f "$f" 2>&1); then echo "✓ $f"; else echo "✗ $f"; echo "$out" | grep -E "ERROR|assert|DETAIL|CONTEXT" | head -8; fail=1; fi
done
exit $fail
