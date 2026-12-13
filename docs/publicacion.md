# Publicación pública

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
