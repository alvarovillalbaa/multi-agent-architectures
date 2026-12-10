# Comparación de arquitecturas

Fase **calibration**. Protocolo **equal-budget**. Modelo **scripted-fixture/v1**.
Respuestas preparadas y reloj lógico. El resultado mide el funcionamiento del banco de pruebas.

| Brazo | Plan | Completados | Recuperados | Error | Sin medir | Acierto | Críticos | Gasto | Pendiente | Por intento | Por acierto | p50/p95 ms (n) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| direct | 9 | 9 | 0 | 0 | 0 | 77.8% | 0 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 10/16 (9) |
| single-tools | 9 | 9 | 0 | 0 | 0 | 77.8% | 0 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 11/17 (9) |

## Diferencias pareadas

| Comparación | Tareas | Discordantes a favor / en contra | Diferencia de acierto | IC 95% |
| --- | ---: | --- | ---: | --- |

Frontera observada direct.
- instruction · direct
- goal · direct
- judge · direct

La comparación por estrato, las ablaciones, los fallos, el camino crítico y las observaciones individuales están en [report.json](report.json).

## Decisión

Conservar el control mientras se obtiene confirmación pareada con respuestas de un proveedor.
