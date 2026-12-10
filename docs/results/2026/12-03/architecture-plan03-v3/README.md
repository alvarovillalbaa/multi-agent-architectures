# Plan 03 · Campaña local v3

Se ejecutaron **1.074 ensayos de campaña con respuestas preparadas**, más 36 ensayos de fixtures de motor. El desarrollo cubre 24 tareas, 16 brazos y dos repeticiones. La selección quedó sellada antes de ejecutar el holdout de 36 tareas con dos repeticiones y tres brazos. La ruta de calidad objetivo usó dos niveles predeclarados sobre nueve tareas. El gasto en proveedores fue **$0**. [Desarrollo](development/report.md) · [Selección sellada](selection.json) · [Holdout](holdout/report.md) · [Calidad objetivo](quality-target.json) · [Piloto](pilot/report.md)

## Resultados y decisión

El finalista de desarrollo, `chain`, obtuvo 69/72 frente a 65/72 de `single-review` en el holdout preparado. La diferencia pareada fue **+5,6 puntos**, con un intervalo al 95 % de **−2,8 a +13,9 puntos**. Hubo cinco tareas con diferencia a favor y dos en contra al promediar sus repeticiones. El p95 lógico fue de 42 y 39 ms respectivamente y los dos brazos tuvieron cero fallos críticos. Las cifras caracterizan las respuestas del fixture. [Observaciones y pares](holdout/report.json)

| Tipo de tarea | Cadena | Un agente con revisión | Regla por contrastar con respuesta de proveedor |
| --- | ---: | ---: | --- |
| Instrucción | 22/24 | 19/24 | Usar el control en itinerarios simples. Probar coordinación cuando las restricciones de tramos estén repartidas. |
| Objetivo | 24/24 | 22/24 | Probar cadena cuando la cancelación active dependencias que deban propagar varios pasos. |
| Juez de evals | 23/24 | 24/24 | Priorizar un agente con revisión y un evaluador final independiente. Escalar desacuerdos críticos en un brazo dedicado. |

**Decisión provisional.** Conservar `single-review` como control común. La cadena y la regla por estrato quedan como hipótesis para confirmación. Desarrollar una comparación pareada fresca con el mejor control de cómputo equivalente. La confirmación tiene techo de $15 y se dimensionará con los límites de la calibración real.

La pizarra y su variante de resumen empataron en las 24 tareas de desarrollo preparadas. El selector dinámico perdió frente a la cadena fija y registró una diferencia de −2,1 puntos frente a la regla de enrutamiento. La búsqueda aleatoria y la guiada por resultados evaluaron seis candidatos y 144 ensayos de diseño por política. Ambas eligieron el bucle de crítica en esa prueba. Las diferencias de consejo frente a equipos independientes y de bucle frente a un agente con herramientas cambian varios factores y se tratan como contrastes diagnósticos. [Ablaciones, búsqueda, costes y desacuerdos](development/report.json)

## Cobertura y archivos

El catálogo contó 236.196 combinaciones sintácticas. Admitió 86.022 y rechazó 150.174 mediante reglas versionadas. El covering array materializó **373 configuraciones**, con cobertura de 827 interacciones admisibles de pares y triples prioritarios. Hay 240 firmas estructurales candidatas a equivalencia en la muestra. Se ejecutaron 16 brazos de desarrollo y cero brazos con proveedores. Cada manifiesto de campaña lleva el hash de este corpus de 69 tareas repartidas en nueve familias. [Catálogo](design/catalog.json) · [Especificaciones materializadas](design/structural-specs.jsonl) · [Corpus sellado](design/corpus.json)

| Entregable | Evidencia |
| --- | --- |
| Descubrimiento, fuentes e identidad del código | [Descubrimiento](../../../../discovery.md) · [Hash de código y calendario](development/plan.json) · [Replay histórico de 105 casos](historical-replay.json) |
| Grafos fijos, selección dinámica, jerarquía, aprobación simulada y fan-in parcial | [Registro](design/graphs.json) · [Trazas de fixtures](fixtures/perfect/runs.jsonl) |
| Parada por límite, respuesta tardía, falla recuperada y despacho incierto | [Lazo](fixtures/loop/runs.jsonl) · [Quórum](fixtures/quorum-late/runs.jsonl) · [Fallos y reintento](fixtures/default/runs.jsonl) · [Incidencia incierta](fixtures/uncertain/runs.jsonl) |
| Escrituras concurrentes y rechazo de nodos fuera del registro | [A antes que B](fixtures/default/runs.jsonl) · [B antes que A](fixtures/reverse/runs.jsonl) · [Parche rechazado](fixtures/bad-patch/runs.jsonl) |
| Exportaciones con estado, coste, Pareto, pares y cobertura | [Trazas](holdout/runs.jsonl) · [Uso](holdout/usage.csv) · [Cobertura](development/coverage.csv) · [Informe de holdout](holdout/report.json) |
| Comprobaciones de regresión | 61 tests del proyecto aprobados. Replay de 12 archivos y 1.110 ensayos con `fetch` deshabilitado y comparación binaria de cada informe. Reanudar el holdout conservó los 216 IDs y el mismo informe. [Pruebas del motor](../../../../../test/graph-bench.test.mjs) · [Comprobante](verification.json) · [Informe reconstruido](holdout-replayed.json) |

## Tramo de pago pendiente

El preflight del ejecutor devolvió `ENOTFOUND` para los endpoints oficiales de Gateway y OpenAI. Falló al resolver los hosts, antes de HTTP. Sigue pendiente verificar saldo consumible, identidad del proyecto, modelos accesibles, ruta de facturación y calidad y latencia de inferencia. Las pruebas scripted recorrieron ambos adaptadores Responses y el brazo Decisions. La primera calibración real validará sus formatos y parámetros. Para imputar el cargo a Gateway se requiere verificar las credenciales aplicables de la cuenta personal, ya que el proveedor puede incluir credenciales BYOK de equipo en sus solicitudes. [Preflight](provider-preflight.json) · [Credenciales BYOK de Gateway](https://vercel.com/docs/ai-gateway/authentication-and-byok/byok)

| Plan de calibración | Tareas / ensayos | Reserva máxima estimada |
| --- | ---: | ---: |
| Gemini 4 Hydrogen en Gateway | 9 / 18 | $0,958464 |
| GPT-6.2 Sol en OpenAI directo | 9 / 18 | $2,875392 |
| GPT-6 Luna en OpenAI directo | 9 / 18 | $0,143784 |

Cada estimación corresponde a una alternativa de calibración. El techo compartido de la fase es $3. La preferencia indicada es Gateway con crédito disponible primero y hasta $50 de OpenAI directo en la cartera. Para este plan sigue aplicando el techo total de $30. El siguiente paso es verificar el crédito desde el transporte del ejecutor y ejecutar solo el primer bloque financiado. [Estimación Gateway](gateway-estimate.json) · [Estimación Sol](openai-estimate.json) · [Estimación Luna](luna-estimate.json) · [Exploración Gateway](gateway-exploration-estimate.json) · [Exploración OpenAI](openai-exploration-estimate.json)

## Alcance del comprobante

La edición se hizo en el proyecto personal existente, sin dependencias nuevas. El Storage Guard midió 1,7 GiB libres frente a 31 GiB requeridos en el preflight de 1 GiB. La autorización LAB del 17 de noviembre permitió un trabajo acotado a menos de 100 MiB de archivos de campaña, sin instalaciones, compilaciones ni bases externas. El SQLite de cada campaña es su registro local de reanudación. Los barridos v1 y v2 se conservan como iteraciones previas. V2 corrigió el recuento declarado por estrato y la tarifa de reserva de calibración. V3 suma la regla de enrutamiento, un calendario adaptativo y el brazo separado de Decisions. [Autorización LAB](../../../../../../lab/docs/runbooks/lab-storage-exceptions.md)
