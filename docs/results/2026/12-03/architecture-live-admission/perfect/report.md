# Comparación de arquitecturas

Fase **exploration**. Protocolo **equal-budget**. Modelo **scripted-fixture/v1**.
Respuestas preparadas y reloj lógico. El resultado mide el funcionamiento del banco de pruebas.

| Brazo | Plan | Completados | Recuperados | Error | Sin medir | Acierto | Críticos | Gasto | Pendiente | Por intento | Por acierto | p50/p95 ms (n) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| team-lifecycle | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 5/5 (3) |
| offer-assignment | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 14/14 (3) |
| shared-queue | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 11/18 (3) |

## Diferencias pareadas

| Comparación | Tareas | Discordantes a favor / en contra | Diferencia de acierto | IC 95% |
| --- | ---: | --- | ---: | --- |

Frontera observada team-lifecycle.
- instruction · team-lifecycle
- goal · team-lifecycle
- judge · team-lifecycle

La comparación por estrato, las ablaciones, los fallos, el camino crítico y las observaciones individuales están en [report.json](report.json).

## Decisión

Conservar el control mientras se obtiene confirmación pareada con respuestas de un proveedor.
