# Comparación de arquitecturas

Fase **exploration**. Protocolo **equal-budget**. Modelo **scripted-fixture/v1**.
Respuestas preparadas y reloj lógico. El resultado mide el funcionamiento del banco de pruebas.

| Brazo | Plan | Completados | Recuperados | Error | Sin medir | Acierto | Críticos | Gasto | Pendiente | Por intento | Por acierto | p50/p95 ms (n) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| team-lifecycle | 3 | 3 | 0 | 0 | 0 | 66.7% | 0 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 8/8 (3) |
| offer-assignment | 3 | 3 | 0 | 0 | 0 | 33.3% | 0 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 16/16 (3) |
| shared-queue | 3 | 3 | 0 | 0 | 0 | 33.3% | 0 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 13/13 (3) |

## Diferencias pareadas

| Comparación | Tareas | Discordantes a favor / en contra | Diferencia de acierto | IC 95% |
| --- | ---: | --- | ---: | --- |

Frontera observada team-lifecycle.
- instruction · team-lifecycle
- goal · shared-queue
- judge · team-lifecycle

La comparación por estrato, las ablaciones, los fallos, el camino crítico y las observaciones individuales están en [report.json](report.json).

## Decisión

Conservar el control mientras se obtiene confirmación pareada con respuestas de un proveedor.
