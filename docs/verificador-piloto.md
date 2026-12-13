# Piloto del verificador semántico

El piloto evalúa si un fragmento específico respalda, contradice o aporta evidencia insuficiente para una afirmación. El juicio se refiere al contenido del plan y a la evidencia seleccionada.

## Conjunto de evaluación

Se prepararon 66 afirmaciones, tres etiquetas por fragmento, a partir de 22 pasajes de 11 planes oficiales. Cada texto base se cotejó con la página física del PDF. La partición se hizo por documento para evitar que un mismo plan aparezca en dos conjuntos. Las afirmaciones se redactaron para este piloto y requieren una segunda revisión independiente antes de utilizarlas como conjunto de referencia definitivo.

| Partición     | Planes | Ejemplos |
| ------------- | -----: | -------: |
| Entrenamiento |      6 |       36 |
| Validación    |      2 |       12 |
| Prueba        |      3 |       18 |

## Resultado de prueba

Se entrenó una cabeza lineal sobre representaciones de XLM-RoBERTa base congelado. La referencia sin verificación acepta todas las afirmaciones. El umbral piloto exige una puntuación de al menos 0,65 y una ventaja de 0,15 sobre la segunda clase. [Modelo base](https://huggingface.co/FacebookAI/xlm-roberta-base)

| Condición                   | Exactitud | F1 macro | Respaldos erróneos | Abstenciones |
| --------------------------- | --------: | -------: | -----------------: | -----------: |
| Referencia sin verificación |    33,3 % |    0,167 |                 12 |            0 |
| Clasificador sin umbral     |    55,6 % |    0,554 |                  5 |            0 |
| Clasificador con umbral     |    33,3 % |    0,167 |                  0 |           18 |

El umbral dejó la cobertura de dictámenes concluyentes en 0 de 18. El siguiente experimento necesita más ejemplos anotados de contradicciones cercanas, especialmente cambios de cifras, lugares, plazos y alcance, y una nueva prueba reservada. Estas métricas corresponden a pares con evidencia preseleccionada. La evaluación de la recuperación y la generación de extremo a extremo sigue pendiente.

## Reproducción

Las anotaciones están en `data/verifier/pilot_annotations.json`. El modelo base se guardó en `data/verifier/xlm-roberta-base` con la revisión `e73636d4f797dec63c3081bb6ed5c7b0bb3f2089`. La carga usa los pesos SafeTensors locales y el conjunto permanece en el equipo durante el entrenamiento.

```powershell
.\.venv\Scripts\python.exe -m python.training --annotations data/verifier/pilot_annotations.json --manifest python/ingestion/planes_2027.json --pdf-dir data/cne --model-dir data/verifier/xlm-roberta-base --output data/verifier/xlm-pilot-v1
```

Los resultados y los parámetros aprendidos quedan en `evaluation.json` y `classifier.json`, respectivamente. La carga del registro usa `python -m python.training.register` para preparar un SQL idempotente con los ejemplos, la versión y las métricas. Los datos de evaluación de Supabase se guardan en las tablas privadas del proyecto.

## Segunda prueba reservada

La segunda prueba usa 27 afirmaciones sobre nueve fragmentos, de tres planes ausentes de las tres particiones del piloto. Incluye cambios cercanos de cifras, frecuencia, ubicación y alcance. Se comparó la cabeza XLM-RoBERTa con mDeBERTa multilingüe preentrenado para inferencia textual. Ambos usaron el mismo umbral de confianza y margen del piloto. [Modelo mDeBERTa](https://huggingface.co/MoritzLaurer/mDeBERTa-v3-base-mnli-xnli)

| Modelo               | Aciertos sin umbral | F1 macro sin umbral | Abstenciones con umbral | Respaldos erróneos con umbral |
| -------------------- | ------------------: | ------------------: | ----------------------: | ----------------------------: |
| XLM-RoBERTa piloto   |            19 de 27 |               0,672 |                      27 |                             0 |
| mDeBERTa multilingüe |            27 de 27 |               1,000 |                       1 |                             0 |

La abstención de mDeBERTa correspondió a un caso cuya etiqueta era evidencia insuficiente. La prueba utiliza afirmaciones redactadas para el experimento y evidencia preseleccionada. El siguiente control es una evaluación independiente con evidencia recuperada por la aplicación en consultas completas.

Las anotaciones de prueba están en `data/verifier/benchmark-v2-annotations.json` y el resultado detallado en `data/verifier/benchmark-v2/comparison.json`. La revisión de mDeBERTa es `8adb042d524ecd5c26d3e3ba0e3fbcf7e2d0864c`.

```powershell
.\.venv\Scripts\python.exe -m python.evaluation.compare --prior-annotations data/verifier/pilot_annotations.json --benchmark-annotations data/verifier/benchmark-v2-annotations.json --manifest python/ingestion/planes_2027.json --pdf-dir data/cne --pilot-head data/verifier/xlm-pilot-v1/classifier.json --pilot-model data/verifier/xlm-roberta-base --nli-model data/verifier/mdeberta-xnli --output data/verifier/benchmark-v2/comparison.json
```

## Prueba con recuperación en la web

Se redactaron 27 afirmaciones para nueve planes que quedaron fuera de ambos experimentos anteriores. Cada plan aportó un caso respaldado, uno contradictorio y uno con información insuficiente según el pasaje de referencia. Siete de estos planes tenían solo una página indexada. Cada petición a la web envió la afirmación y la candidatura. El modelo local recibió únicamente el primer fragmento devuelto y la afirmación.

| Búsqueda                        | Página esperada | Pasaje de referencia completo | Aciertos de mDeBERTa | F1 macro |
| ------------------------------- | --------------: | ----------------------------: | -------------------: | -------: |
| Inicial                         |           27/27 |                          3/27 |                22/27 |    0,819 |
| Fragmentos de hasta 48 palabras |           27/27 |                         24/27 |                25/27 |    0,927 |
| Prioridad a términos distintos  |           27/27 |                         26/27 |                26/27 |    0,963 |

El cotejo del pasaje completo incluye la puntuación tras normalizar espacios y ligaduras. La referencia que acepta cualquier coincidencia como respaldo acertó 9 de 27 casos. Se trata de una referencia artificial para el experimento. La web pública presenta coincidencias documentales.

El modelo final identificó los nueve respaldos, ocho de las nueve contradicciones y los nueve casos de evidencia insuficiente. Clasificó como insuficiente la afirmación de que las tarifas preferenciales se reservaban exclusivamente a productores rurales, aunque el fragmento enumera otros beneficiarios. Ninguna predicción quedó por debajo del umbral de abstención. Las búsquedas vacías cuentan como evidencia insuficiente y se registran aparte.

Se repitieron las mismas afirmaciones al ajustar la búsqueda. El resultado final mide una regresión sobre estos ejemplos. Para estimar la calidad en uso abierto hacen falta consultas nuevas, revisión independiente de las etiquetas y pruebas sin filtro de candidatura.

Para repetir la prueba desde la raíz, conserva las anotaciones locales de las tres rondas, los PDF y transcripciones revisadas, el informe de la segunda ronda y los pesos de mDeBERTa. Los datos y modelos de `data/` se excluyen de Git. El comando consulta la web de revisión y guarda un informe nuevo con las respuestas y métricas.

```powershell
.\.venv\Scripts\python.exe -m python.evaluation.retrieved --output data/verifier/benchmark-v3/repeticion.json
```

## Versión para el navegador

La cuarta ronda usó 30 afirmaciones redactadas para diez páginas nuevas de diez planes previamente conocidos. Se reservó una página por plan y se comprobó que ninguna hubiera servido para las anotaciones anteriores. Cada página aportó una afirmación de cada clase. El mismo evaluador preparó y comprobó las etiquetas. Sigue pendiente una revisión por otra persona.

La API pública recuperó la página esperada en 30 de 30 consultas filtradas por candidatura y en 27 de 30 entre las cinco primeras coincidencias sin filtro. El ensayo de clasificación usó los resultados filtrados y ejecutó la versión WebAssembly en Node.js, con el tokenizador compacto y los pesos ONNX cuantizados por canal.

| Etiqueta de referencia | Respaldo | Contradicción | Evidencia insuficiente |
| ---------------------- | -------: | ------------: | ---------------------: |
| Respaldo               |        9 |             0 |                      1 |
| Contradicción          |        0 |             9 |                      1 |
| Evidencia insuficiente |        0 |             0 |                     10 |

El modelo acertó 28 de los 30 casos. En los dos errores se abstuvo de concluir sobre la frecuencia de la capacitación en oficios y el uso turístico de la Aerovía. La versión web utiliza un umbral de 0,80 y se abstiene de respaldar afirmaciones con cifras ausentes del fragmento o con diferencias en determinados marcadores de negación y exclusión. La prueba mide concordancia con pasajes breves de una muestra pequeña. No evalúa el cumplimiento futuro de una propuesta ni su viabilidad.

Las anotaciones están en `data/verifier/benchmark-v4-annotations.json`. El directorio local `data/verifier/benchmark-v4/` conserva las respuestas en `retrieval.json` y las decisiones en `scored.json`. Supabase guarda el resumen y la huella de la versión evaluada. Los diez planes escaneados incorporan 47 páginas adicionales con fragmentos revisados sobre las imágenes originales.
