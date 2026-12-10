# Comparación de arquitecturas

Fase **exploration**. Protocolo **quality-target**. Modelo **google/gemini-4-hydrogen**.
Coste estimado a tarifa estándar sin caché a partir del uso comunicado. Las reservas pendientes aparecen por separado.

| Brazo | Plan | Completados | Recuperados | Error | Sin medir | Acierto | Críticos | Gasto | Pendiente | Por intento | Por acierto | p50/p95 ms (n) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| direct | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.013185 | $0.000000 | $0.004395 | $0.004395 | 2547/4389 (3) |
| single-review-inline | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.028591 | $0.000000 | $0.009530 | $0.009530 | 5614/8214 (3) |
| dynamic-inline | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.026651 | $0.000000 | $0.008884 | $0.008884 | 5649/7674 (3) |
| topology-3-17-6953c80898 | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.127864 | $0.000000 | $0.042621 | $0.042621 | 12825/14062 (3) |
| topology-3-a-4392e9aa22 | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.057951 | $0.000000 | $0.019317 | $0.019317 | 7899/12566 (3) |
| topology-3-a-dd1fa618c9 | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.066606 | $0.000000 | $0.022202 | $0.022202 | 11554/15872 (3) |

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
