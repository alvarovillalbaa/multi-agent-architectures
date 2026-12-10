# Comparación de arquitecturas

Fase **exploration**. Protocolo **equal-budget**. Modelo **scripted-fixture/v1**.
Respuestas preparadas y reloj lógico. El resultado mide el funcionamiento del banco de pruebas.

| Brazo | Plan | Completados | Recuperados | Error | Sin medir | Acierto | Críticos | Gasto | Pendiente | Por intento | Por acierto | p50/p95 ms (n) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| direct | 48 | 48 | 0 | 0 | 0 | 66.7% | 0 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 11/16 (48) |
| single-tools | 48 | 48 | 0 | 0 | 0 | 66.7% | 0 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 12/17 (48) |
| single-review | 48 | 48 | 0 | 0 | 0 | 89.6% | 0 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 29/36 (48) |
| chain | 48 | 48 | 0 | 0 | 0 | 97.9% | 1 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 30/38 (48) |
| council | 48 | 48 | 0 | 0 | 0 | 91.7% | 1 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 24/28 (48) |
| whiteboard | 48 | 48 | 0 | 0 | 0 | 91.7% | 1 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 24/28 (48) |
| quorum | 48 | 48 | 0 | 0 | 0 | 56.3% | 2 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 12/17 (48) |
| critique-loop | 48 | 48 | 0 | 0 | 0 | 95.8% | 0 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 40/52 (48) |
| dynamic | 48 | 48 | 0 | 0 | 0 | 79.2% | 0 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 22/35 (48) |
| independent | 48 | 48 | 0 | 0 | 0 | 56.3% | 3 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 16/17 (48) |
| ring | 48 | 48 | 0 | 0 | 0 | 81.3% | 2 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 29/31 (48) |
| hybrid | 48 | 48 | 0 | 0 | 0 | 87.5% | 0 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 23/31 (48) |
| whiteboard-summary | 48 | 48 | 0 | 0 | 0 | 91.7% | 1 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 24/28 (48) |
| rule-route | 48 | 48 | 0 | 0 | 0 | 81.3% | 1 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 19/30 (48) |
| cheap | 48 | 48 | 0 | 0 | 0 | 12.5% | 4 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 0/0 (48) |
| oracle | 48 | 48 | 0 | 0 | 0 | 100.0% | 0 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 0/0 (48) |

## Diferencias pareadas

| Comparación | Tareas | Discordantes a favor / en contra | Diferencia de acierto | IC 95% |
| --- | ---: | --- | ---: | --- |
| direct − single-review | 24 | 0 / 9 | -22.9% | -35.4% a -10.4% |
| single-tools − single-review | 24 | 0 / 9 | -22.9% | -35.4% a -12.5% |
| single-review − chain | 24 | 1 / 4 | -8.3% | -20.8% a 2.1% |
| single-review − council | 24 | 2 / 3 | -2.1% | -12.5% a 6.3% |
| single-review − whiteboard | 24 | 2 / 3 | -2.1% | -10.4% a 6.3% |
| single-review − quorum | 24 | 11 / 1 | 33.3% | 16.7% a 50.0% |
| single-review − critique-loop | 24 | 2 / 4 | -6.3% | -18.8% a 4.2% |
| single-review − dynamic | 24 | 6 / 2 | 10.4% | -2.1% a 22.9% |
| single-review − independent | 24 | 12 / 1 | 33.3% | 16.7% a 47.9% |
| single-review − ring | 24 | 7 / 4 | 8.3% | -10.4% a 25.0% |
| single-review − hybrid | 24 | 2 / 2 | 2.1% | -8.3% a 12.5% |
| single-review − whiteboard-summary | 24 | 2 / 3 | -2.1% | -10.4% a 6.3% |
| single-review − rule-route | 24 | 8 / 4 | 8.3% | -8.3% a 25.0% |
| single-review − cheap | 24 | 20 / 0 | 77.1% | 62.5% a 91.7% |
| single-review − oracle | 24 | 0 / 4 | -10.4% | -20.8% a -2.1% |
| dynamic − independent | 24 | 10 / 1 | 22.9% | 10.4% a 37.5% |
| dynamic − ring | 24 | 5 / 5 | -2.1% | -16.7% a 12.5% |
| dynamic − hybrid | 24 | 3 / 6 | -8.3% | -22.9% a 4.2% |
| dynamic − whiteboard-summary | 24 | 1 / 6 | -12.5% | -22.9% a -2.1% |
| dynamic − rule-route | 24 | 6 / 5 | -2.1% | -18.8% a 12.5% |
| dynamic − cheap | 24 | 19 / 0 | 66.7% | 50.0% a 81.3% |
| dynamic − oracle | 24 | 0 / 8 | -20.8% | -33.3% a -8.3% |

Frontera observada direct, chain, council, whiteboard, whiteboard-summary, cheap.
- instruction · hybrid
- goal · chain
- judge · chain

La comparación por estrato, las ablaciones, los fallos, el camino crítico y las observaciones individuales están en [report.json](report.json).

## Decisión

Conservar el control mientras se obtiene confirmación pareada con respuestas de un proveedor.
