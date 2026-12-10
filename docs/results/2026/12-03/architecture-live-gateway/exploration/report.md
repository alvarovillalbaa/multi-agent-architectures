# Comparación de arquitecturas

Fase **exploration**. Protocolo **equal-budget**. Modelo **google/gemini-4-hydrogen**.
Coste estimado a tarifa estándar sin caché a partir del uso comunicado. Las reservas pendientes aparecen por separado.

| Brazo | Plan | Completados | Recuperados | Error | Sin medir | Acierto | Críticos | Gasto | Pendiente | Por intento | Por acierto | p50/p95 ms (n) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| direct | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.015676 | $0.000000 | $0.005225 | $0.005225 | 2962/4459 (3) |
| single-tools | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.019233 | $0.000000 | $0.006411 | $0.006411 | 4456/8870 (3) |
| single-review | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.035828 | $0.000000 | $0.011943 | $0.011943 | 11390/11817 (3) |
| chain | 3 | 1 | 0 | 2 | 0 | 33.3% | 0 | $0.039170 | $0.000000 | $0.013057 | $0.039170 | 10500/17394 (3) |
| quorum | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.039040 | $0.064270 | indefinido | indefinido | 6464/6680 (3) |
| dynamic | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.031854 | $0.000000 | $0.010618 | $0.010618 | 10664/11093 (3) |
| cheap | 3 | 3 | 0 | 0 | 0 | 0.0% | 0 | $0.000000 | $0.000000 | $0.000000 | indefinido | 0/0 (3) |
| oracle | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.000000 | $0.000000 | $0.000000 | $0.000000 | 0/0 (3) |

## Diferencias pareadas

| Comparación | Tareas | Discordantes a favor / en contra | Diferencia de acierto | IC 95% |
| --- | ---: | --- | ---: | --- |
| direct − single-review | 3 | 0 / 0 | 0.0% | muestra insuficiente |
| single-tools − single-review | 3 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − chain | 3 | 2 / 0 | 66.7% | muestra insuficiente |
| single-review − quorum | 3 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − dynamic | 3 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − cheap | 3 | 3 / 0 | 100.0% | muestra insuficiente |
| single-review − oracle | 3 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − cheap | 3 | 3 / 0 | 100.0% | muestra insuficiente |
| dynamic − oracle | 3 | 0 / 0 | 0.0% | muestra insuficiente |

Frontera observada direct, cheap.
- instruction · direct
- goal · direct
- judge · direct

La comparación por estrato, las ablaciones, los fallos, el camino crítico y las observaciones individuales están en [report.json](report.json).

## Decisión

Conservar el control mientras se obtiene confirmación pareada con respuestas de un proveedor.
