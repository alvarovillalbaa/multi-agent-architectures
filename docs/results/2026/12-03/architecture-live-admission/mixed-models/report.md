# Comparación de arquitecturas

Fase **exploration**. Protocolo **mixed-models**. Modelo **scripted-fixture/v1**.
Respuestas preparadas y reloj lógico. El resultado mide el funcionamiento del banco de pruebas.

| Brazo | Plan | Completados | Recuperados | Error | Sin medir | Acierto | Críticos | Gasto | Pendiente | Por intento | Por acierto | p50/p95 ms (n) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| route | 3 | 3 | 0 | 0 | 0 | 66.7% | 0 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 30/32 (3) |
| route-mixed | 3 | 3 | 0 | 0 | 0 | 66.7% | 0 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 30/32 (3) |

## Diferencias pareadas

| Comparación | Tareas | Discordantes a favor / en contra | Diferencia de acierto | IC 95% |
| --- | ---: | --- | ---: | --- |

Frontera observada route, route-mixed.
- instruction · route
- goal · route
- judge · route

La comparación por estrato, las ablaciones, los fallos, el camino crítico y las observaciones individuales están en [report.json](report.json).

## Decisión

Conservar el control mientras se obtiene confirmación pareada con respuestas de un proveedor.
