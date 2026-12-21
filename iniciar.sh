#!/data/data/com.termux/files/usr/bin/bash
cd "$(dirname "$0")"
command -v node >/dev/null || { pkg update -y && pkg install -y nodejs; }
if [ ! -f .clave ]; then
  read -s -p "Crea la clave de administrador: " C; echo
  echo "$C" > .clave; chmod 600 .clave
fi
termux-wake-lock 2>/dev/null
echo "Iniciando... (Ctrl+C para detener)"
ADMIN_PASS="$(cat .clave)" node server.js
