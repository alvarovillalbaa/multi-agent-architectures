# Comparación de arquitecturas

Fase **exploration**. Protocolo **quality-target**. Modelo **google/gemini-4-hydrogen**.
Coste estimado a tarifa estándar sin caché a partir del uso comunicado. Las reservas pendientes aparecen por separado.

| Brazo | Plan | Completados | Recuperados | Error | Sin medir | Acierto | Críticos | Gasto | Pendiente | Por intento | Por acierto | p50/p95 ms (n) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| direct | 3 | 1 | 0 | 2 | 0 | 33.3% | 0 | $0.012840 | $0.000000 | $0.004280 | $0.012840 | 3172/3242 (3) |
| single-review | 3 | 2 | 0 | 1 | 0 | 66.7% | 0 | $0.024510 | $0.000000 | $0.008170 | $0.012255 | 9216/9473 (3) |
| dynamic | 3 | 1 | 0 | 2 | 0 | 33.3% | 0 | $0.018874 | $0.000000 | $0.006291 | $0.018874 | 5287/13356 (3) |

## Diferencias pareadas

| Comparación | Tareas | Discordantes a favor / en contra | Diferencia de acierto | IC 95% |
| --- | ---: | --- | ---: | --- |
| direct − single-review | 3 | 0 / 1 | -33.3% | muestra insuficiente |
| single-review − dynamic | 3 | 1 / 0 | 33.3% | muestra insuficiente |

Frontera observada direct, single-review.
- instruction · single-review
- goal · direct
- judge · direct

La comparación por estrato, las ablaciones, los fallos, el camino crítico y las observaciones individuales están en [report.json](report.json).

## Decisión

Conservar el control mientras se obtiene confirmación pareada con respuestas de un proveedor.
