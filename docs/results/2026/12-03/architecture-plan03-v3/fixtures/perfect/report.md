# Comparación de arquitecturas

Fase **exploration**. Protocolo **equal-budget**. Modelo **scripted-fixture/v1**.
Respuestas preparadas y reloj lógico. El resultado mide el funcionamiento del banco de pruebas.

| Brazo | Plan | Completados | Recuperados | Error | Sin medir | Acierto | Críticos | Gasto | Pendiente | Por intento | Por acierto | p50/p95 ms (n) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| partial-join | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 15/15 (3) |
| tree | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 56/66 (3) |
| booking | 3 | 1 | 0 | 2 | 0 | 33.3% | 1 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 16/17 (3) |
| decisions-route | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 30/32 (3) |
| human-review | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 17/17 (3) |

## Diferencias pareadas

| Comparación | Tareas | Discordantes a favor / en contra | Diferencia de acierto | IC 95% |
| --- | ---: | --- | ---: | --- |

Frontera observada partial-join.
- instruction · partial-join
- goal · decisions-route
- judge · human-review

La comparación por estrato, las ablaciones, los fallos, el camino crítico y las observaciones individuales están en [report.json](report.json).

## Decisión

Conservar el control mientras se obtiene confirmación pareada con respuestas de un proveedor.
