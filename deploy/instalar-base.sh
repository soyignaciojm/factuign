#!/usr/bin/env bash
# =====================================================================
# instalar-base.sh — prepara este servidor para alojar instalaciones de clientes.
#
# Se ejecuta UNA vez (se puede repetir sin miedo: no toca las instalaciones que existan):
#
#   sudo bash deploy/instalar-base.sh
#
# Hace: comprobaciones, programas necesarios, imagen del programa, certificado, nginx,
# servicio que recibe las órdenes de factuIGN (provisionador) y una prueba completa.
# No toca ningún otro servicio que ya esté en el servidor (por ejemplo, otro Supabase).
#
# Si los puertos 80 y 443 ya los atiende un Traefik en Docker (por ejemplo, el de Dokploy),
# lo detecta y trabaja detrás de él: no instala nginx ni certbot, y de Traefik solo hace dos
# cosas: conectarlo a una red nueva (sin reiniciarlo) y añadir UN fichero a su carpeta de
# configuración dinámica. Los certificados los pide Traefik.
#
# Todas las preguntas se pueden contestar por adelantado con variables de entorno:
#   DOMINIO, CERT_MODE (subdominio|comodin), LE_EMAIL, MAIN_IP, CONTROL_PLANE_URL,
#   MAX_INSTANCES, PROVIDER_NAME, PROVIDER_EMAIL, CLAVE_PUBLICA (ruta al .pem),
#   CLOUDFLARE_TOKEN (solo con CERT_MODE=comodin), AUTOPRUEBA (si|no)
# Con Traefik, además (todas tienen valor por defecto):
#   TRAEFIK_CONTAINER, TRAEFIK_RESOLVER (letsencrypt), TRAEFIK_DYNAMIC (carpeta de ficheros
#   dinámicos), PROXY_NET (fi-proxy), PROXY_SUBNET (10.210.0.0/24), PROXY_GATEWAY (10.210.0.1)
# =====================================================================
set -euo pipefail
umask 022

AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$AQUI/.." && pwd)"
ETC=/etc/factuign
OPT=/opt/factuign
CONF="$ETC/base.conf"

# Versiones fijadas de los servicios de cada instalación.
IMG_POSTGRES_DEF=supabase/postgres:17.6.1.136
IMG_GOTRUE_DEF=supabase/gotrue:v2.199.0
IMG_POSTGREST_DEF=postgrest/postgrest:v14.18
IMG_STORAGE_DEF=supabase/storage-api:v1.98.7
IMG_NGINX_DEF=nginx:1.27-alpine

titulo() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
ok()     { printf '   bien: %s\n' "$*"; }
aviso()  { printf '   AVISO: %s\n' "$*"; }
die()    { printf '\nERROR: %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "hay que ejecutarlo como root (sudo bash deploy/instalar-base.sh)"
[ -f "$REPO/docker/Dockerfile" ] || die "no encuentro el código del programa en $REPO"
[ -f "$REPO/db/factuign-instalacion.sql" ] || die "falta db/factuign-instalacion.sql (genéralo con: node db/build-install-sql.js)"

# Valores de una ejecución anterior, si la hay. Lo que venga por entorno manda.
ENTORNO=$(export -p)
# shellcheck disable=SC1090
[ -r "$CONF" ] && . "$CONF"
eval "$ENTORNO"

pregunta() { # variable texto [valor por defecto]
  local var=$1 texto=$2 def=${3:-} actual=${!1:-} resp
  [ -n "$actual" ] && def=$actual
  if [ -t 0 ]; then
    read -r -p "   $texto${def:+ [$def]}: " resp || true
    resp=${resp:-$def}
  else
    resp=$def
  fi
  [ -n "$resp" ] || die "falta un dato obligatorio: $var"
  printf -v "$var" '%s' "$resp"
}

# ── 1. Comprobaciones ────────────────────────────────────────────────
titulo "1. Comprobaciones"
. /etc/os-release
[[ "${ID:-}" == ubuntu || "${ID:-}" == debian ]] || die "este instalador está hecho para Ubuntu o Debian (aquí: ${PRETTY_NAME:-desconocido})"
ok "sistema: $PRETTY_NAME"
MEM_MB=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
[ "$MEM_MB" -ge 3500 ] || die "hacen falta al menos 4 GB de memoria (hay $MEM_MB MB)"
DISK_MB=$(df -Pm / | awk 'NR==2 {print $4}')
[ "$DISK_MB" -ge 20000 ] || die "hacen falta al menos 20 GB libres en disco (hay $DISK_MB MB)"
ok "memoria: $MEM_MB MB · disco libre: $DISK_MB MB"

# Los puertos 80 y 443 tienen que estar libres, en manos de nginx o en manos de un Traefik en Docker.
PROXY_MODE=nginx
traefik_en_puerto() { # puerto → nombre del contenedor Traefik que lo publica, si lo hay
  command -v docker >/dev/null || return 0
  docker ps --filter "publish=$1" --format '{{.Names}} {{.Image}}' 2>/dev/null | awk 'tolower($2) ~ /traefik/ {print $1; exit}'
}
for p in 80 443; do
  quien=$(ss -Hltnp "sport = :$p" 2>/dev/null | grep -o 'users:(("[^"]*' | head -1 | sed 's/.*"//' || true)
  if [ -n "$quien" ] && [ "$quien" != nginx ]; then
    t=$(traefik_en_puerto "$p")
    [ -n "$t" ] || die "el puerto $p lo ocupa «$quien». Las instalaciones necesitan que los puertos 80 y 443 los atienda nginx o un Traefik en Docker. Si es la pasarela de otro servicio (por ejemplo Supabase), muévela a otro puerto antes de seguir."
    [ -z "${TRAEFIK_CONTAINER:-}" ] || [ "$TRAEFIK_CONTAINER" = "$t" ] || [ "$p" = 80 ] || die "los puertos 80 y 443 los publican contenedores distintos ($TRAEFIK_CONTAINER y $t)"
    TRAEFIK_CONTAINER=$t; PROXY_MODE=traefik
  fi
done
if [ "$PROXY_MODE" = traefik ]; then
  [ "$(traefik_en_puerto 80)" = "$TRAEFIK_CONTAINER" ] && [ "$(traefik_en_puerto 443)" = "$TRAEFIK_CONTAINER" ] \
    || die "Traefik ($TRAEFIK_CONTAINER) tiene que atender los dos puertos, 80 y 443"
  TRAEFIK_RESOLVER=${TRAEFIK_RESOLVER:-letsencrypt}
  PROXY_NET=${PROXY_NET:-fi-proxy}; PROXY_SUBNET=${PROXY_SUBNET:-10.210.0.0/24}; PROXY_GATEWAY=${PROXY_GATEWAY:-10.210.0.1}
  if [ -z "${TRAEFIK_DYNAMIC:-}" ]; then
    # La carpeta del servidor que Traefik lee como configuración dinámica.
    TRAEFIK_DYNAMIC=$(docker inspect "$TRAEFIK_CONTAINER" --format '{{range .Mounts}}{{.Source}}{{"\n"}}{{end}}' | grep -m1 '/dynamic$' || true)
    [ -n "$TRAEFIK_DYNAMIC" ] || TRAEFIK_DYNAMIC=/etc/dokploy/traefik/dynamic
  fi
  [ -d "$TRAEFIK_DYNAMIC" ] || die "no encuentro la carpeta de configuración dinámica de Traefik ($TRAEFIK_DYNAMIC). Indícala con TRAEFIK_DYNAMIC=/ruta"
  CERT_MODE=subdominio
  ok "los puertos 80 y 443 los atiende Traefik ($TRAEFIK_CONTAINER): se trabaja detrás de él, sin nginx ni certbot"
else
  ok "puertos 80 y 443 disponibles para nginx"
fi

# ── 2. Datos ─────────────────────────────────────────────────────────
titulo "2. Datos de la instalación"
echo "   Cada cliente tendrá una dirección del tipo  https://<cliente>.DOMINIO"
pregunta DOMINIO "Dominio de las instalaciones (ej.: app.midominio.com)"
[[ "$DOMINIO" =~ ^[a-z0-9]([a-z0-9-]*\.)+[a-z]{2,}$ ]] || die "dominio no válido: $DOMINIO"
if [ "$PROXY_MODE" = traefik ]; then
  echo "   Certificados: los pide Traefik, uno por cliente (resolvedor «$TRAEFIK_RESOLVER»)."
  LE_EMAIL=${LE_EMAIL:-no-se-usa@$DOMINIO}
else
  echo "   Certificados: «subdominio» pide uno por cliente (no necesita nada más);"
  echo "   «comodin» usa uno solo para todos, pero exige que el DNS esté en Cloudflare."
  pregunta CERT_MODE "Modo de certificado (subdominio|comodin)" subdominio
  [[ "$CERT_MODE" == subdominio || "$CERT_MODE" == comodin ]] || die "modo de certificado no válido"
  pregunta LE_EMAIL "Correo para los avisos de Let's Encrypt"
fi
pregunta CONTROL_PLANE_URL "Dirección de tu factuIGN (el que gestiona las licencias)" "https://factuign.ignaciojm.cloud"
CONTROL_PLANE_URL=${CONTROL_PLANE_URL%/}
pregunta MAIN_IP "IP pública del servidor de tu factuIGN (solo esa IP podrá dar órdenes)"
[[ "$MAIN_IP" =~ ^[0-9a-fA-F:.]+$ ]] || die "IP no válida"
# Cada instalación gasta unos 0,7 GB. En un servidor compartido con otros servicios, menos sitio.
MAX_DEF=15; [ "$PROXY_MODE" = traefik ] && MAX_DEF=8
pregunta MAX_INSTANCES "Número máximo de instalaciones de clientes" "$MAX_DEF"
[[ "$MAX_INSTANCES" =~ ^[0-9]+$ ]] || die "el máximo debe ser un número"
pregunta PROVIDER_NAME "Tu nombre comercial (se enseña al cliente como contacto)"
pregunta PROVIDER_EMAIL "Tu correo de contacto para los clientes"

mkdir -p "$ETC"; chmod 755 "$ETC"
LICENSE_PUBLIC_KEY_FILE="$ETC/licencia-publica.pem"
if [ -n "${CLAVE_PUBLICA:-}" ]; then
  [ -r "$CLAVE_PUBLICA" ] || die "no puedo leer $CLAVE_PUBLICA"
  install -m 644 "$CLAVE_PUBLICA" "$LICENSE_PUBLIC_KEY_FILE"
fi
if [ ! -s "$LICENSE_PUBLIC_KEY_FILE" ]; then
  [ -t 0 ] || die "falta la clave pública de licencias: pásala con CLAVE_PUBLICA=/ruta/al/fichero.pem"
  echo "   Pega la clave PÚBLICA de licencias (la que genera factuIGN; empieza por -----BEGIN PUBLIC KEY-----)"
  echo "   y termina con una línea que solo tenga un punto:"
  : > "$LICENSE_PUBLIC_KEY_FILE.nuevo"
  while IFS= read -r linea; do [ "$linea" = "." ] && break; printf '%s\n' "$linea" >> "$LICENSE_PUBLIC_KEY_FILE.nuevo"; done
  mv "$LICENSE_PUBLIC_KEY_FILE.nuevo" "$LICENSE_PUBLIC_KEY_FILE"; chmod 644 "$LICENSE_PUBLIC_KEY_FILE"
fi
openssl pkey -pubin -in "$LICENSE_PUBLIC_KEY_FILE" -noout 2>/dev/null || die "la clave pública de licencias no es válida ($LICENSE_PUBLIC_KEY_FILE)"
ok "clave pública de licencias correcta"

# ── 3. Programas ─────────────────────────────────────────────────────
titulo "3. Programas necesarios"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
if [ "$PROXY_MODE" = traefik ]; then
  apt-get install -y -qq jq curl openssl ca-certificates iproute2 util-linux sudo nodejs >/dev/null
  ok "jq y node instalados (nginx y certbot no hacen falta con Traefik)"
else
  apt-get install -y -qq nginx certbot jq curl openssl ca-certificates iproute2 util-linux sudo nodejs >/dev/null
  ok "nginx, certbot, jq y node instalados"
fi

DOCKER_NUEVO=no
if ! command -v docker >/dev/null; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL "https://download.docker.com/linux/$ID/gpg" -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/$ID $VERSION_CODENAME stable" > /etc/apt/sources.list.d/docker.list
  apt-get update -qq
  apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin >/dev/null
  DOCKER_NUEVO=si
fi
docker compose version >/dev/null 2>&1 || die "falta «docker compose» (instala el paquete docker-compose-plugin)"
ok "docker: $(docker --version | cut -d, -f1)"

# La configuración de Docker solo se escribe si lo acabamos de instalar: cambiarla obliga a
# reiniciarlo y eso pararía lo que ya esté funcionando en el servidor.
if [ "$DOCKER_NUEVO" = si ] && [ ! -f /etc/docker/daemon.json ]; then
  cat > /etc/docker/daemon.json <<'JSON'
{
  "log-driver": "json-file",
  "log-opts": { "max-size": "10m", "max-file": "3" },
  "default-address-pools": [ { "base": "10.200.0.0/16", "size": 24 } ]
}
JSON
  systemctl restart docker
  ok "docker configurado (registro rotado y 256 redes disponibles)"
elif [ ! -f /etc/docker/daemon.json ] || ! grep -q default-address-pools /etc/docker/daemon.json; then
  aviso "Docker ya estaba instalado y no se toca su configuración. Con la que trae admite unas 30 redes: suficiente para $MAX_INSTANCES instalaciones si no hay muchas más cosas en el servidor."
fi

if [ "$(swapon --noheadings --show=NAME | wc -l)" = 0 ] && [ ! -e /swapfile ]; then
  fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
  ok "memoria de intercambio de 4 GB creada"
fi

# ── 4. Ficheros del servidor ─────────────────────────────────────────
titulo "4. Ficheros"
id factuprov >/dev/null 2>&1 || useradd --system --home-dir /var/lib/factuprov --shell /usr/sbin/nologin factuprov
install -d -m 755 -o root -g root "$OPT" "$OPT/bin" "$OPT/plantillas" "$OPT/db" "$OPT/provisionador"
install -d -m 700 -o root -g root /srv/factuign /srv/factuign/instances /srv/factuign/copias
chmod 711 /srv/factuign /srv/factuign/instances
install -d -m 750 -o root -g root /var/log/factuign
install -d -m 750 -o factuprov -g factuprov /var/lib/factuprov /var/lib/factuprov/solicitudes
[ "$PROXY_MODE" = traefik ] || install -d -m 755 /var/www/letsencrypt /var/www/factuign

install -m 755 -o root -g root "$AQUI/bin/instancia" "$OPT/bin/instancia"
install -m 644 -o root -g root "$AQUI"/plantillas/* "$OPT/plantillas/"
install -m 644 -o root -g root "$REPO/db/factuign-instalacion.sql" "$OPT/db/factuign-instalacion.sql"
install -m 644 -o root -g root "$AQUI/provisionador/server.js" "$OPT/provisionador/server.js"
ln -sfn "$OPT/bin/instancia" /usr/local/sbin/instancia
ok "guion «instancia», plantillas y esquema copiados a $OPT"

[ "$PROXY_MODE" = traefik ] || cat > /var/www/factuign/__parada.html <<'HTML'
<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Instalación no disponible</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,sans-serif;background:linear-gradient(135deg,#0f172a,#1e293b);color:#e2e8f0}
main{max-width:30rem;margin:1.5rem;padding:2rem;border-radius:1.25rem;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.14);backdrop-filter:blur(14px)}
h1{font-size:1.25rem;margin:0 0 .75rem}p{margin:0;line-height:1.55;color:#cbd5e1}</style></head>
<body><main><h1>Esta instalación no está disponible ahora mismo</h1>
<p>Puede estar actualizándose o en pausa. Vuelve a intentarlo en unos minutos; si sigue igual, escribe a tu proveedor.</p></main></body></html>
HTML

# ── 5. Imágenes ──────────────────────────────────────────────────────
titulo "5. Imagen del programa y servicios (tarda unos minutos la primera vez)"
VERSION=$(git -C "$REPO" rev-parse --short HEAD 2>/dev/null || echo manual)
IMG_APP="factuign-producto:$(date +%Y%m%d)-$VERSION"
docker build -q -f "$REPO/docker/Dockerfile" -t "$IMG_APP" "$REPO" >/dev/null || die "no se ha podido construir la imagen del programa (repite con: docker build -f docker/Dockerfile $REPO)"
ok "imagen del programa: $IMG_APP"
IMG_POSTGRES=${IMG_POSTGRES:-$IMG_POSTGRES_DEF}; IMG_GOTRUE=${IMG_GOTRUE:-$IMG_GOTRUE_DEF}
IMG_POSTGREST=${IMG_POSTGREST:-$IMG_POSTGREST_DEF}; IMG_STORAGE=${IMG_STORAGE:-$IMG_STORAGE_DEF}; IMG_NGINX=${IMG_NGINX:-$IMG_NGINX_DEF}
for img in "$IMG_POSTGRES" "$IMG_GOTRUE" "$IMG_POSTGREST" "$IMG_STORAGE" "$IMG_NGINX"; do
  docker image inspect "$img" >/dev/null 2>&1 || docker pull -q "$img" >/dev/null || die "no se ha podido descargar $img"
done
ok "servicios descargados"

# ── 6. Configuración ─────────────────────────────────────────────────
titulo "6. Configuración"
{
  echo "# Generado por instalar-base.sh el $(date -Is). Se puede editar a mano."
  for v in DOMINIO CERT_MODE LE_EMAIL MAIN_IP CONTROL_PLANE_URL MAX_INSTANCES PROVIDER_NAME PROVIDER_EMAIL \
           LICENSE_PUBLIC_KEY_FILE IMG_APP IMG_POSTGRES IMG_GOTRUE IMG_POSTGREST IMG_STORAGE IMG_NGINX; do
    printf '%s=%q\n' "$v" "${!v}"
  done
  printf 'PORT_BASE=%q\nMIN_MEM_MB=%q\nMIN_DISK_MB=%q\nREPO=%q\n' "${PORT_BASE:-21000}" "${MIN_MEM_MB:-1200}" "${MIN_DISK_MB:-5000}" "$REPO"
  printf 'PROXY_MODE=%q\n' "$PROXY_MODE"
  if [ "$PROXY_MODE" = traefik ]; then
    for v in TRAEFIK_CONTAINER TRAEFIK_RESOLVER TRAEFIK_DYNAMIC PROXY_NET PROXY_SUBNET PROXY_GATEWAY; do printf '%s=%q\n' "$v" "${!v}"; done
  fi
} > "$CONF.nuevo"
chmod 644 "$CONF.nuevo"; mv "$CONF.nuevo" "$CONF"
ok "$CONF"

SECRETO="$ETC/provisionador.env"
if [ ! -s "$SECRETO" ]; then
  ( umask 077; printf 'PROV_SECRET=%s\nPROV_PORT=4900\n' "$(openssl rand -hex 32)" > "$SECRETO" )
fi
# Dónde escucha: solo en este servidor, o (con Traefik) en la puerta de la red por la que Traefik llega a él.
ESCUCHA=127.0.0.1
if [ "$PROXY_MODE" = traefik ]; then
  "$OPT/bin/instancia" proxy || die "no se ha podido crear la red $PROXY_NET ($PROXY_SUBNET) o conectar Traefik a ella. Si ese rango ya se usa en el servidor, elige otro con PROXY_SUBNET y PROXY_GATEWAY."
  ok "red $PROXY_NET creada y Traefik conectado a ella (sin reiniciarlo)"
  ESCUCHA=$PROXY_GATEWAY
fi
grep -v '^PROV_HOST=' "$SECRETO" > "$SECRETO.nuevo" || true
printf 'PROV_HOST=%s\n' "$ESCUCHA" >> "$SECRETO.nuevo"
chmod 600 "$SECRETO.nuevo"; mv "$SECRETO.nuevo" "$SECRETO"
chmod 600 "$SECRETO"; chown root:root "$SECRETO"

# El provisionador no tiene permisos propios: solo puede lanzar, como root, este único guion.
echo 'factuprov ALL=(root) NOPASSWD: /opt/factuign/bin/instancia' > /etc/sudoers.d/factuprov.nuevo
chmod 440 /etc/sudoers.d/factuprov.nuevo
visudo -cf /etc/sudoers.d/factuprov.nuevo >/dev/null || die "la regla de sudo no es válida"
mv /etc/sudoers.d/factuprov.nuevo /etc/sudoers.d/factuprov

cat > /etc/systemd/system/factuign-provisionador.service <<UNIT
[Unit]
Description=factuIGN - provisionador de instalaciones de clientes
After=network-online.target docker.service
Wants=network-online.target

[Service]
User=factuprov
Group=factuprov
EnvironmentFile=$SECRETO
ExecStart=/usr/bin/node $OPT/provisionador/server.js
Restart=always
RestartSec=3
# No matar las altas en marcha al reiniciar el servicio: terminan solas.
KillMode=process

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable -q factuign-provisionador
systemctl restart factuign-provisionador
sleep 1
curl -fsS -o /dev/null "http://$ESCUCHA:4900/health" || die "el provisionador no arranca (journalctl -u factuign-provisionador)"
ok "provisionador en marcha (escucha en $ESCUCHA, no en internet)"

if [ "$PROXY_MODE" = traefik ]; then
  # Si alguien vuelve a crear el contenedor de Traefik (una actualización de Dokploy), pierde la
  # conexión a la red de las instalaciones. Esto la repone sola en un par de minutos.
  cat > /etc/systemd/system/factuign-proxy.service <<UNIT
[Unit]
Description=factuIGN - mantiene Traefik conectado a la red de las instalaciones
After=docker.service

[Service]
Type=oneshot
ExecStart=$OPT/bin/instancia proxy
UNIT
  cat > /etc/systemd/system/factuign-proxy.timer <<'UNIT'
[Unit]
Description=factuIGN - comprueba la conexión de Traefik cada 2 minutos

[Timer]
OnBootSec=1min
OnUnitActiveSec=2min

[Install]
WantedBy=timers.target
UNIT
  systemctl daemon-reload
  systemctl enable -q --now factuign-proxy.timer
  ok "comprobación automática de la conexión de Traefik cada 2 minutos"
fi

# ── 7. Salida a internet y certificados ──────────────────────────────
titulo "7. Salida a internet y certificado"
PROV_HOST="prov.$DOMINIO"
IP_AQUI=$(curl -fsS -4 --max-time 8 https://api.ipify.org 2>/dev/null || true)
IP_DNS=$(getent ahostsv4 "$PROV_HOST" | awk 'NR==1 {print $1}' || true)
if [ -z "$IP_DNS" ]; then
  die "$PROV_HOST no resuelve. Crea en el DNS un registro comodín:  *.$DOMINIO  →  A  ${IP_AQUI:-<IP de este servidor>}  y vuelve a ejecutar el instalador."
fi
[ -z "$IP_AQUI" ] || [ "$IP_DNS" = "$IP_AQUI" ] || aviso "$PROV_HOST apunta a $IP_DNS y este servidor parece ser $IP_AQUI: si el certificado falla, revisa el registro DNS *.$DOMINIO"

if [ "$PROXY_MODE" = traefik ]; then
  # Un único fichero en la carpeta de Traefik. Solo publica el provisionador, y solo para la IP de factuIGN.
  F="$TRAEFIK_DYNAMIC/factuign-prov.yml"
  cat > "$F.nuevo" <<YAML
# factuIGN: órdenes al provisionador de instalaciones. Generado por instalar-base.sh.
# Solo entra la IP de factuIGN, y además cada orden va firmada.
http:
  routers:
    factuign-prov:
      rule: "Host(\`$PROV_HOST\`)"
      entryPoints:
        - websecure
      middlewares:
        - factuign-prov-ip
      service: factuign-prov
      tls:
        certResolver: $TRAEFIK_RESOLVER
  middlewares:
    factuign-prov-ip:
      ipAllowList:
        sourceRange:
          - "$MAIN_IP"
  services:
    factuign-prov:
      loadBalancer:
        servers:
          - url: "http://$PROXY_GATEWAY:4900"
YAML
  chmod 644 "$F.nuevo"; mv "$F.nuevo" "$F"
  ok "Traefik: añadido $F (https://$PROV_HOST solo admite a $MAIN_IP)"

  if command -v ufw >/dev/null && ufw status | grep -q '^Status: active'; then
    ufw allow in on fi-proxy0 to "$PROXY_GATEWAY" port 4900 proto tcp >/dev/null
    ok "cortafuegos: Traefik puede llegar al provisionador (solo desde la red $PROXY_NET)"
  fi

  # Traefik pide el certificado la primera vez que ve la dirección. Desde aquí debe responder
  # «prohibido» (403): hay certificado, la ruta existe y esta máquina no es la IP autorizada.
  echo "   esperando a que Traefik obtenga el certificado de $PROV_HOST (hasta 2 minutos)..."
  c=000
  for ((i=0; i<120; i+=5)); do
    c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 8 --resolve "$PROV_HOST:443:127.0.0.1" "https://$PROV_HOST/health" || true)
    [[ "$c" == 403 || "$c" == 200 ]] && break
    sleep 5
  done
  if [[ "$c" == 403 || "$c" == 200 ]]; then ok "certificado emitido y ruta activa (respuesta $c)"
  else aviso "https://$PROV_HOST todavía no responde con certificado válido (respuesta ${c:-ninguna}). Mira el registro de Traefik: docker logs --tail 50 $TRAEFIK_CONTAINER"; fi
else
V=/etc/nginx/sites-enabled
[ -d "$V" ] || die "no existe $V (nginx no usa la disposición habitual de Ubuntu)"
grep -q 'sites-enabled' /etc/nginx/nginx.conf || die "nginx.conf no carga $V"

# Primero solo el puerto 80, para poder pedir el certificado.
cat > "$V/factuign-00-base.conf" <<NGINX
# factuIGN: base de las instalaciones de clientes. Generado por instalar-base.sh.
server {
  listen 80;
  server_name *.$DOMINIO;
  location /.well-known/acme-challenge/ { root /var/www/letsencrypt; }
  location / { return 404; }
}
NGINX
nginx -t 2>/dev/null || die "la configuración de nginx no es válida (nginx -t)"
systemctl enable -q nginx; systemctl reload nginx || systemctl restart nginx

if [ "$CERT_MODE" = comodin ]; then
  CERT_DIR="/etc/letsencrypt/live/$DOMINIO"
  if [ ! -f "$CERT_DIR/fullchain.pem" ]; then
    apt-get install -y -qq python3-certbot-dns-cloudflare >/dev/null
    CF="$ETC/cloudflare.ini"
    if [ ! -s "$CF" ]; then
      pregunta CLOUDFLARE_TOKEN "Token de Cloudflare con permiso para editar el DNS de la zona"
      ( umask 077; printf 'dns_cloudflare_api_token = %s\n' "$CLOUDFLARE_TOKEN" > "$CF" )
    fi
    certbot certonly --dns-cloudflare --dns-cloudflare-credentials "$CF" -d "$DOMINIO" -d "*.$DOMINIO" \
      --non-interactive --agree-tos -m "$LE_EMAIL" || die "no se ha podido obtener el certificado comodín"
  fi
else
  CERT_DIR="/etc/letsencrypt/live/$PROV_HOST"
  [ -f "$CERT_DIR/fullchain.pem" ] || certbot certonly --webroot -w /var/www/letsencrypt -d "$PROV_HOST" \
    --non-interactive --agree-tos -m "$LE_EMAIL" || die "no se ha podido obtener el certificado de $PROV_HOST"
fi
ok "certificado: $CERT_DIR"

install -d -m 755 /etc/letsencrypt/renewal-hooks/deploy
printf '#!/bin/sh\nsystemctl reload nginx\n' > /etc/letsencrypt/renewal-hooks/deploy/factuign-nginx.sh
chmod 755 /etc/letsencrypt/renewal-hooks/deploy/factuign-nginx.sh

cat > "$V/factuign-00-base.conf" <<NGINX
# factuIGN: base de las instalaciones de clientes. Generado por instalar-base.sh.

# Cualquier subdominio que no sea de una instalación existente: no hay nada.
server {
  listen 80;
  server_name *.$DOMINIO;
  location /.well-known/acme-challenge/ { root /var/www/letsencrypt; }
  location / { return 404; }
}
server {
  listen 443 ssl;
  server_name *.$DOMINIO;
  ssl_certificate     $CERT_DIR/fullchain.pem;
  ssl_certificate_key $CERT_DIR/privkey.pem;
  return 404;
}

# Órdenes de factuIGN al provisionador: solo desde su IP, y además cada orden va firmada.
server {
  listen 443 ssl;
  server_name $PROV_HOST;
  ssl_certificate     $CERT_DIR/fullchain.pem;
  ssl_certificate_key $CERT_DIR/privkey.pem;

  allow $MAIN_IP;
  deny all;

  client_max_body_size 64k;
  location / {
    proxy_pass http://127.0.0.1:4900;
    proxy_http_version 1.1;
    proxy_read_timeout 900s;
  }
}
NGINX
if ! nginx -t 2>/dev/null; then nginx -t || true; die "la configuración de nginx no es válida"; fi
systemctl reload nginx
ok "nginx configurado: https://$PROV_HOST solo admite a $MAIN_IP"

if command -v ufw >/dev/null && ufw status | grep -q '^Status: active'; then
  ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null
  ok "cortafuegos: puertos 80 y 443 abiertos"
else
  aviso "no hay cortafuegos activo (ufw). Las instalaciones solo abren puertos en 127.0.0.1, pero conviene activarlo dejando 22, 80 y 443."
fi
fi # fin de la parte de nginx

# ── 8. Prueba completa ───────────────────────────────────────────────
pregunta AUTOPRUEBA "¿Hacer ahora una prueba completa (crea una instalación, la comprueba y la borra)? (si|no)" si
if [ "$AUTOPRUEBA" = si ]; then
  titulo "8. Prueba completa (2-4 minutos)"
  P=prueba-interna
  if [ -d "/srv/factuign/instances/$P" ]; then "$OPT/bin/instancia" borrar "$P" "$P" >/dev/null || true; fi
  "$OPT/bin/instancia" solicitud "$P" "prueba@$DOMINIO" "Prueba interna" "Prueba interna" >/dev/null
  if ! "$OPT/bin/instancia" crear "$P" >/dev/null; then
    tail -n 25 /var/log/factuign/instancias.log >&2 || true
    die "la instalación de prueba ha fallado; arriba están las últimas líneas del registro. Se ha dejado sin borrar para poder mirarla (instancia estado $P)."
  fi
  ok "instalación de prueba creada"
  fallo=0
  if [ "$PROXY_MODE" = traefik ]; then
    echo "   esperando al certificado de $P.$DOMINIO (hasta 3 minutos)..."
    for ((i=0; i<180; i+=5)); do
      [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 8 "https://$P.$DOMINIO/v1/health" || true)" = 200 ] && break
      sleep 5
    done
  fi
  comprueba() { # texto código-esperado dirección
    local c; c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$3" || true)
    if [ "$c" = "$2" ]; then ok "$1"; else aviso "$1 → esperaba $2 y responde $c"; fallo=1; fi
  }
  comprueba "el programa responde por su dirección pública"        200 "https://$P.$DOMINIO/v1/health"
  comprueba "la pantalla de entrada carga"                          200 "https://$P.$DOMINIO/"
  comprueba "la base de datos NO es accesible desde internet"       404 "https://$P.$DOMINIO/rest/v1/tenants"
  comprueba "los ficheros no se pueden listar desde internet"       404 "https://$P.$DOMINIO/storage/v1/bucket"
  reg=$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 -X POST -H 'Content-Type: application/json' \
    -d '{"email":"intruso@example.com","password":"Intruso-12345678"}' "https://$P.$DOMINIO/auth/v1/signup" || true)
  if [[ "$reg" =~ ^4 ]]; then ok "nadie puede registrarse por su cuenta"; else aviso "el registro público responde $reg: NO debería admitirse"; fallo=1; fi
  comprueba "sin licencia válida, el programa está bloqueado"       403 "https://$P.$DOMINIO/v1/clients"
  if "$OPT/bin/instancia" enlace "$P" recovery | jq -e '.url | startswith("http")' >/dev/null; then ok "enlace de acceso del titular generado"; else aviso "no se ha podido generar el enlace de acceso"; fallo=1; fi
  if "$OPT/bin/instancia" borrar "$P" "$P" | jq -e '.deleted == true' >/dev/null; then ok "instalación de prueba borrada sin dejar restos"; else aviso "el borrado ha dejado restos (mira /var/log/factuign/borrados.log)"; fallo=1; fi
  [ "$fallo" = 0 ] || aviso "alguna comprobación no ha salido como se esperaba: revísala antes de dar de alta clientes."
fi

# ── Resumen ──────────────────────────────────────────────────────────
titulo "Hecho"
cat <<FIN
   Este servidor ya puede alojar instalaciones en  https://<cliente>.$DOMINIO  (máximo $MAX_INSTANCES).
   Salida a internet: $PROXY_MODE.

   Ahora, en tu factuIGN (fichero .env), pon estos valores y reinícialo:

     SAAS_PROV_URL=https://$PROV_HOST
     SAAS_INSTANCE_DOMAIN=$DOMINIO
     SAAS_PROV_SECRET=<el valor de PROV_SECRET>

   El valor de PROV_SECRET no se enseña en pantalla. Léelo con:
     sudo grep PROV_SECRET $SECRETO

   Órdenes útiles en este servidor:  instancia listar · instancia capacidad · instancia estado <cliente>
   Registro: /var/log/factuign/instancias.log · borrados: /var/log/factuign/borrados.log
FIN
