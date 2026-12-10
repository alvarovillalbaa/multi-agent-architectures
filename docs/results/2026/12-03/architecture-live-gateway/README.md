# Plan 03 · Primera campaña con proveedor

**Decisión.** La confirmación quedó inconclusa. En las tres tareas reservadas, la llamada directa, la revisión por un solo agente, el selector dinámico y el quórum acertaron 3 de 3. La llamada directa tuvo el menor coste medido entre los brazos con facturación resuelta y el menor p95 observado entre los cuatro. Se conserva como opción de partida para tareas comparables. [Informe de confirmación](confirmation/report.md) · [Selección y criterio sellados](live-selection.json)

| Brazo de confirmación | Aciertos | Coste estimado por acierto | p95 observado |
| --- | ---: | ---: | ---: |
| Llamada directa | 3/3 | $0,004204 | 3,68 s |
| Un agente con revisión | 3/3 | $0,011985 | 12,51 s |
| Selector dinámico | 3/3 | $0,009892 | 10,70 s |
| Quórum fijo | 3/3 | Pendiente por cancelaciones | 7,37 s |
| Regla simple gratuita | 0/3 | Indefinido | 0 s, reloj lógico |

El selector obtuvo la misma puntuación y un coste estimado por acierto 17,5 % menor que el control con revisión. El umbral predeclarado era 20 % y el tamaño fue de una tarea por estrato frente a las ocho requeridas para el intervalo. El p95 proviene de tres observaciones por brazo. No se promovió un ganador con esta muestra. [Diferencias pareadas y diagnósticos](confirmation/report.json)

| Estrato | Regla operativa para este tipo de caso |
| --- | --- |
| Instrucción | Empezar por una llamada directa cuando las restricciones ya están disponibles y la factibilidad se puede verificar. |
| Objetivo | Empezar por el control directo con un verificador de utilidad en casos como la agenda sintética. Evaluar coordinación cuando las dependencias y la evidencia estén repartidas. |
| Juez de evals | Empezar por el control directo para etiquetas deterministas. Evaluar revisión o escalado en una muestra nueva con mayor frecuencia de contradicciones críticas. |

Las tres reglas son puntos de partida del experimento. Cada estrato aportó un solo caso reservado. Para una réplica, usar una cohorte nueva de al menos ocho tareas por estrato y los tres brazos pagos prioritarios: directo, revisión y selector dinámico. Con el techo de $0,159744 por episodio de esta campaña, 24 tareas en tres brazos y una repetición reservan como máximo **$11,501568**. El techo sigue por debajo de los $15 de confirmación propuestos para un próximo ciclo aprobado. La ablación prioritaria compara la selección dinámica con el quórum fijo o con una revisión siempre activa, con la misma caja de herramientas y el mismo modelo. [Protocolo](../../../../references/architecture-plan03.md)

## Evidencia por fase

- **Calibración.** Seis ensayos completados, dos brazos y tres estratos. Gateway registró nueve generaciones con Gemini 4 Hydrogen y backend Google. La facturación confirmada fue $0,036480. [Informe](calibration/report.md) · [Calificación](calibration-qualified.json) · [Facturación](calibration-billing.json)
- **Exploración.** 24 ensayos, ocho brazos y tres tareas. Directo y los controles con herramientas y revisión acertaron 3/3. El selector dinámico y quórum acertaron 3/3. La cadena acertó 1/3. En los dos episodios con error de adaptador, Gateway informó fin por longitud sin tokens visibles en la llamada que falló. La política seleccionada para confirmación fue el selector dinámico. [Informe](exploration/report.md) · [Facturación y generaciones](exploration-billing.json)
- **Confirmación.** 15 ensayos sobre una tarea reservada de cada estrato. La reserva de $1,916928 cubrió el bloque de cinco brazos. El límite efectivo permitió un bloque con los dos controles y el quórum. [Plan](confirmation-plan.json) · [Informe](confirmation/report.md) · [Trazas](confirmation/runs.jsonl) · [Uso por llamada](confirmation/usage.csv) · [Cobertura](confirmation/coverage.csv)

## Calidad objetivo

El objetivo predeclarado fue 80 % de aciertos sobre ensayos programados. Se compararon dos límites de salida por petición en las mismas tres tareas de desarrollo. Cada nivel aportó nueve ensayos y los errores de ejecución entraron en el denominador.

| Brazo | 512 tokens | 1.024 tokens | Coste estimado de los tres ensayos al alcanzar el objetivo |
| --- | ---: | ---: | ---: |
| Llamada directa | 1/3 | 3/3 | $0,013066 |
| Un agente con revisión | 2/3 | 2/3 | Objetivo sin alcanzar |
| Selector dinámico | 1/3 | 3/3 | $0,028814 |

El nivel de 1.024 tokens alcanzó el objetivo con llamada directa y con el selector. El nivel de 512 tokens registró cinco errores de ejecución frente a uno con 1.024. La muestra permite comparar estos dos niveles en desarrollo. [Niveles y costes](quality-target.json) · [Informe de 512 tokens](quality-compact/report.md) · [Informe de 1.024 tokens](quality-full/report.md)

## Proveedor, límites y reanudación

El proxy HTTPS autorizado funcionó con `node --use-env-proxy`. La consulta autenticada a `/v1/credits` devolvió $15,093580 al inicio y $14,591834 al cierre para la cuenta de Gateway. El reparto por cartera asignó $3,01 a arquitecturas y usó como entrada $0 de crédito directo verificado. Los modelos GPT‑6.2 Sol y GPT‑6 Luna respondieron en el catálogo de OpenAI consultado con la clave del proyecto. Su inferencia directa y Decisions quedan por medir cuando corresponda pasar a ese proveedor. Todas las inferencias de esta campaña fueron a Gateway. [Reparto sellado](portfolio.json) · [Sondeo final](provider-metadata.json) · [Metadatos y tarifas de Hydrogen](https://vercel.com/ai-gateway/models/google/gemini-4-hydrogen) · [Sol](https://developers.openai.com/api/docs/models/gpt-6.2-sol) · [Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) · [Decisions](https://developers.openai.com/api/docs/guides/decisions)

Gateway confirmó **$0,462570** en 147 generaciones con Gemini 4 Hydrogen, backend Google y credenciales de Gateway. Se conservan **$0,128666** de reserva por seis peticiones de quórum canceladas sin identificador utilizable. El remanente conservador de arquitecturas fue **$2,418733**, calculado con el coste estimado del ledger de $0,462601 y la reserva pendiente. El gasto directo de OpenAI fue $0. [Conciliación de la campaña](campaign-billing.json)

El ledger compartido del ciclo está en `LAB/.research-ledgers/arch-plan03-2026-12-03.sqlite`. `bin/graph-gateway-billing.mjs` consulta las generaciones por identificador mediante GET, verifica modelo y backend y registra los despachos sin identificador. [Facturación y campos de conciliación](https://vercel.com/docs/ai-gateway/sdks-and-apis/rest-api#look-up-a-generation)

Las cinco ejecuciones contabilizaron 63 ensayos, 55 completados y ocho errores, con resultado registrado en todos los casos. Los cinco informes JSON se reconstruyeron byte a byte sin acceso al proveedor. La reanudación de la confirmación conservó los 63 ensayos, 153 intentos de llamada y seis reservas pendientes del ledger. La suite local pasó las 69 pruebas. [Verificación](verification.json) · [Conteo tras reanudar](resume-counts.json)

El Storage Guard midió 3,2 GiB libres frente a 31 GiB requeridos en el preflight de 1 GiB. La autorización del 17 de noviembre para LAB cubre esta ejecución acotada a los archivos de evidencia y al ledger local. La ejecución reutilizó las dependencias instaladas. [Política de almacenamiento de LAB](../../../../../../lab/docs/runbooks/lab-storage-exceptions.md)
