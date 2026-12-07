# Licencias de clientes: puesta en marcha

Pruebas gratuitas de 14 días del programa (rama `producto`), cada cliente en su instalación
independiente en el servidor nuevo. Este factuIGN es quien manda: guarda la lista, emite las
licencias, envía los correos, avisa, borra y cobra.

Mientras no se rellenen las variables de abajo, todo esto está apagado y factuIGN funciona
exactamente igual que antes.

## Orden de los pasos

1. **Base de datos.** Pegar `db/migrations/034_saas.sql` en el SQL Editor de Supabase.
2. **Tu usuario como administrador.** El panel exige que tu usuario figure en la tabla `users`
   con `role = 'admin'`. Compruébalo en el SQL Editor:
   ```sql
   select u.id, u.role, u.is_active, a.email from users u join auth.users a on a.id = u.id;
   ```
   Si no sales, insértate (cambia el correo):
   ```sql
   insert into users (id, tenant_id, role)
   select a.id, (select id from tenants order by created_at limit 1), 'admin'
   from auth.users a where a.email = 'TU_CORREO'
   on conflict (id) do update set role = 'admin';
   ```
3. **Cerrar el registro público** en Supabase → Authentication → Sign In / Providers →
   desactivar «Allow new users to sign up». Hoy está abierto.
4. **Claves de licencias.** `node scripts/generate-license-keys.js` (una sola vez). La privada
   va al `.env` de este factuIGN como `LICENSE_PRIVATE_KEY`; la pública
   (`keys/license-public.pem`) es la que pide el instalador del servidor nuevo.
5. **Servidor nuevo.** Seguir `deploy/README.md` de la rama `producto`
   (`sudo bash deploy/instalar-base.sh`). Al terminar dice los valores del paso siguiente.
6. **Variables** en `apps/instance/.env` de este factuIGN y reinicio:

   | Variable | Para qué |
   |---|---|
   | `LICENSE_PRIVATE_KEY` | Firmar las licencias. |
   | `SAAS_PROV_URL` | `https://prov.<dominio>` del servidor nuevo. |
   | `SAAS_PROV_SECRET` | Secreto compartido (lo genera el instalador). |
   | `SAAS_INSTANCE_DOMAIN` | Dominio de las instalaciones, p. ej. `app.ignaciojm.cloud`. |
   | `SAAS_FORM_ORIGINS` | Webs donde se permite el formulario, separadas por comas. Vacío = cualquiera. |
   | `SAAS_TERMS_URL` | Enlace a las condiciones de la prueba (sale en el formulario). |
   | `SAAS_NOTIFY_EMAIL` | Dónde recibes los avisos (si falta, `LEAD_NOTIFY_EMAIL`). |
   | `SAAS_TRIAL_DAYS` | Días de prueba. Por defecto 14. |
   | `SAAS_GRACE_DAYS` | Días entre el fin de la prueba y el borrado. Por defecto 0. |
   | `SAAS_MAX_SIGNUPS_DAY` | Tope de solicitudes al día. Por defecto 20. |
   | `SAAS_STRIPE_PRICE_ID` | Cuota mensual en Stripe (`price_…`). La pone «Preparar Stripe». |
   | `SAAS_STRIPE_PRICE_YEAR_ID` | Cuota anual (`price_…`). Vacía = solo pago mensual. |
   | `SAAS_SETUP_FEE` | Configuración inicial, una vez al contratar. Vacía o 0 = no se cobra. |
   | `SAAS_SETUP_FEE_YEARLY` | `on` = cobrarla también en el pago anual. |
   | `SAAS_STRIPE_WEBHOOK_SECRET` | Secreto de firma del webhook de licencias (`whsec_…`). |

7. **Stripe** (se puede dejar para después: sin él las licencias se activan a mano en el panel).
   - Con Stripe conectado en Configuración → Integraciones, en «Licencias» aparece la tarjeta
     «Precios de la suscripción» con el botón **«Preparar Stripe»**: crea en la cuenta el producto
     «OneWay», la cuota mensual y la anual, y el aviso de pagos hacia
     `/webhooks/stripe-saas`, y guarda `SAAS_STRIPE_PRICE_ID`, `SAAS_STRIPE_PRICE_YEAR_ID`,
     `SAAS_SETUP_FEE` y `SAAS_STRIPE_WEBHOOK_SECRET`. Solo crea lo que falta.
   - Valores de partida: 99 al mes, 950 al año y 350 de configuración inicial (una vez, al
     contratar; no se cobra en el pago anual salvo que se marque la casilla). Se cambian en la
     misma tarjeta; quien ya está suscrito sigue pagando lo que contrató.
   - Con cuota anual, el botón «Contratar» abre antes una página para elegir pago mensual o anual.
   - Activar el portal de clientes de Stripe (Settings → Billing → Customer portal) para que
     el cliente pueda cambiar la tarjeta.
8. **Formulario.** En el menú «Licencias» → «Formulario para la web» está el código para pegar.

## Qué pasa con cada cliente

| Momento | Qué ocurre |
|---|---|
| Rellena el formulario | Correo para confirmar. Sin confirmar no se crea nada; a los 7 días se borra la solicitud. |
| Confirma | Si hay sitio se crea su instalación (2-5 min) y recibe el acceso. Si no, lista de espera y aviso a ti. |
| Durante la prueba | Ve dentro del programa los días que le quedan. Correos a 7, 3 y 1 día con la fecha de borrado. |
| Termina la prueba | La instalación se bloquea. |
| Borrado | En la fecha prevista, **solo si hace más de 24 h que salió bien un aviso con esa fecha**. Si no salió, se avisa y se espera un día. Se borra todo y se le confirma por correo. Aquí queda solo la huella del correo (para no repetir prueba) y el informe del borrado. |
| Paga | Licencia de suscripción, desaparece la fecha de borrado, se crea el cliente y la factura (ya pagada) en este factuIGN. Cada cuota renueva la licencia. |
| No paga una cuota | Suspensión: no puede entrar, **sus datos se conservan**. Al pagar vuelve solo. Nunca se borra por impago. |

Desde el panel: entrar en su plataforma (queda anotado), activar o desactivar la licencia,
ampliar la prueba, reenviar el acceso, copiar el enlace de pago, copia de seguridad, parar,
arrancar y borrar todo (escribiendo el nombre de la instalación).

## Antes de abrir al público

- Condiciones de la prueba y política de privacidad publicadas, con el borrado a los 14 días y
  la mención de que el proveedor puede entrar en la instalación para dar soporte. Contrato de
  encargado del tratamiento para los clientes de pago. Conviene que lo revise un abogado.
- Ensayo completo con una instalación de prueba: alta desde el formulario, pago de prueba en
  Stripe, impago, caducidad y borrado.

## Wayp: el segundo producto del panel

El mismo panel lleva las licencias de **Wayp** (pestaña «Wayp» en `/licencias`). Comparte la tabla,
el ciclo de vida, los correos y el aviso de pagos de Stripe; tiene aparte su servidor de
instalaciones, su dominio y sus precios.

1. **Base de datos**: pega `db/migrations/036_saas_productos.sql` en Supabase. Sin ella OneWay
   sigue igual y la pestaña Wayp avisa de que falta.
2. **Servidor de Wayp**: en su VPS, `sudo bash deploy/instalar-base.sh` (repositorio de WAYP).
   Respóndele `https://factuign.ignaciojm.cloud` como servidor de licencias, la IP de este
   servidor como origen de las órdenes y la clave pública de `GET /v1/saas/public-key?product=wayp`.
3. **Variables** en `apps/instance/.env` (todas declaradas en `env.validation.ts`) y `pm2 restart 2`:

   | Variable | Para qué |
   |---|---|
   | `SAAS_WAYP_PROV_URL` | `https://prov.<dominio de Wayp>`. |
   | `SAAS_WAYP_PROV_SECRET` | Secreto del provisionador de ese VPS. |
   | `SAAS_WAYP_INSTANCE_DOMAIN` | Dominio de las instalaciones de Wayp. |
   | `SAAS_WAYP_LICENSE_PRIVATE_KEY` | Opcional: par de claves propio. Vacío = `LICENSE_PRIVATE_KEY`. |
   | `SAAS_WAYP_TRIAL_DAYS` | Opcional: días de prueba de Wayp. Vacío = los de OneWay. |
   | `SAAS_WAYP_DEFAULT_USERS` | Usuarios que incluye una licencia si no se indica. Por defecto 2. |
   | `SAAS_WAYP_STRIPE_PRICE_ID`, `…_PRICE_YEAR_ID`, `SAAS_WAYP_SETUP_FEE`, `…_SETUP_FEE_YEARLY` | Las rellena el botón «Preparar Stripe» de la pestaña Wayp. |

4. **Alta**: «Nueva instalación» en la pestaña Wayp. Se elige cuántos usuarios incluye y si nace
   **ya pagada** (N meses, sin fecha de borrado) o **en prueba**. El tope de usuarios va dentro de
   la licencia; «Cambiar usuarios» emite otra y se la entrega a la instalación. La cuota de Stripe
   no cambia sola al subir usuarios.
5. **Cobro y corte**: igual que OneWay. Cuota cobrada → licencia renovada y factura aquí; impago →
   suspensión (la instalación se bloquea en su siguiente comprobación; los datos se conservan).

Wayp no tiene formulario público de alta: solo se da de alta desde el panel.

