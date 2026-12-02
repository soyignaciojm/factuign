#!/usr/bin/env bash
# =====================================================================
# actualizar.sh — pone la versión nueva del programa en todas las instalaciones.
#
#   cd <carpeta del código> && git pull && sudo bash deploy/actualizar.sh
#   sudo bash deploy/actualizar.sh <cliente>      solo una instalación (para probar primero)
#
# Va de una en una. De cada instalación hace antes una copia de seguridad; si después de
# actualizar no responde, la devuelve a la versión anterior y se detiene sin tocar las demás.
# =====================================================================
set -euo pipefail
umask 077

AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$AQUI/.." && pwd)"
CONF=/etc/factuign/base.conf
OPT=/opt/factuign
INST=/srv/factuign/instances
LOG=/var/log/factuign/instancias.log

die() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || die "hay que ejecutarlo como root"
[ -r "$CONF" ] || die "falta $CONF: este servidor no está preparado (instalar-base.sh)"
# shellcheck disable=SC1090
. "$CONF"
SOLO=${1:-}

echo "== Imagen nueva del programa"
VERSION=$(git -C "$REPO" rev-parse --short HEAD 2>/dev/null || echo manual)
NUEVA="factuign-producto:$(date +%Y%m%d-%H%M)-$VERSION"
docker build -q -f "$REPO/docker/Dockerfile" -t "$NUEVA" "$REPO" >/dev/null || die "no se ha podido construir la imagen"
echo "   $NUEVA"

install -m 755 -o root -g root "$AQUI/bin/instancia" "$OPT/bin/instancia"
install -m 644 -o root -g root "$AQUI"/plantillas/* "$OPT/plantillas/"
install -m 644 -o root -g root "$REPO/db/factuign-instalacion.sql" "$OPT/db/factuign-instalacion.sql"
install -m 644 -o root -g root "$AQUI/provisionador/server.js" "$OPT/provisionador/server.js"

pon_imagen() { # fichero .env, imagen
  grep -v '^IMG_APP=' "$1" > "$1.nuevo"; echo "IMG_APP=$2" >> "$1.nuevo"
  chmod 600 "$1.nuevo"; mv "$1.nuevo" "$1"
}
sana() { # puerto
  local i
  for ((i=0; i<180; i+=3)); do curl -fsS -o /dev/null "http://127.0.0.1:$1/v1/health" 2>/dev/null && return 0; sleep 3; done
  return 1
}

hechas=0
for d in "$INST"/*/; do
  [ -f "$d/.env" ] || continue
  s=$(basename "$d"); d=${d%/}
  [ -z "$SOLO" ] || [ "$s" = "$SOLO" ] || continue
  if [ "$(jq -r '.status // ""' "$d/estado.json" 2>/dev/null)" != ready ]; then echo "== $s: no está en marcha, se salta"; continue; fi
  echo "== $s"
  anterior=$(sed -n 's/^IMG_APP=//p' "$d/.env" | head -1)
  puerto=$(sed -n 's/^PORT_APP=//p' "$d/.env" | head -1)
  dc() {
    if [ -f "$d/compose.proxy.yml" ]; then docker compose --project-directory "$d" -f "$d/compose.yml" -f "$d/compose.proxy.yml" "$@"
    else docker compose --project-directory "$d" -f "$d/compose.yml" "$@"; fi
  }

  "$OPT/bin/instancia" copia "$s" >/dev/null || die "$s: no se ha podido hacer la copia de seguridad; no se toca"
  echo "   copia de seguridad hecha"
  # El esquema se puede aplicar las veces que haga falta: solo añade lo que falte.
  dc exec -T db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q -f - < "$OPT/db/factuign-instalacion.sql" >> "$LOG" 2>&1 \
    || die "$s: ha fallado la actualización de la base de datos (ver $LOG); el programa sigue en la versión anterior"
  cp -p "$d/compose.yml" "$d/compose.yml.anterior"; cp -p "$d/gw.conf" "$d/gw.conf.anterior"
  cp "$OPT/plantillas/compose.yml" "$d/compose.yml"; cp "$OPT/plantillas/gw.conf" "$d/gw.conf"; chmod 644 "$d/gw.conf"
  if [ "${PROXY_MODE:-nginx}" = traefik ]; then
    # La parte que da la cara a internet no se vuelve atrás: no cambia con la versión del programa.
    cp "$OPT/plantillas/compose.traefik.yml" "$d/compose.proxy.yml"; cp "$OPT/plantillas/web.conf" "$d/web.conf"; chmod 644 "$d/web.conf"
    "$OPT/bin/instancia" proxy
  fi
  pon_imagen "$d/.env" "$NUEVA"
  dc up -d >> "$LOG" 2>&1 || true
  if sana "$puerto"; then
    echo "   actualizada y respondiendo"
    hechas=$((hechas+1))
  else
    echo "   NO responde: se vuelve a la versión anterior"
    cp -p "$d/compose.yml.anterior" "$d/compose.yml"; cp -p "$d/gw.conf.anterior" "$d/gw.conf"
    pon_imagen "$d/.env" "$anterior"
    dc up -d >> "$LOG" 2>&1 || true
    sana "$puerto" && echo "   $s vuelve a funcionar con la versión anterior" || echo "   ATENCIÓN: $s tampoco responde con la versión anterior"
    die "actualización detenida en $s. Las instalaciones siguientes no se han tocado. Mira: docker compose --project-directory $d logs app"
  fi
done

# Las altas nuevas usarán ya esta versión.
if [ -z "$SOLO" ]; then
  grep -v '^IMG_APP=' "$CONF" > "$CONF.nuevo"; printf 'IMG_APP=%q\n' "$NUEVA" >> "$CONF.nuevo"
  chmod 644 "$CONF.nuevo"; mv "$CONF.nuevo" "$CONF"
  systemctl restart factuign-provisionador
  echo "== Hecho: $hechas instalaciones actualizadas; las nuevas se crearán con $NUEVA"
else
  echo "== Hecho: $SOLO actualizada. Las altas nuevas siguen usando la versión anterior hasta que actualices todas."
fi
