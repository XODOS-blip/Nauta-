#!/data/data/com.termux/files/usr/bin/bash
# Sube este proyecto a GitHub desde Termux.
# Uso:  bash subir.sh
set -e
cd "$(dirname "$0")"

command -v git >/dev/null 2>&1 || { echo "Instalando git..."; pkg update -y && pkg install -y git; }

read -p "Tu usuario de GitHub: " GH_USER
read -p "Nombre del repositorio (ya creado en github.com): " GH_REPO
read -p "Tu correo (para los commits): " GH_MAIL
read -s -p "Token de GitHub (no se verá al escribir): " GH_TOKEN
echo

[ -d .git ] || git init -b main
git config user.name "$GH_USER"
git config user.email "$GH_MAIL"
git add -A
git commit -m "Subida desde Termux" || echo "(nada nuevo que guardar)"

# El token se usa solo en este comando y NO se guarda en el repositorio.
git push "https://${GH_USER}:${GH_TOKEN}@github.com/${GH_USER}/${GH_REPO}.git" HEAD:main
unset GH_TOKEN

echo
echo "Listo. Entra a github.com/${GH_USER}/${GH_REPO}/actions para ver la compilación."
