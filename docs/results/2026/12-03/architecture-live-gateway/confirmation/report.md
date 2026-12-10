# Comparación de arquitecturas

Fase **confirmation**. Protocolo **equal-budget**. Modelo **google/gemini-4-hydrogen**.
Coste estimado a tarifa estándar sin caché a partir del uso comunicado. Las reservas pendientes aparecen por separado.

| Brazo | Plan | Completados | Recuperados | Error | Sin medir | Acierto | Críticos | Gasto | Pendiente | Por intento | Por acierto | p50/p95 ms (n) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| direct | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.012611 | $0.000000 | $0.004204 | $0.004204 | 3659/3678 (3) |
| single-review | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.035956 | $0.000000 | $0.011985 | $0.011985 | 12088/12509 (3) |
| dynamic | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.029677 | $0.000000 | $0.009892 | $0.009892 | 8350/10703 (3) |
| quorum | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.041493 | $0.064396 | indefinido | indefinido | 6600/7369 (3) |
| cheap | 3 | 3 | 0 | 0 | 0 | 0.0% | 0 | $0.000000 | $0.000000 | $0.000000 | indefinido | 0/0 (3) |

## Diferencias pareadas

| Comparación | Tareas | Discordantes a favor / en contra | Diferencia de acierto | IC 95% |
| --- | ---: | --- | ---: | --- |
| direct − single-review | 3 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − direct | 3 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − single-review | 3 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − quorum | 3 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − cheap | 3 | 3 / 0 | 100.0% | muestra insuficiente |
| dynamic − quorum | 3 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − cheap | 3 | 3 / 0 | 100.0% | muestra insuficiente |

Frontera observada direct, cheap.
- instruction · direct
- goal · direct
- judge · direct

La comparación por estrato, las ablaciones, los fallos, el camino crítico y las observaciones individuales están en [report.json](report.json).

## Decisión

Comparación inconclusa. Ampliar en una cohorte nueva con hasta $15 para confirmación.
