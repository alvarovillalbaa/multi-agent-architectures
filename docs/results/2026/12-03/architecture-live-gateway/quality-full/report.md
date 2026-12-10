# Comparación de arquitecturas

Fase **exploration**. Protocolo **quality-target**. Modelo **google/gemini-4-hydrogen**.
Coste estimado a tarifa estándar sin caché a partir del uso comunicado. Las reservas pendientes aparecen por separado.

| Brazo | Plan | Completados | Recuperados | Error | Sin medir | Acierto | Críticos | Gasto | Pendiente | Por intento | Por acierto | p50/p95 ms (n) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| direct | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.013066 | $0.000000 | $0.004355 | $0.004355 | 2432/3792 (3) |
| single-review | 3 | 2 | 0 | 1 | 0 | 66.7% | 0 | $0.027477 | $0.000000 | $0.009159 | $0.013739 | 9488/9970 (3) |
| dynamic | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.028814 | $0.000000 | $0.009605 | $0.009605 | 7972/10894 (3) |

## Diferencias pareadas

| Comparación | Tareas | Discordantes a favor / en contra | Diferencia de acierto | IC 95% |
| --- | ---: | --- | ---: | --- |
| direct − single-review | 3 | 1 / 0 | 33.3% | muestra insuficiente |
| single-review − dynamic | 3 | 0 / 1 | -33.3% | muestra insuficiente |

Frontera observada direct.
- instruction · direct
- goal · direct
- judge · direct

La comparación por estrato, las ablaciones, los fallos, el camino crítico y las observaciones individuales están en [report.json](report.json).

## Decisión

Conservar el control mientras se obtiene confirmación pareada con respuestas de un proveedor.
