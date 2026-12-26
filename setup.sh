#!/usr/bin/env bash
# Menyiapkan ScopeSentinel AI di Ubuntu/Debian.
#   bash setup.sh          -> pasang semuanya
#   bash setup.sh --demo   -> sekalian isi data contoh
set -euo pipefail
cd "$(dirname "$0")"

if [ "$(id -u)" -eq 0 ]; then
  echo "Jalankan TANPA sudo: bash setup.sh"; exit 1
fi
if ! command -v node >/dev/null || ! node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)'; then
  echo "Butuh Node.js 22.13 atau lebih baru (cek: node -v). Pasang dulu, lalu ulangi."; exit 1
fi

# Yang dicek programnya server, bukan hanya klien "mysql".
if ! command -v mariadbd >/dev/null && ! command -v mysqld >/dev/null && [ ! -x /usr/sbin/mariadbd ] && [ ! -x /usr/sbin/mysqld ]; then
  sudo apt-get update
  sudo apt-get install -y mariadb-server
fi
sudo systemctl enable --now mariadb 2>/dev/null || sudo systemctl enable --now mysql 2>/dev/null \
  || sudo service mariadb start || sudo service mysql start || true
if ! sudo "$(command -v mariadb || command -v mysql)" -e 'SELECT 1' >/dev/null; then
  echo "Server database belum menyala. Cek: sudo systemctl status mariadb --no-pager"; exit 1
fi

DB_CLI="$(command -v mariadb || command -v mysql)"
PASS="$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')"

# Sandi dikirim lewat stdin agar tidak terlihat di daftar proses.
sudo "$DB_CLI" <<SQL
CREATE DATABASE IF NOT EXISTS scopesentinel_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'scope'@'localhost' IDENTIFIED BY '$PASS';
ALTER USER 'scope'@'localhost' IDENTIFIED BY '$PASS';
GRANT ALL PRIVILEGES ON scopesentinel_db.* TO 'scope'@'localhost';
SQL

# .env yang sudah ada tetap dipakai (API key AI tidak hilang); hanya akses database yang diperbarui.
[ -f .env ] || cp .env.example .env
set_env() {
  if grep -q "^$1=" .env; then sed -i "s|^$1=.*|$1=$2|" .env; else printf '\n%s=%s\n' "$1" "$2" >> .env; fi
}
set_env DB_HOST 127.0.0.1
set_env DB_USER scope
set_env DB_PASSWORD "$PASS"
set_env DB_NAME scopesentinel_db
chmod 600 .env

npm install
if [ "${1:-}" = "--demo" ]; then npm run seed; else npm run migrate; fi

echo
echo "Selesai. Jalankan: npm start  lalu buka http://localhost:3000"