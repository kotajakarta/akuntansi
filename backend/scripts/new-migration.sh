#!/usr/bin/env bash
# Membuat migrasi baru tanpa shadow database (role DB tidak punya CREATEDB, spec §5).
# Diff dihitung schema→schema: schema.prisma di HEAD vs schema.prisma kerja,
# sehingga objek SQL mentah (CHECK, trigger, partial index) tidak tersentuh.
#
# Pemakaian: scripts/new-migration.sh <nama_snake_case>
# Lalu tinjau SQL-nya dan terapkan dengan: npm run db:deploy
set -euo pipefail

name="${1:-}"
if [[ ! "$name" =~ ^[a-z0-9_]+$ ]]; then
  echo "Nama migrasi wajib huruf kecil/angka/underscore, contoh: add_product_brand" >&2
  exit 1
fi

backend_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
repo_root="$(git -C "$backend_dir" rev-parse --show-toplevel)"
schema_rel="$(realpath --relative-to="$repo_root" "$backend_dir/prisma/schema.prisma")"

tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT
git -C "$repo_root" show "HEAD:$schema_rel" > "$tmp_dir/previous.prisma"

out_dir="$backend_dir/prisma/migrations/$(date -u +%Y%m%d%H%M%S)_${name}"
mkdir -p "$out_dir"

cd "$backend_dir"
npx prisma migrate diff \
  --from-schema "$tmp_dir/previous.prisma" \
  --to-schema prisma/schema.prisma \
  --script > "$out_dir/migration.sql"

if ! grep -qvE '^\s*(--.*)?$' "$out_dir/migration.sql"; then
  echo "Tidak ada perubahan skema terhadap HEAD; folder migrasi kosong dihapus." >&2
  rm -rf "$out_dir"
  exit 0
fi

echo "Migrasi dibuat: $out_dir/migration.sql"
if grep -qiE '\bdrop\b' "$out_dir/migration.sql"; then
  echo "PERINGATAN: migrasi mengandung DROP. Periksa data sebelum menerapkan." >&2
fi
