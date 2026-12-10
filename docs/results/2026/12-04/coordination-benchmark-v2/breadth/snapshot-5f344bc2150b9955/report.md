# Comparación de arquitecturas

Fase **exploration**. Protocolo **matched-variable-architecture-cost**. Modelo **google/gemini-4-hydrogen**.
Coste estimado a tarifa estándar sin caché a partir del uso comunicado. Las reservas pendientes aparecen por separado.

| Brazo | Plan | Completados | Recuperados | Error | Sin medir | Acierto | Críticos | Gasto | Pendiente | Por intento | Por acierto | p50/p95 ms (n) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| direct | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.035975 | $0.000000 | $0.007195 | $0.007195 | 4817/6819 (5) |
| single-tools | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.043405 | $0.000000 | $0.008681 | $0.008681 | 6530/10494 (5) |
| single-review | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.080443 | $0.000000 | $0.016089 | $0.016089 | 10396/16991 (5) |
| chain | 6 | 2 | 0 | 3 | 1 | 40.0% | 0 | $0.123489 | $0.000000 | $0.024698 | $0.061745 | 19086/20802 (5) |
| council | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.172989 | $0.000000 | $0.034598 | $0.034598 | 16900/34854 (5) |
| tree | 6 | 3 | 0 | 2 | 1 | 60.0% | 0 | $0.158910 | $0.000000 | $0.031782 | $0.052970 | 26352/28973 (5) |
| hybrid | 6 | 4 | 0 | 1 | 1 | 80.0% | 0 | $0.166053 | $0.000000 | $0.033211 | $0.041513 | 13538/23904 (5) |
| partial-join | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.168153 | $0.000000 | $0.033631 | $0.033631 | 9297/18777 (5) |
| quorum | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.090782 | $0.157950 | indefinido | indefinido | 6841/14345 (5) |
| debate | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.168326 | $0.000000 | $0.033665 | $0.033665 | 17215/28350 (5) |
| ring | 6 | 3 | 0 | 2 | 1 | 60.0% | 0 | $0.187864 | $0.000000 | $0.037573 | $0.062621 | 11246/15954 (5) |
| mesh | 6 | 3 | 0 | 2 | 1 | 60.0% | 0 | $0.183343 | $0.000000 | $0.036669 | $0.061114 | 12010/16302 (5) |
| independent | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.130016 | $0.000000 | $0.026003 | $0.026003 | 7195/8405 (5) |
| whiteboard | 6 | 4 | 0 | 1 | 1 | 80.0% | 0 | $0.157949 | $0.000000 | $0.031590 | $0.039487 | 12769/22454 (5) |
| dynamic | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.064396 | $0.000000 | $0.012879 | $0.012879 | 7792/14109 (5) |
| route | 6 | 3 | 0 | 2 | 1 | 60.0% | 0 | $0.105295 | $0.000000 | $0.021059 | $0.035098 | 13071/28891 (5) |
| team-lifecycle | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.053351 | $0.130348 | indefinido | indefinido | 7733/9057 (5) |
| shared-queue | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.083985 | $0.160046 | indefinido | indefinido | 13423/27945 (5) |
| human-escalation | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.068289 | $0.000000 | $0.013658 | $0.013658 | 4267/7769 (5) |
| critique-loop | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.083407 | $0.000000 | $0.016681 | $0.016681 | 14342/16868 (5) |
| message-pipeline | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.067030 | $0.000000 | $0.013406 | $0.013406 | 6332/13236 (5) |
| tool-gate-pipeline | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.064435 | $0.000000 | $0.012887 | $0.012887 | 5935/15346 (5) |
| dependency-diamond | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.112066 | $0.000000 | $0.022413 | $0.022413 | 8608/20824 (5) |
| hierarchical-reduce | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.231015 | $0.000000 | $0.046203 | $0.046203 | 11395/17831 (5) |
| layered-jury | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.208676 | $0.000000 | $0.041735 | $0.041735 | 8264/9349 (5) |
| first-success | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.033254 | $0.143074 | indefinido | indefinido | 3693/7062 (5) |
| settle-all | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.095033 | $0.000000 | $0.019007 | $0.019007 | 6802/11589 (5) |
| cold-failover | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.034954 | $0.000000 | $0.006991 | $0.006991 | 4947/6162 (5) |
| retry-before-fallback | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.032306 | $0.000000 | $0.006461 | $0.006461 | 4051/6241 (5) |
| automatic-referee | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.073553 | $0.000000 | $0.014711 | $0.014711 | 4573/10483 (5) |
| blind-review | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.098873 | $0.000000 | $0.019775 | $0.019775 | 16584/31330 (5) |
| post-answer-audit | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.067195 | $0.000000 | $0.013439 | $0.013439 | 3445/9410 (5) |
| dual-approval | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.059575 | $0.000000 | $0.011915 | $0.011915 | 5691/15618 (5) |
| approved-effect | 2 | 2 | 0 | 0 | 0 | 100.0% | 0 | $0.018177 | $0.000000 | $0.009088 | $0.009088 | 6069/7887 (2) |
| handoff-return | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.088637 | $0.000000 | $0.017727 | $0.017727 | 8446/17706 (5) |
| alternating-refinement | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.112360 | $0.000000 | $0.022472 | $0.022472 | 11899/22668 (5) |
| race-then-verify | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.062275 | $0.143098 | indefinido | indefinido | 6303/12200 (5) |
| repair-after-rejection | 2 | 2 | 0 | 0 | 0 | 100.0% | 0 | $0.013622 | $0.000000 | $0.006811 | $0.006811 | 3381/4136 (2) |
| team-memory | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.056903 | $0.000000 | $0.011381 | $0.011381 | 7778/27891 (5) |
| scoped-broker | 6 | 5 | 0 | 0 | 1 | 20.0% | 0 | $0.069397 | $0.000000 | $0.013879 | $0.069397 | 10137/15535 (5) |
| retain-draft | 6 | 5 | 0 | 0 | 1 | 100.0% | 0 | $0.065208 | $0.000000 | $0.013042 | $0.013042 | 6426/12784 (5) |

## Diferencias pareadas

| Comparación | Tareas | Discordantes a favor / en contra | Diferencia de acierto | IC 95% |
| --- | ---: | --- | ---: | --- |
| direct − single-review | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| single-tools − single-review | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − chain | 5 | 3 / 0 | 50.0% | muestra insuficiente |
| single-review − council | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − tree | 5 | 2 / 0 | 33.3% | muestra insuficiente |
| single-review − hybrid | 5 | 1 / 0 | 16.7% | muestra insuficiente |
| single-review − partial-join | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − quorum | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − debate | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − ring | 5 | 2 / 0 | 33.3% | muestra insuficiente |
| single-review − mesh | 5 | 2 / 0 | 33.3% | muestra insuficiente |
| single-review − independent | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − whiteboard | 5 | 1 / 0 | 16.7% | muestra insuficiente |
| single-review − dynamic | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − route | 5 | 2 / 0 | 50.0% | muestra insuficiente |
| single-review − team-lifecycle | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − shared-queue | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − human-escalation | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − critique-loop | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − message-pipeline | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − tool-gate-pipeline | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − dependency-diamond | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − hierarchical-reduce | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − layered-jury | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − first-success | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − settle-all | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − cold-failover | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − retry-before-fallback | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − automatic-referee | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − blind-review | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − post-answer-audit | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − dual-approval | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − approved-effect | 2 | 0 / 0 | — | muestra insuficiente |
| single-review − handoff-return | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − alternating-refinement | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − race-then-verify | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − repair-after-rejection | 2 | 0 / 0 | — | muestra insuficiente |
| single-review − team-memory | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − scoped-broker | 5 | 4 / 0 | 83.3% | muestra insuficiente |
| single-review − retain-draft | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − route | 5 | 2 / 0 | 50.0% | muestra insuficiente |
| dynamic − team-lifecycle | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − shared-queue | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − human-escalation | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − critique-loop | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − message-pipeline | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − tool-gate-pipeline | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − dependency-diamond | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − hierarchical-reduce | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − layered-jury | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − first-success | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − settle-all | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − cold-failover | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − retry-before-fallback | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − automatic-referee | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − blind-review | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − post-answer-audit | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − dual-approval | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − approved-effect | 2 | 0 / 0 | — | muestra insuficiente |
| dynamic − handoff-return | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − alternating-refinement | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − race-then-verify | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − repair-after-rejection | 2 | 0 / 0 | — | muestra insuficiente |
| dynamic − team-memory | 5 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − scoped-broker | 5 | 4 / 0 | 83.3% | muestra insuficiente |
| dynamic − retain-draft | 5 | 0 / 0 | 0.0% | muestra insuficiente |

Frontera observada repair-after-rejection.
- instruction · first-success
- goal · cold-failover
- judge · approved-effect

La comparación por estrato, las ablaciones, los fallos, el camino crítico y las observaciones individuales están en [report.json](report.json).

## Decisión

Conservar el control mientras se obtiene confirmación pareada con respuestas de un proveedor.
