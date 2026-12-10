# Comparación de arquitecturas

Fase **exploration**. Protocolo **equal-budget**. Modelo **scripted-fixture/v1**.
Respuestas preparadas y reloj lógico. El resultado mide el funcionamiento del banco de pruebas.

| Brazo | Plan | Completados | Recuperados | Error | Sin medir | Acierto | Críticos | Gasto | Pendiente | Por intento | Por acierto | p50/p95 ms (n) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| board-race | 3 | 3 | 0 | 0 | 0 | 66.7% | 0 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 18/18 (3) |
| recover-tool | 3 | 3 | 3 | 0 | 0 | 66.7% | 0 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 5/5 (3) |

## Diferencias pareadas

| Comparación | Tareas | Discordantes a favor / en contra | Diferencia de acierto | IC 95% |
| --- | ---: | --- | ---: | --- |

Frontera observada recover-tool.
- instruction · recover-tool
- goal · board-race
- judge · recover-tool

La comparación por estrato, las ablaciones, los fallos, el camino crítico y las observaciones individuales están en [report.json](report.json).

## Decisión

Conservar el control mientras se obtiene confirmación pareada con respuestas de un proveedor.
