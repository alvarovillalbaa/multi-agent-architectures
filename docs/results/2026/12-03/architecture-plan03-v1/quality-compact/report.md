# Comparación de arquitecturas

Fase **exploration**. Protocolo **quality-target**. Modelo **scripted-fixture/v1**.
Respuestas preparadas y reloj lógico. El resultado mide el funcionamiento del banco de pruebas.

| Brazo | Plan | Completados | Recuperados | Error | Sin medir | Acierto | Críticos | Gasto | Pendiente | Por intento | Por acierto | p50/p95 ms (n) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| direct | 9 | 9 | 0 | 0 | 0 | 66.7% | 0 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 11/16 (9) |
| single-review | 9 | 9 | 0 | 0 | 0 | 77.8% | 0 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 28/36 (9) |
| whiteboard | 9 | 9 | 0 | 0 | 0 | 88.9% | 0 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 24/27 (9) |
| dynamic | 9 | 9 | 0 | 0 | 0 | 66.7% | 0 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 26/29 (9) |

## Diferencias pareadas

| Comparación | Tareas | Discordantes a favor / en contra | Diferencia de acierto | IC 95% |
| --- | ---: | --- | ---: | --- |
| direct − single-review | 9 | 0 / 1 | -11.1% | muestra insuficiente |
| single-review − whiteboard | 9 | 0 / 1 | -11.1% | muestra insuficiente |
| single-review − dynamic | 9 | 1 / 0 | 11.1% | muestra insuficiente |

Frontera observada direct, whiteboard.
- instruction · direct
- goal · direct
- judge · whiteboard

La comparación por estrato, las ablaciones, los fallos, el camino crítico y las observaciones individuales están en [report.json](report.json).

## Decisión

Conservar el control mientras se obtiene confirmación pareada con respuestas de un proveedor.
