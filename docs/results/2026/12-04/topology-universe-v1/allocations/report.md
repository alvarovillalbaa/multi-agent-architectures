# Comparación de arquitecturas

Fase **exploration**. Protocolo **quality-target**. Modelo **google/gemini-4-hydrogen**.
Coste estimado a tarifa estándar sin caché a partir del uso comunicado. Las reservas pendientes aparecen por separado.

| Brazo | Plan | Completados | Recuperados | Error | Sin medir | Acierto | Críticos | Gasto | Pendiente | Por intento | Por acierto | p50/p95 ms (n) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| direct | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.015114 | $0.000000 | $0.005038 | $0.005038 | 2484/6518 (3) |
| single-review-inline | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.026768 | $0.000000 | $0.008923 | $0.008923 | 5598/8289 (3) |
| quorum-inline | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.027311 | $0.053438 | indefinido | indefinido | 3336/4098 (3) |
| offer-assignment-inline | 3 | 2 | 0 | 1 | 0 | 66.7% | 0 | $0.036611 | $0.000000 | $0.012204 | $0.018305 | 5740/6428 (3) |
| shared-queue-inline | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.027421 | $0.052670 | indefinido | indefinido | 6739/8177 (3) |
| human-escalation-inline | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.031212 | $0.000000 | $0.010404 | $0.010404 | 3315/5396 (3) |

## Diferencias pareadas

| Comparación | Tareas | Discordantes a favor / en contra | Diferencia de acierto | IC 95% |
| --- | ---: | --- | ---: | --- |

Frontera observada direct, human-escalation-inline.
- instruction · direct
- goal · direct
- judge · direct

La comparación por estrato, las ablaciones, los fallos, el camino crítico y las observaciones individuales están en [report.json](report.json).

## Decisión

Conservar el control mientras se obtiene confirmación pareada con respuestas de un proveedor.
