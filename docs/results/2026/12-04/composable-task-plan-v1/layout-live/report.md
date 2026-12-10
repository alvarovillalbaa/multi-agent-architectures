# Comparación de arquitecturas

Fase **exploration**. Protocolo **matched-variable-architecture-cost**. Modelo **google/gemini-4-hydrogen**.
Coste estimado a tarifa estándar sin caché a partir del uso comunicado. Las reservas pendientes aparecen por separado.

| Brazo | Plan | Completados | Recuperados | Error | Sin medir | Acierto | Críticos | Gasto | Pendiente | Por intento | Por acierto | p50/p95 ms (n) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| layout-111 | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.144606 | $0.000000 | $0.024101 | $0.024101 | 14235/24556 (6) |
| layout-12 | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.138809 | $0.000000 | $0.023135 | $0.023135 | 10473/17836 (6) |
| layout-21 | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.146689 | $0.000000 | $0.024448 | $0.024448 | 10013/17514 (6) |
| layout-3 | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.141123 | $0.000000 | $0.023520 | $0.023520 | 6072/12688 (6) |

## Diferencias pareadas

| Comparación | Tareas | Discordantes a favor / en contra | Diferencia de acierto | IC 95% |
| --- | ---: | --- | ---: | --- |

Frontera observada layout-12, layout-3.
- instruction · layout-3
- goal · layout-12
- judge · layout-12

La comparación por estrato, las ablaciones, los fallos, el camino crítico y las observaciones individuales están en [report.json](report.json).

## Decisión

Conservar el control mientras se obtiene confirmación pareada con respuestas de un proveedor.
