# Comparación de arquitecturas

Fase **exploration**. Protocolo **matched-variable-architecture-cost**. Modelo **google/gemini-4-hydrogen**.
Coste estimado a tarifa estándar sin caché a partir del uso comunicado. Las reservas pendientes aparecen por separado.

| Brazo | Plan | Completados | Recuperados | Error | Sin medir | Acierto | Críticos | Gasto | Pendiente | Por intento | Por acierto | p50/p95 ms (n) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| layout-111 | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.128483 | $0.000000 | $0.025697 | $0.025697 | 14235/22145 (5) |
| layout-12 | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.125236 | $0.000000 | $0.025047 | $0.025047 | 10473/17836 (5) |
| layout-21 | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.130964 | $0.000000 | $0.026193 | $0.026193 | 12001/17514 (5) |
| layout-3 | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.125915 | $0.000000 | $0.025183 | $0.025183 | 7360/12688 (5) |

## Diferencias pareadas

| Comparación | Tareas | Discordantes a favor / en contra | Diferencia de acierto | IC 95% |
| --- | ---: | --- | ---: | --- |

Frontera observada indeterminada.
- instruction · layout-3
- goal · layout-12
- judge · indeterminado

La comparación por estrato, las ablaciones, los fallos, el camino crítico y las observaciones individuales están en [report.json](report.json).

## Decisión

Conservar el control mientras se obtiene confirmación pareada con respuestas de un proveedor.
