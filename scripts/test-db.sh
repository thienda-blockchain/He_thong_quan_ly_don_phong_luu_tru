#!/usr/bin/env bash
# Chạy migration + test RLS trên một database tạm. Cần psql và quyền superuser.
# Dùng: bash scripts/test-db.sh   (biến PGHOST/PGUSER/... theo chuẩn libpq)
set -euo pipefail
cd "$(dirname "$0")/.."
DB="hk_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1)
cleanup() { "${PSQL[@]}" -d postgres -c "drop database if exists ${DB}" >/dev/null 2>&1 || true; }
trap cleanup EXIT
"${PSQL[@]}" -d postgres -c "create database ${DB}"
"${PSQL[@]}" -d "$DB" -f supabase/tests/support/stub_supabase.sql
for f in supabase/migrations/*.sql; do
  echo "migrate: $f"
  "${PSQL[@]}" -d "$DB" -f "$f"
done
for t in supabase/tests/*.test.sql; do
  echo "test: $t"
  "${PSQL[@]}" -d "$DB" -f "$t"
done
echo "DB TESTS PASSED"
