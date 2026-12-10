# Comparación de arquitecturas

Fase **exploration**. Protocolo **quality-target**. Modelo **google/gemini-4-hydrogen**.
Coste estimado a tarifa estándar sin caché a partir del uso comunicado. Las reservas pendientes aparecen por separado.

| Brazo | Plan | Completados | Recuperados | Error | Sin medir | Acierto | Críticos | Gasto | Pendiente | Por intento | Por acierto | p50/p95 ms (n) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| direct | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.013313 | $0.000000 | $0.004438 | $0.004438 | 2412/6230 (3) |
| single-review | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.034848 | $0.000000 | $0.011616 | $0.011616 | 10060/11767 (3) |
| topology-2-0-6a4dbb6a2d | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.028025 | $0.000000 | $0.009342 | $0.009342 | 3420/5335 (3) |
| topology-2-1-6a4dbb6a2d | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.027723 | $0.000000 | $0.009241 | $0.009241 | 4731/9015 (3) |
| topology-2-1-19c612f200 | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.027180 | $0.000000 | $0.009060 | $0.009060 | 5584/8628 (3) |
| topology-2-3-d476290621 | 3 | 3 | 0 | 0 | 0 | 100.0% | 0 | $0.053718 | $0.000000 | $0.017906 | $0.017906 | 6548/7848 (3) |

## Diferencias pareadas

| Comparación | Tareas | Discordantes a favor / en contra | Diferencia de acierto | IC 95% |
| --- | ---: | --- | ---: | --- |
| direct − single-review | 3 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − topology-2-0-6a4dbb6a2d | 3 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − topology-2-1-6a4dbb6a2d | 3 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − topology-2-1-19c612f200 | 3 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − topology-2-3-d476290621 | 3 | 0 / 0 | 0.0% | muestra insuficiente |

Frontera observada direct, topology-2-0-6a4dbb6a2d.
- instruction · direct
- goal · direct
- judge · direct

La comparación por estrato, las ablaciones, los fallos, el camino crítico y las observaciones individuales están en [report.json](report.json).

## Decisión

Conservar el control mientras se obtiene confirmación pareada con respuestas de un proveedor.
