# Reglas para agentes en VerificaEC

- Usa el entorno local para desarrollar la interfaz y el Worker. El entorno `review` de Cloudflare sirve el catálogo y la consulta conectados al proyecto Supabase remoto `akjgxiomxacjlarowjgx`. Pide autorización explícita para conectar otros servicios remotos o hacer un despliegue separado de producción.
- Nunca incluyas secretos en commits, código, documentación o registros. Usa archivos de entorno ignorados y conserva `.env.example` con valores vacíos.
- Conserva las migraciones aplicadas. Escribe una nueva migración para cada cambio posterior.
- Mantén `packages/verification` independiente del RAG. La capa que orquesta las consultas debe poder ejecutar el mismo flujo con y sin verificación para compararlos.
- Aplica los mismos criterios a todas las candidaturas. Evita el sesgo político en los prompts y las respuestas. Distingue lo que dice el documento de una inferencia y cita la página que respalda cada afirmación.
- La interfaz de consulta, fuentes y resultados se desarrolla en `apps/web`.
- Publica fragmentos de las secciones programáticas cotejadas del CNE. Conserva la URL oficial y el número físico de página. Evita indexar fichas personales, firmas y anexos con datos de contacto.
- Las subidas administrativas se procesan después de registrar el enlace oficial del CNE. Las copias exactas se validan por SHA-256. El OCR de PDF escaneado e imágenes usa Workers AI y filtra líneas con posibles datos personales. Conserva la transcripción completa en privado y publica como evidencia solo las páginas programáticas que un administrador haya cotejado con el PDF del CNE.
