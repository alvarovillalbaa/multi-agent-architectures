# Comparación de arquitecturas

Fase **confirmation**. Protocolo **equal-budget**. Modelo **scripted-fixture/v1**.
Respuestas preparadas y reloj lógico. El resultado mide el funcionamiento del banco de pruebas.

| Brazo | Plan | Completados | Recuperados | Error | Sin medir | Acierto | Críticos | Gasto | Pendiente | Por intento | Por acierto | p50/p95 ms (n) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| single-review | 72 | 72 | 0 | 0 | 0 | 90.3% | 0 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 27/39 (72) |
| chain | 72 | 72 | 0 | 0 | 0 | 95.8% | 0 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 29/42 (72) |
| cheap | 72 | 72 | 0 | 0 | 0 | 0.0% | 0 | $0.000000 | $0.000000 | $0.000000 | indefinido | 0/0 (72) |

## Diferencias pareadas

| Comparación | Tareas | Discordantes a favor / en contra | Diferencia de acierto | IC 95% |
| --- | ---: | --- | ---: | --- |
| chain − single-review | 36 | 5 / 2 | 5.6% | -2.8% a 13.9% |
| single-review − cheap | 36 | 35 / 0 | 90.3% | 81.9% a 97.2% |
| chain − cheap | 36 | 36 / 0 | 95.8% | 91.7% a 100.0% |

Frontera observada single-review, chain, cheap.
- instruction · chain
- goal · chain
- judge · single-review

La comparación por estrato, las ablaciones, los fallos, el camino crítico y las observaciones individuales están en [report.json](report.json).

## Decisión

Conservar el control mientras se obtiene confirmación pareada con respuestas de un proveedor.
