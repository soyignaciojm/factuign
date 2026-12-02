# Servidor de instalaciones de clientes

Todo lo de esta carpeta se instala en el **VPS nuevo**. Cada cliente recibe una instalación
completa y separada: su base de datos, su servicio de sesiones, sus ficheros, su red y sus
claves. Ninguna instalación comparte nada con otra.

```
factuIGN (tu servidor actual) ──órdenes firmadas──> https://prov.DOMINIO ──> provisionador ──sudo──> instancia
                                                                                                      │
cliente ──> https://<cliente>.DOMINIO ──> nginx ──> pila docker «fi-<cliente>» (db, auth, rest, storage, gw, app)
```

| Fichero | Qué es |
|---|---|
| `instalar-base.sh` | Prepara el servidor (una vez). Se puede repetir. |
| `bin/instancia` | Crea, para, arranca, copia y borra instalaciones. También se usa a mano. |
| `provisionador/server.js` | Servicio que recibe las órdenes de factuIGN y llama a `instancia`. |
| `plantillas/` | Pila docker y configuración de nginx de cada instalación. |
| `actualizar.sh` | Pone una versión nueva del programa en todas las instalaciones. |

## Antes de empezar

1. **DNS**: un registro comodín `*.app.tudominio.com → A → IP del VPS nuevo`.
2. **Puertos 80 y 443** libres, en manos de nginx o en manos de un Traefik en Docker (por
   ejemplo, el de Dokploy; ver «Servidor con Traefik» más abajo). Si los ocupa otra cosa, hay
   que moverla antes; el instalador se detiene y lo dice.
3. **Clave pública de licencias**: en tu factuIGN, `node scripts/generate-license-keys.js`
   genera el par. La privada se queda en tu factuIGN (`LICENSE_PRIVATE_KEY`); la pública es
   la que pide el instalador.
4. **El código** en el VPS nuevo, por ejemplo en `/opt/factuign-src` (clave de despliegue de
   GitHub de solo lectura, rama `producto`).

## Instalar

```bash
cd /opt/factuign-src
sudo bash deploy/instalar-base.sh
```

Pregunta el dominio, el modo de certificado, la IP de tu factuIGN y el máximo de
instalaciones; al final hace una prueba completa (crea una instalación, comprueba que la
base de datos no se ve desde internet, que nadie puede registrarse y que el borrado no deja
restos) y dice qué tres valores poner en el `.env` de tu factuIGN.

Certificados: `subdominio` (por defecto) pide uno por cliente al crearlo y no necesita nada;
`comodin` usa uno solo, pero el DNS tiene que estar en Cloudflare.

## Servidor con Traefik (Dokploy)

Si los puertos 80 y 443 ya los atiende un contenedor de Traefik, el instalador lo detecta solo
y trabaja detrás de él. No instala nginx ni certbot, no reinicia Traefik ni Docker y no toca
ningún servicio que ya exista. Lo único que hace con Traefik:

- crea una red docker propia, `fi-proxy` (`10.210.0.0/24`), y conecta Traefik a ella en
  caliente. No usa la red de Dokploy, para que las instalaciones de clientes no puedan ver
  los demás servicios del servidor;
- añade **un** fichero, `factuign-prov.yml`, a la carpeta de configuración dinámica de Traefik
  (`/etc/dokploy/traefik/dynamic`): publica el provisionador en `https://prov.DOMINIO` solo
  para la IP de tu factuIGN.

Cada instalación lleva un contenedor más, `web`, que es lo único que Traefik alcanza: deja
pasar el programa, el inicio de sesión y las descargas con enlace firmado; la base de datos
no se publica. Los certificados los pide Traefik, uno por cliente (con el resolvedor
`letsencrypt`; se cambia con `TRAEFIK_RESOLVER`). Let's Encrypt limita los certificados
nuevos por dominio y semana: no es problema con altas normales, sí lo sería creando y
borrando decenas de instalaciones seguidas.

Si una actualización de Dokploy vuelve a crear el contenedor de Traefik, este pierde la
conexión a `fi-proxy`; un temporizador (`factuign-proxy.timer`) la repone en dos minutos.
A mano: `instancia proxy`.

Para deshacerlo todo: borrar las instalaciones, `systemctl disable --now
factuign-provisionador factuign-proxy.timer`, quitar `factuign-prov.yml` de la carpeta de
Traefik, y `docker network disconnect fi-proxy dokploy-traefik` + `docker network rm fi-proxy`.

En un servidor compartido con otros servicios la memoria manda: el máximo por defecto baja
a 8 instalaciones (cada una gasta unos 0,7 GB).

## Uso a mano

```bash
instancia listar
instancia capacidad
instancia estado acme
instancia parar acme            # los datos se conservan
instancia arrancar acme
instancia copia acme            # /srv/factuign/copias/acme/<fecha>/
instancia enlace acme recovery  # enlace para que el titular fije su contraseña
instancia borrar acme acme      # BORRA TODO; hay que repetir el nombre
```

Alta a mano (lo normal es que la haga factuIGN):

```bash
instancia solicitud acme titular@acme.com "Ana Pérez" "Acme SL" /ruta/licencia.txt
instancia crear acme
```

## Dónde está cada cosa

| Ruta | Contenido |
|---|---|
| `/etc/factuign/base.conf` | Dominio, máximo de instalaciones, versiones. Editable. |
| `/etc/factuign/provisionador.env` | Secreto compartido con factuIGN (solo root). |
| `/srv/factuign/instances/<cliente>/` | Todo lo de un cliente: `.env` con sus claves, `db/`, `storage/`, `data/`. |
| `/srv/factuign/copias/<cliente>/` | Copias de seguridad. Se borran con la instalación. |
| `/var/log/factuign/instancias.log` | Registro de altas y operaciones. |
| `/var/log/factuign/borrados.log` | Una línea por borrado, con la comprobación de que no queda nada. |

## Seguridad

- El provisionador escucha solo en `127.0.0.1`; nginx solo deja pasar a la IP de tu
  factuIGN y cada orden va firmada (HMAC con marca de tiempo y número de un solo uso).
- El provisionador no tiene permisos sobre Docker: solo puede ejecutar, por `sudo`, el guion
  `instancia`, que valida el nombre de la instalación antes de hacer nada.
- De cada instalación solo se publican en internet el programa, el inicio de sesión y las
  descargas con enlace firmado. La base de datos (`/rest/v1`) no se publica.
- El programa corre sin privilegios, con el disco en solo lectura salvo su carpeta `data/`.
- El registro público está desactivado: los usuarios solo los crea el servidor.

## Actualizar

```bash
cd /opt/factuign-src && git pull
sudo bash deploy/actualizar.sh prueba-cliente   # primero una
sudo bash deploy/actualizar.sh                  # luego todas
```

Hace copia de cada instalación antes de tocarla y vuelve atrás si no responde.

## Sin probar todavía

Estos ficheros se han escrito y revisado, pero **no se han ejecutado en un servidor con
Docker**. El primer `instalar-base.sh` es el ensayo: si la prueba completa del final falla,
el registro `/var/log/factuign/instancias.log` dice en qué paso.
