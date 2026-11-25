#!/bin/bash
# =========================================================
# factuIGN — Script de instalación en nuevo VPS
# Uso: bash install.sh
# =========================================================
set -e

RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'
CYAN='\033[0;36m'; BOLD='\033[1m'; RESET='\033[0m'

ok()   { echo -e "${GREEN}✔${RESET} $1"; }
fail() { echo -e "${RED}✖${RESET} $1"; exit 1; }
info() { echo -e "${CYAN}ℹ${RESET}  $1"; }
warn() { echo -e "${YELLOW}⚠${RESET}  $1"; }
sep()  { echo -e "\n${BOLD}────────────────────────────────────────${RESET}"; }

echo ""
echo -e "${BOLD}╔══════════════════════════════════════════╗${RESET}"
echo -e "${BOLD}║   factuIGN — Instalación del sistema     ║${RESET}"
echo -e "${BOLD}╚══════════════════════════════════════════╝${RESET}"
echo ""

# ── Comprobaciones previas ────────────────────────────────
sep
info "Verificando requisitos del sistema..."

# Node.js >= 20
if command -v node &>/dev/null; then
  NODE_VER=$(node -e "process.stdout.write(process.version.slice(1).split('.')[0])")
  if [ "$NODE_VER" -lt 20 ]; then
    fail "Se requiere Node.js >= 20 (instalado: v${NODE_VER})"
  fi
  ok "Node.js $(node --version)"
else
  fail "Node.js no encontrado. Instala con: curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt install -y nodejs"
fi

# pnpm
if ! command -v pnpm &>/dev/null; then
  info "Instalando pnpm..."
  npm install -g pnpm
fi
ok "pnpm $(pnpm --version)"

# Redis
if command -v redis-cli &>/dev/null && redis-cli ping &>/dev/null 2>&1; then
  ok "Redis disponible"
else
  warn "Redis no detectado. Instalando..."
  if command -v apt-get &>/dev/null; then
    apt-get install -y redis-server && systemctl enable redis-server && systemctl start redis-server
    ok "Redis instalado y arrancado"
  else
    warn "Instala Redis manualmente: apt install redis-server"
  fi
fi

# Supabase CLI
if ! command -v supabase &>/dev/null; then
  info "Instalando Supabase CLI..."
  npm install -g supabase
fi
ok "Supabase CLI $(supabase --version)"

# PM2
if ! command -v pm2 &>/dev/null; then
  info "Instalando PM2..."
  npm install -g pm2
fi
ok "PM2 disponible"

# ── Instalar dependencias ─────────────────────────────────
sep
info "Instalando dependencias del proyecto..."
pnpm install --ignore-scripts
ok "Dependencias instaladas"

# ── Build ─────────────────────────────────────────────────
sep
info "Compilando TypeScript..."
cd apps/instance && pnpm build && cd ../..
ok "Build completado"

# ── Wizard de configuración ───────────────────────────────
sep
echo -e "${BOLD}Iniciando asistente de configuración...${RESET}"
echo ""
node scripts/setup.js

# ── Arrancar con PM2 ──────────────────────────────────────
sep
if [ -f "apps/instance/.env" ]; then
  info "Arrancando servicio con PM2..."
  pm2 start apps/instance/dist/main.js --name factuign \
    --cwd "$(pwd)" \
    --env production \
    --time \
    --output logs/factuign-out.log \
    --error logs/factuign-err.log
  pm2 save
  ok "factuIGN arrancado en PM2 (puerto 4000)"
  echo ""
  echo -e "${GREEN}${BOLD}════════════════════════════════════════════${RESET}"
  echo -e "${GREEN}${BOLD} ✔  Instalación finalizada                   ${RESET}"
  echo -e "${GREEN}${BOLD}════════════════════════════════════════════${RESET}"
  echo ""
  pm2 status factuign
fi
