# Comparación de arquitecturas

Fase **calibration**. Protocolo **equal-budget**. Modelo **google/gemini-4-hydrogen**.
Coste estimado a tarifa estándar sin caché a partir del uso comunicado. Las reservas pendientes aparecen por separado.

| Brazo | Plan | Completados | Recuperados | Error | Sin medir | Acierto | Críticos | Gasto | Pendiente | Por intento | Por acierto | p50/p95 ms (n) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| direct | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.013553 | $0.000000 | $0.004518 | $0.004518 | 3457/3469 (3) |
| single-tools | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.024699 | $0.000000 | $0.008233 | $0.008233 | 6565/7804 (3) |

## Diferencias pareadas

| Comparación | Tareas | Discordantes a favor / en contra | Diferencia de acierto | IC 95% |
| --- | ---: | --- | ---: | --- |

Frontera observada direct.
- instruction · direct
- goal · direct
- judge · direct

La comparación por estrato, las ablaciones, los fallos, el camino crítico y las observaciones individuales están en [report.json](report.json).

## Decisión

Conservar el control mientras se obtiene confirmación pareada con respuestas de un proveedor.
