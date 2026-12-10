# Comparación de arquitecturas

Fase **confirmation**. Protocolo **matched-variable-architecture-cost**. Modelo **google/gemini-4-hydrogen**.
Coste estimado a tarifa estándar sin caché a partir del uso comunicado. Las reservas pendientes aparecen por separado.

| Brazo | Plan | Completados | Recuperados | Error | Sin medir | Acierto | Críticos | Gasto | Pendiente | Por intento | Por acierto | p50/p95 ms (n) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| direct | 24 | 24 | 0 | 0 | 0 | 100.0% | 0 | $0.188364 | $0.000000 | $0.007848 | $0.007848 | 4578/9807 (24) |
| single-review | 24 | 23 | 0 | 1 | 0 | 95.8% | 0 | $0.393642 | $0.000000 | $0.016402 | $0.017115 | 10522/19837 (24) |
| team-memory | 24 | 24 | 0 | 0 | 0 | 100.0% | 0 | $0.315534 | $0.000000 | $0.013147 | $0.013147 | 6853/16583 (24) |
| retry-before-fallback | 24 | 24 | 0 | 0 | 0 | 100.0% | 0 | $0.183449 | $0.000000 | $0.007644 | $0.007644 | 3992/9353 (24) |

## Diferencias pareadas

| Comparación | Tareas | Discordantes a favor / en contra | Diferencia de acierto | IC 95% |
| --- | ---: | --- | ---: | --- |
| direct − single-review | 24 | 1 / 0 | 4.2% | 0.0% a 12.5% |
| team-memory − direct | 24 | 0 / 0 | 0.0% | 0.0% a 0.0% |
| team-memory − single-review | 24 | 1 / 0 | 4.2% | 0.0% a 12.5% |
| single-review − retry-before-fallback | 24 | 0 / 1 | -4.2% | -12.5% a 0.0% |
| team-memory − retry-before-fallback | 24 | 0 / 0 | 0.0% | 0.0% a 0.0% |

Frontera observada retry-before-fallback.
- instruction · retry-before-fallback
- goal · retry-before-fallback
- judge · direct

La comparación por estrato, las ablaciones, los fallos, el camino crítico y las observaciones individuales están en [report.json](report.json).

## Decisión

Comparación inconclusa. Ampliar en una cohorte nueva con hasta $15 para confirmación.
