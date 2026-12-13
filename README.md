# VerificaEC

[Privacidad y datos](https://verificaec-guayas.josyaragundip20.workers.dev/privacidad.html) · [Vista pública](https://verificaec-guayas.josyaragundip20.workers.dev)

Chat documental sobre los planes electorales de Guayas. En **Preguntar** puedes escribir «¿Qué proponen para prevenir inundaciones?» y continuar con «¿Y en Durán?». También puedes preguntar «Compara a Cynthia Viteri y Andrés Roche sobre transporte público». Pulsa Enter para enviar o Mayús + Enter para saltar de línea.

Cada respuesta documentada enlaza las páginas del CNE. **Ver fuentes** muestra los pasajes y resalta el texto elegido como respaldo. En **Planes de trabajo** puedes filtrar por territorio, buscar palabras en cualquier orden y ver las páginas incluidas. Pulsa un nombre para enfocar el chat en esa candidatura o **PDF** para abrir el documento oficial. En **Comparar propuestas**, elige dos candidaturas y un tema, revisa la pregunta y pulsa Enviar.

**Cómo funciona** explica los tres modos de consulta, la cobertura y las limitaciones. Durante una consulta como invitado, **En este chat** permite volver a cualquier pregunta de la conversación temporal. En móvil, estas opciones se encuentran en el menú lateral.

## Cuenta e historial

El chat comienza en modo temporal, incluso si ya has iniciado sesión. **Guardar chat** requiere una cuenta. Al entrar con correo y contraseña desde la conversación, vuelve a pulsar **Guardar chat** para confirmar el guardado. A partir de ese momento se guardan las nuevas consultas completadas de esa conversación. Si hay un chat temporal, mensajes sin guardar o un borrador, la aplicación pide confirmación antes de cambiar de chat. Recargar o cerrar la pestaña descarta el contenido temporal.

El historial permite buscar por título, reanudar, cambiar el nombre y eliminar conversaciones. **Nuevo chat** limpia el contexto y los filtros, y conserva los chats guardados en la cuenta. Para cerrar la sesión en este navegador o cambiar la contraseña abre **Mi cuenta**. En móvil, usa el menú de la esquina superior izquierda.

El registro y la recuperación usan [Supabase Auth](https://supabase.com/docs/guides/auth/passwords). Abre los enlaces de confirmación en el mismo navegador en que los solicitaste. Las redirecciones de revisión vuelven a la raíz de la web y a `/?recuperar=1`. El botón de Google solo aparece si Supabase informa que el proveedor está activo. El [correo predeterminado de Supabase](https://supabase.com/docs/guides/auth/auth-smtp) solo permite enviar a miembros del equipo. Antes del registro público, verifica el remitente del proyecto y la entrega de confirmaciones y recuperaciones a una cuenta ajena al equipo mediante SMTP. Nunca guardes credenciales del proveedor en el frontend.

El selector junto al campo de texto también permite **Verificar cita** (de 3 a 24 palabras) y **Contrastar afirmación**. Estos dos modos funcionan de forma independiente de la IA que redacta las respuestas del chat.

La publicación pública incluye metadata para compartir, manifiesto web, robots y sitemap. El detalle de lo que falta configurar en las cuentas externas está en [docs/publicacion.md](docs/publicacion.md).

## Web y Worker

Usa Node.js 24 LTS y pnpm 12.14.0. Ejecuta desde la raíz del repositorio.

```sh
pnpm install
pnpm dev
```

- Web en [127.0.0.1:5173](http://127.0.0.1:5173).
- Worker de Hono en [127.0.0.1:8787/health](http://127.0.0.1:8787/health). `GET /health` devuelve HTTP 200 y `{"status":"ok"}`.

`pnpm dev` ejecuta Vite y `wrangler dev --local` en paralelo. El Worker atiende `/health` y Vite dirige `/api` al Worker. Para consultar el catálogo remoto desde el entorno de desarrollo, coloca `SUPABASE_URL` y `SUPABASE_PUBLISHABLE_KEY` en `apps/worker/.dev.vars`. Ese archivo está ignorado. [Variables de entorno de Wrangler](https://developers.cloudflare.com/workers/wrangler/system-environment-variables/)

## Revisión en Cloudflare

El entorno `review` incluye un enlace a [Workers AI](https://developers.cloudflare.com/workers-ai/configuration/bindings/) para generar la respuesta con Llama 3.3 70B y un límite de 15 consultas de chat por minuto por dirección IP y ubicación de Cloudflare. La generación consume la [cuota de la cuenta](https://developers.cloudflare.com/workers-ai/platform/pricing/). Ante un error o una cuota agotada se muestran extractos de los planes. El Worker local no activa la IA remota. Una vez configurado el catálogo, permite probar el chat con esos extractos.

El entorno `review` sirve la web y `/api` desde el mismo Worker, con el catálogo alojado en Supabase. La clave publicable se configura en Cloudflare mediante `wrangler secret put SUPABASE_PUBLISHABLE_KEY --env review` desde `apps/worker`. Ejecuta `pnpm deploy:review` en la raíz para actualizar la vista pública. [Vista pública](https://verificaec-guayas.josyaragundip20.workers.dev) · [Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/)

## Bot de Telegram

El bot responde consultas documentales en chats privados y enlaza las páginas del CNE. Usa `/ayuda` para ver ejemplos y `/cita frase exacta` para cotejar 3 a 24 palabras. Conserva la candidatura y el tema del chat durante 45 minutos para seguimientos como «sobre seguridad». Usa `/start` para reiniciar el contexto.

1. Abre el [BotFather oficial](https://t.me/BotFather), envía `/newbot` y crea un bot nuevo. Telegram te dará un token privado. [Documentación de Telegram](https://core.telegram.org/bots/tutorial#obtain-your-bot-token)
2. En Windows PowerShell (el que ya trae Windows), con acceso de Wrangler al Worker `verificaec-guayas`, ejecuta desde la carpeta del proyecto. Desde la raíz del repositorio ejecuta:

   ```powershell
   powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\integrations\telegram\setup.ps1
   ```

   También puedes ejecutar el archivo directamente desde PowerShell con `.\integrations\telegram\setup.ps1` cuando ya estés dentro de `verifica-ec`.

3. Pega el token cuando la terminal muestre el campo de entrada oculta. El script valida el bot, guarda un secreto derivado en el Worker y registra el webhook. Abre el enlace `t.me` que aparece al final y envía `/start`.

El token de BotFather se usa solo en la terminal para autenticar la activación con Telegram. En Cloudflare queda únicamente la clave que valida las entregas del webhook. Corre el script de nuevo si rotas el token en BotFather. [Secretos de Workers](https://developers.cloudflare.com/workers/configuration/secrets/) · [Webhooks de Telegram](https://core.telegram.org/bots/api#setwebhook)

Para trasladar un bot que ya apunta a un dominio anterior de VerificaEC, usa `-ExpectedBot @nombre_del_bot -MigrateVerificaEC`. El script verifica el nombre con Telegram y solo admite dominios de despliegues previos del proyecto.

Si `TELEGRAM_WEBHOOK_SECRET` ya está configurado en Cloudflare, usa `-WebhookSecretFile` con un archivo local privado que contenga el mismo secreto. El script comprueba el Worker antes de registrar el webhook. Guarda ese archivo fuera de Git.

## Supabase remoto

El proyecto alojado usa la referencia `akjgxiomxacjlarowjgx`. Las migraciones se gestionan desde la raíz con una sesión de Supabase CLI autorizada para ese proyecto.

```sh
pnpm exec supabase migration list --remote=akjgxiomxacjlarowjgx
pnpm exec supabase db push --remote=akjgxiomxacjlarowjgx --skip-vault --yes
```

La web usa `electoral_catalog_with_coverage` para mostrar las páginas disponibles y el enlace al PDF de cada candidatura. `search_electoral_evidence` devuelve hasta cinco coincidencias, con un pasaje de hasta 48 palabras por plan. `verify_electoral_quote` busca citas de 3 a 24 palabras. Los fragmentos completos permanecen detrás del control de acceso.

La prueba `tests/private-history.sql` requiere una base de prueba con migraciones, planes y permisos de administrador. Simula dos identidades y un invitado, valida los reintentos, el aislamiento, las fuentes y el borrado en cascada y revierte la transacción. En local usa `pnpm exec supabase db query --file tests/private-history.sql`. No apliques el archivo de prueba como migración.

Para probar el cotejo literal, selecciona la candidatura de Susana Rita Santistevan Marzo y usa **Verificar cita** con «biogás y biometano a partir de residuos orgánicos». El enlace del resultado abre la página 23 del PDF del CNE. La ausencia de coincidencias se refiere únicamente a las secciones indexadas.

## Carga de planes

El manifiesto `python/ingestion/planes_2027.json` reúne los 23 PDF válidos de la carpeta aportada, de Prefectura del Guayas y de las alcaldías de Guayaquil y Durán. El archivo dañado indicado por el usuario quedó fuera del catálogo. Cada entrada registra el PDF oficial, su tamaño y las páginas programáticas seleccionadas. Las nueve incorporaciones más recientes tienen también la huella SHA-256 cotejada con la copia de Drive. La CLI descarga o reutiliza los PDF y genera SQL reproducible en `data/cne`.

Desde `/admin`, una cuenta administradora puede recibir PDF, DOC, DOCX, TXT, JPG, PNG y WebP en el bucket privado `source-documents`. Las copias exactas de un PDF oficial del CNE se comparan automáticamente por SHA-256 y pasan a `ready`. En los PDF se extrae el texto digital y se envían las páginas escaneadas o mixtas al OCR. Una imagen usa la indicación de página incluida en su nombre, por ejemplo `pagina-13.jpg`. Las transcripciones de copias distintas del PDF oficial se conservan en el panel privado para revisión. El chat cita únicamente el corpus oficial cotejado. El OCR consume cuota de Workers AI y conserva el archivo en estado `failed` si alguna página no se puede procesar. DOC y DOCX se pueden conservar como adjuntos privados. Convierte esos formatos a PDF para analizarlos.

```powershell
.\.venv\Scripts\python.exe -m python.ingestion --manifest python/ingestion/planes_2027.json --output data/cne --consulted-on 2026-12-10
```

Revisa los archivos `plan_*.sql` generados antes de enviarlos al destino. Cada archivo realiza una carga idempotente con su documento, páginas y fragmentos. Aplica un archivo con `pnpm exec supabase db query --remote=akjgxiomxacjlarowjgx --file <archivo.sql>`. La URL citada apunta al PDF del CNE.

Para los planes marcados `reviewed_ocr`, `python -m python.ocr` genera líneas candidatas a transcripción. La ingestión exige un archivo revisado en `data/cne/ocr-reviewed` con el SHA-256 del PDF y los fragmentos aprobados por página. La revisión visual conserva el número físico de página, aunque el PDF imprima otra numeración.

## Verificador semántico

La recuperación documental combina PostgreSQL en español con una alternativa semántica BGE-M3 cuando no hay coincidencias textuales. Si añades planes a la base, exporta a JSON el resultado de esta consulta para generar los vectores que falten.

```sql
select ch.id, ch.content
from public.document_chunks ch
join public.document_pages p on p.id = ch.document_page_id
join public.documents d on d.id = p.document_id
where d.consultation_enabled
  and d.processing_status = 'ready'
  and ch.embedding is null
order by ch.id;
```

Con `CLOUDFLARE_ACCOUNT_ID` y `CLOUDFLARE_API_TOKEN` en el entorno, ejecuta `python -m python.ingestion.embed --input data/cne/sin-vectores.json --output data/cne/vectores`. El comando crea lotes SQL pequeños. Aplícalos al mismo proyecto Supabase siguiendo el flujo de carga de planes.

En **Contrastar afirmación**, escribe una sola afirmación de al menos tres palabras. El buscador recupera evidencia y el navegador ejecuta mDeBERTa con ONNX Runtime Web. Se descargan unos 142 MB la primera vez que hay pasajes para evaluar. La búsqueda por tema y el cotejo literal funcionan sin descargar el modelo. El dictamen experimental se refiere a cada fragmento, con un enlace al PDF del CNE para revisar el contexto.

Por ejemplo, elige María Isabel Zambrano Álvarez y escribe «Se propone un programa de arborización urbana con metas anuales». Revisa el fragmento y la página 14 del plan. El catálogo abarca 23 planes, 349 páginas seleccionadas y 1.136 fragmentos.

Antes de publicar desde una copia nueva, prepara los artefactos ignorados por Git. Usa los pesos SafeTensors y el tokenizador de la [revisión evaluada de mDeBERTa](https://huggingface.co/MoritzLaurer/mDeBERTa-v3-base-mnli-xnli/tree/8adb042d524ecd5c26d3e3ba0e3fbcf7e2d0864c) en `data/verifier/mdeberta-xnli`, con el identificador de la revisión en `revision.txt`. Con los SQL del corpus preparados y las dependencias de Python instaladas, ejecuta `python -m python.inference.export_web`. El comando genera el manifiesto, el tokenizador y los pesos comprimidos en `apps/web/public/verifier/`. La selección de vocabulario depende del corpus. Vuelve a evaluar cada exportación antes de publicarla. [Informe de evaluación](docs/verificador-piloto.md)

## Python

El esqueleto se verificó con Python 3.12. En PowerShell, estos comandos crean el entorno y ejecutan la prueba de humo.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install pytest
.\.venv\Scripts\python.exe -m pytest python/tests
```

En macOS o Linux, usa `.venv/bin/python` en los comandos del entorno. La prueba importa los módulos sin descargar modelos. Puedes instalar la lista completa con `python -m pip install -r python/requirements.txt` desde el entorno activado. PaddleOCR y su runtime PaddlePaddle son opcionales.

## Comprobaciones de JavaScript y TypeScript

```sh
pnpm test
pnpm lint
pnpm format:check
pnpm typecheck
pnpm build
```

`.env.example` contiene los nombres de las variables de entorno con los valores vacíos. Si una fase posterior necesita credenciales locales, guárdalas en `.env` y mantén la clave `SUPABASE_SERVICE_ROLE_KEY` exclusivamente en código de servidor.

Consulta [la arquitectura](docs/arquitectura.md) para ver cómo se relacionan el buscador y el verificador documental.
