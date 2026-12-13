# Arquitectura de VerificaEC

`apps/web` es el único punto de interacción. La pantalla reúne las preguntas, el filtro de candidaturas y las fuentes con número de página. `apps/worker` expone `GET /api/catalog`, `POST /api/chat`, `POST /api/consult` y `GET /health`.

## Conversación

El navegador conserva los chats temporales en memoria. Para una pregunta de seguimiento envía al Worker la nueva pregunta y el contexto de búsqueda, que incluye tema, zona, identificadores de candidaturas y orden de aparición. El Worker vuelve a consultar Supabase y coteja la página y la URL con el catálogo. La petición del usuario nunca aporta pruebas documentales. Al pedir las fuentes del último mensaje, la interfaz puede reutilizar sus citas.

## Autenticación e historial privado

`GET /api/auth/config` entrega únicamente la URL y la clave publicable con prefijo `sb_publishable_`. El navegador usa Supabase Auth con PKCE. El cliente gestiona la sesión y envía el token a Supabase para las operaciones privadas. Al cerrar sesión o cambiar de cuenta, la interfaz descarta el historial en memoria y cancela la consulta en curso.

Cuando hay un borrador o una conversación temporal, el acceso con Google se abre en otra pestaña. El contenido permanece en memoria en la pestaña original. Supabase comunica los cambios de sesión entre pestañas del mismo origen. Los errores de retorno se traducen a mensajes locales sin mostrar los parámetros recibidos. Si la respuesta contiene un error se descarta cualquier código adjunto.

La primera pulsación de **Guardar chat** con sesión iniciada envía los turnos completos a `save_chat_turns`. El identificador del dueño proviene de `auth.uid()`. La función privada comprueba la sesión, bloquea la conversación, evita duplicados, resuelve los documentos y páginas y comprueba el texto de cada fragmento. El lote se inserta en una transacción. El usuario puede guardar hasta 200 chats de 100 consultas cada uno. Las lecturas, los cambios de título y los borrados aplican políticas RLS por propietario.

El historial conserva una copia privada de la respuesta, el modo, la candidatura y el contexto de cada turno. Al reabrir un chat se comprueban los índices y las URL de las fuentes y se restaura la copia sin generar una respuesta nueva. Este contenido procede del cliente y sirve solo para el historial personal. Nunca se trata como prueba documental, dato de entrenamiento ni respuesta autenticada para terceros.

## Generación de respuestas

Solo en `review`, el enlace `AI` envía a Workers AI la pregunta, el tema y hasta diez extractos con datos de la candidatura para generar una respuesta estructurada con `@cf/meta/llama-3.3-70b-instruct-fp8-fast`. El servidor enlaza cada punto con un pasaje real, comprueba una frase literal y descarta cifras ausentes de la fuente. Esas comprobaciones no aseguran por sí solas que la interpretación sea correcta. Si la IA no está disponible, el chat ofrece los fragmentos directamente. El modelo experimental de contraste sigue separado.

El endpoint limita la longitud de entrada a 350 caracteres, usa el límite de solicitudes `CHAT_LIMIT`, responde con `Cache-Control: no-store` y no persiste las conversaciones en Supabase. Al cambiar los enlaces, regenera los tipos desde la raíz con `pnpm --filter @verifica-ec/worker exec wrangler types src/review-env.d.ts --env review --env-interface ReviewEnv --include-runtime false --include-main-module false`.

## Consulta y verificación

- `packages/rag-engine` coordina la consulta extractiva. `packages/retrieval` usa búsqueda léxica de PostgreSQL en español y recurre a similitud semántica BGE-M3 con pgvector cuando la consulta textual queda sin coincidencias. `packages/citations` construye el enlace a la página del plan oficial. El cotejo literal conserva su propia búsqueda de frases.
- `packages/verification` comprueba la procedencia y el número de página de cada fragmento. En el modo de cita literal comprueba también que el texto solicitado coincide con el fragmento recuperado. En paralelo, `python/inference` ejecuta un clasificador piloto para paráfrasis sobre un codificador XLM-RoBERTa congelado. Los resultados del piloto se registran como parte del experimento privado en Supabase.
- `python/evaluation/retrieved.py` consulta el Worker con el texto de cada afirmación y la candidatura. Compara una referencia que acepta toda coincidencia con mDeBERTa ejecutado en CPU sobre el mismo pasaje.
- El modo experimental **Contrastar afirmación** usa el mismo buscador de la web. `apps/web/src/lib/verifier.worker.ts` ejecuta el modelo en el navegador bajo demanda y verifica las huellas SHA-256 de los archivos. `semantic.ts` decide si el fragmento respalda, contradice o carece de evidencia suficiente para evaluar la afirmación. Si el análisis se cancela o falla, se conservan las citas y sus enlaces.
- `electoral_catalog_with_coverage` devuelve el PDF oficial y los números físicos de página con fragmentos disponibles. La búsqueda ordena primero por términos distintos y conserva hasta 48 palabras consecutivas. El cotejo literal admite de 3 a 24 palabras y el Worker admite comillas exteriores al pegar la cita.

## Supabase remoto

- El catálogo enlaza candidatura, dignidad, jurisdicción y proceso electoral. Un documento registra la URL del CNE, su ruta de almacenamiento, página de origen, fecha de consulta y estado. Las páginas y fragmentos conservan la relación con el documento. Los fragmentos admiten vectores de 1024 dimensiones para BGE-M3 con un índice HNSW de distancia coseno.
- Los roles públicos pueden leer el catálogo electoral y los metadatos de documentos en estado `ready`. La función de búsqueda expone extractos breves de documentos seleccionados del CNE. Las tablas de páginas, fragmentos completos, trabajos de ingestión, datos de entrenamiento, experimentos y auditoría mantienen acceso directo restringido. Los perfiles y conversaciones de la base conservan sus políticas por propietario.
- `python/` reserva los puntos de entrada para la preparación documental, los datos, el entrenamiento, la inferencia y las métricas. Los directorios `experiments/` y `notebooks/` quedan preparados para trabajo local posterior.

[Conversación de referencia](https://chatgpt.com/share/6b1ee5b5-7bc8-83e9-95b9-f7afd88d7cd3)
