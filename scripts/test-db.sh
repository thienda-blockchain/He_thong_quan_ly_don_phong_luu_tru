#!/usr/bin/env bash
# Chạy migration + từng file test trên một database tạm RIÊNG cho mỗi file. Cần psql và quyền superuser.
# Dùng: bash scripts/test-db.sh   (biến PGHOST/PGUSER/... theo chuẩn libpq)
set -euo pipefail
cd "$(dirname "$0")/.."
PSQL=(psql -X -q -v ON_ERROR_STOP=1)
DB=""
cleanup() { [ -n "$DB" ] && "${PSQL[@]}" -d postgres -c "drop database if exists ${DB}" >/dev/null 2>&1 || true; }
trap cleanup EXIT
for t in supabase/tests/*.test.sql; do
  DB="hk_test_$$_$(basename "$t" .test.sql | tr -c 'a-z0-9' '_')"
  "${PSQL[@]}" -d postgres -c "create database ${DB}"
  "${PSQL[@]}" -d "$DB" -f supabase/tests/support/stub_supabase.sql
  for f in supabase/migrations/*.sql; do "${PSQL[@]}" -d "$DB" -f "$f"; done
  echo "test: $t"
  "${PSQL[@]}" -d "$DB" -f "$t"
  "${PSQL[@]}" -d postgres -c "drop database ${DB}" >/dev/null
  DB=""
done
echo "DB TESTS PASSED"
