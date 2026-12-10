# Comparación de arquitecturas

Fase **confirmation**. Protocolo **matched-variable-architecture-cost**. Modelo **google/gemini-4-hydrogen**.
Coste estimado a tarifa estándar sin caché a partir del uso comunicado. Las reservas pendientes aparecen por separado.

| Brazo | Plan | Completados | Recuperados | Error | Sin medir | Acierto | Críticos | Gasto | Pendiente | Por intento | Por acierto | p50/p95 ms (n) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| direct | 6 | 3 | 0 | 3 | 0 | 50.0% | 0 | $0.044609 | $0.000000 | $0.007435 | $0.014870 | 4448/5247 (6) |
| single-review-inline | 6 | 2 | 0 | 4 | 0 | 33.3% | 0 | $0.051525 | $0.000000 | $0.008587 | $0.025763 | 4758/5794 (6) |
| topology-3-a-4392e9aa22 | 6 | 4 | 0 | 2 | 0 | 66.7% | 0 | $0.159284 | $0.000000 | $0.026547 | $0.039821 | 9205/18156 (6) |

## Diferencias pareadas

| Comparación | Tareas | Discordantes a favor / en contra | Diferencia de acierto | IC 95% |
| --- | ---: | --- | ---: | --- |
| topology-3-a-4392e9aa22 − direct | 6 | 1 / 0 | 16.7% | muestra insuficiente |
| topology-3-a-4392e9aa22 − single-review-inline | 6 | 2 / 0 | 33.3% | muestra insuficiente |

Frontera observada direct, topology-3-a-4392e9aa22.
- instruction · topology-3-a-4392e9aa22
- goal · direct
- judge · direct

La comparación por estrato, las ablaciones, los fallos, el camino crítico y las observaciones individuales están en [report.json](report.json).

## Decisión

Comparación inconclusa. Ampliar en una cohorte nueva con hasta $15 para confirmación.
