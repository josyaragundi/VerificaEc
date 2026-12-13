# Publicación pública

La [aplicación publicada](https://verificaec-guayas.josyaragundip20.workers.dev/) usa el Worker `verificaec-guayas` y el [proyecto Supabase VerificaEc](https://supabase.com/dashboard/project/akjgxiomxacjlarowjgx). El catálogo inicial contiene 23 planes del Consejo Nacional Electoral con 349 páginas programáticas y 1.136 fragmentos. Su lista de fuentes se versiona en `python/ingestion/planes_2027.json`.

## GitHub y Cloudflare Workers Builds

El repositorio de destino es `josyaragundi/VerificaEc`. GitHub Actions ejecuta las validaciones de compilación, TypeScript y Python en `main` y en las solicitudes de cambios.

En **Settings → Builds** del Worker, conecta solo ese repositorio con rama de producción `main` y raíz `/`. Usa `pnpm run build:review` como comando de compilación y `pnpm --filter @verifica-ec/worker exec wrangler deploy --env review` como comando de despliegue. La instalación de la aplicación GitHub de Cloudflare requiere acceso del propietario o de un administrador autorizado del repositorio. [Integración oficial](https://developers.cloudflare.com/workers/ci-cd/builds/git-integration/github-integration/)

La compilación pública descarga el verificador desde el alojamiento de la revisión anterior y comprueba cada archivo contra las huellas SHA-256 del manifiesto de `scripts/`. Si el origen deja de servir algún archivo, restaura la exportación reproducible descrita en el [informe del piloto](verificador-piloto.md).

## Administración de documentos

El panel está en [/admin](https://verificaec-guayas.josyaragundip20.workers.dev/admin). Una persona con acceso al proyecto puede asignar `app_metadata.role = admin` a una cuenta confirmada de Supabase Auth. Para un registro manual todavía pendiente, puede reservar el rol en `verifica_private.pending_admin_activations`. La reserva se consume al confirmar el correo. Los permisos se aplican tanto en las políticas de Supabase como en la API de OCR. El panel renueva la sesión al abrirse. Si el permiso acaba de cambiar, pulsa **Actualizar permisos**.

Una copia idéntica al PDF oficial se valida por SHA-256. Las demás copias se analizan y permanecen disponibles para revisión privada. El chat utiliza como evidencia las páginas programáticas cotejadas del CNE.

## Ya implementado

- Metadata para buscadores y enlaces sociales.
- robots.txt, sitemap.xml y manifiesto web.
- Página pública de privacidad en /privacidad.html.
- Límite de consultas aplicado a chat, verificación de citas y contraste de afirmaciones.

## Requiere configuración en cuentas

- SMTP de Supabase para confirmaciones y recuperación fuera del equipo del proyecto.
- Turnstile de Cloudflare para registro y recuperación, cuando exista un sitio y una clave secreta autorizados.
- Alertas de Cloudflare y Supabase para errores, límites y cuota de Workers AI.
- Dominio propio. Se mantiene fuera de esta etapa por decisión de presupuesto.

No guardar claves en el repositorio. Las variables de Turnstile y SMTP deben configurarse como secretos o ajustes del proveedor.
