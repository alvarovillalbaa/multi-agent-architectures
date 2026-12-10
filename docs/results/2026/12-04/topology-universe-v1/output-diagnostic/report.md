# Comparación de arquitecturas

Fase **exploration**. Protocolo **matched-output-limit-diagnostic**. Modelo **google/gemini-4-hydrogen**.
Coste estimado a tarifa estándar sin caché a partir del uso comunicado. Las reservas pendientes aparecen por separado.

| Brazo | Plan | Completados | Recuperados | Error | Sin medir | Acierto | Críticos | Gasto | Pendiente | Por intento | Por acierto | p50/p95 ms (n) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| direct | 4 | 2 | 0 | 2 | 0 | 50.0% | 0 | $0.048578 | $0.000000 | $0.012145 | $0.024289 | 4690/9821 (4) |
| single-review-inline | 4 | 3 | 0 | 1 | 0 | 75.0% | 0 | $0.070305 | $0.000000 | $0.017576 | $0.023435 | 7352/16549 (4) |
| topology-3-a-4392e9aa22 | 4 | 2 | 0 | 2 | 0 | 50.0% | 0 | $0.178974 | $0.000000 | $0.044743 | $0.089487 | 9583/27373 (4) |

## Diferencias pareadas

| Comparación | Tareas | Discordantes a favor / en contra | Diferencia de acierto | IC 95% |
| --- | ---: | --- | ---: | --- |
| topology-3-a-4392e9aa22 − direct | 4 | 0 / 0 | — | muestra insuficiente |
| topology-3-a-4392e9aa22 − single-review-inline | 4 | 0 / 1 | — | muestra insuficiente |

Frontera observada direct, single-review-inline.
- instruction · direct
- goal · single-review-inline
- judge · direct

La comparación por estrato, las ablaciones, los fallos, el camino crítico y las observaciones individuales están en [report.json](report.json).

## Decisión

Conservar el control mientras se obtiene confirmación pareada con respuestas de un proveedor.
