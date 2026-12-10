# Comparación de arquitecturas

Fase **exploration**. Protocolo **matched-variable-architecture-cost**. Modelo **google/gemini-4-hydrogen**.
Coste estimado a tarifa estándar sin caché a partir del uso comunicado. Las reservas pendientes aparecen por separado.

| Brazo | Plan | Completados | Recuperados | Error | Sin medir | Acierto | Críticos | Gasto | Pendiente | Por intento | Por acierto | p50/p95 ms (n) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| direct | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.039620 | $0.000000 | $0.006603 | $0.006603 | 4050/6819 (6) |
| single-tools | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.048950 | $0.000000 | $0.008158 | $0.008158 | 5119/10494 (6) |
| single-review | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.089234 | $0.000000 | $0.014872 | $0.014872 | 8810/16991 (6) |
| chain | 6 | 3 | 0 | 3 | 0 | 50.0% | 0 | $0.141248 | $0.000000 | $0.023541 | $0.047083 | 19086/22911 (6) |
| council | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.191452 | $0.000000 | $0.031909 | $0.031909 | 13710/34854 (6) |
| tree | 6 | 4 | 0 | 2 | 0 | 66.7% | 0 | $0.186645 | $0.000000 | $0.031107 | $0.046661 | 25305/28973 (6) |
| hybrid | 6 | 5 | 0 | 1 | 0 | 83.3% | 0 | $0.184987 | $0.000000 | $0.030831 | $0.036997 | 11018/23904 (6) |
| partial-join | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.187360 | $0.000000 | $0.031227 | $0.031227 | 9281/18777 (6) |
| quorum | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.101016 | $0.190082 | indefinido | indefinido | 5089/14345 (6) |
| debate | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.185081 | $0.000000 | $0.030847 | $0.030847 | 14742/28350 (6) |
| ring | 6 | 4 | 0 | 2 | 0 | 66.7% | 0 | $0.215765 | $0.000000 | $0.035961 | $0.053941 | 9471/15954 (6) |
| mesh | 6 | 4 | 0 | 2 | 0 | 66.7% | 0 | $0.209346 | $0.000000 | $0.034891 | $0.052337 | 10375/16302 (6) |
| independent | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.145619 | $0.000000 | $0.024270 | $0.024270 | 7066/8405 (6) |
| whiteboard | 6 | 5 | 0 | 1 | 0 | 83.3% | 0 | $0.175197 | $0.000000 | $0.029199 | $0.035039 | 11206/22454 (6) |
| dynamic | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.072989 | $0.000000 | $0.012165 | $0.012165 | 7184/14109 (6) |
| route | 6 | 4 | 0 | 2 | 0 | 66.7% | 0 | $0.121905 | $0.000000 | $0.020317 | $0.030476 | 13071/28891 (6) |
| team-lifecycle | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.059249 | $0.162442 | indefinido | indefinido | 4870/9057 (6) |
| shared-queue | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.093574 | $0.187816 | indefinido | indefinido | 11044/27945 (6) |
| human-escalation | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.076470 | $0.000000 | $0.012745 | $0.012745 | 4126/7769 (6) |
| critique-loop | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.093105 | $0.000000 | $0.015518 | $0.015518 | 9298/16868 (6) |
| message-pipeline | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.074595 | $0.000000 | $0.012433 | $0.012433 | 6332/13236 (6) |
| tool-gate-pipeline | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.071648 | $0.000000 | $0.011941 | $0.011941 | 5598/15346 (6) |
| dependency-diamond | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.125162 | $0.000000 | $0.020860 | $0.020860 | 7737/20824 (6) |
| hierarchical-reduce | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.259133 | $0.000000 | $0.043189 | $0.043189 | 11005/17831 (6) |
| layered-jury | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.231993 | $0.000000 | $0.038665 | $0.038665 | 3902/9349 (6) |
| first-success | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.037478 | $0.171436 | indefinido | indefinido | 3086/7062 (6) |
| settle-all | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.106262 | $0.000000 | $0.017710 | $0.017710 | 6501/11589 (6) |
| cold-failover | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.040047 | $0.000000 | $0.006674 | $0.006674 | 3508/6162 (6) |
| retry-before-fallback | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.037136 | $0.000000 | $0.006189 | $0.006189 | 3429/6241 (6) |
| automatic-referee | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.078939 | $0.000000 | $0.013156 | $0.013156 | 4549/10483 (6) |
| blind-review | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.110244 | $0.000000 | $0.018374 | $0.018374 | 9203/31330 (6) |
| post-answer-audit | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.074265 | $0.000000 | $0.012377 | $0.012377 | 3227/9410 (6) |
| dual-approval | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.065910 | $0.000000 | $0.010985 | $0.010985 | 5691/15618 (6) |
| approved-effect | 2 | 2 | 0 | 0 | 0 | 100.0% | 0 | $0.018177 | $0.000000 | $0.009088 | $0.009088 | 6069/7887 (2) |
| handoff-return | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.099592 | $0.000000 | $0.016599 | $0.016599 | 8031/17706 (6) |
| alternating-refinement | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.125443 | $0.000000 | $0.020907 | $0.020907 | 11647/22668 (6) |
| race-then-verify | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.071273 | $0.171460 | indefinido | indefinido | 5801/12200 (6) |
| repair-after-rejection | 2 | 2 | 0 | 0 | 0 | 100.0% | 0 | $0.013622 | $0.000000 | $0.006811 | $0.006811 | 3381/4136 (2) |
| team-memory | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.063825 | $0.000000 | $0.010637 | $0.010637 | 5639/27891 (6) |
| scoped-broker | 6 | 6 | 0 | 0 | 0 | 16.7% | 0 | $0.076607 | $0.000000 | $0.012768 | $0.076607 | 6077/15535 (6) |
| retain-draft | 6 | 6 | 0 | 0 | 0 | 100.0% | 0 | $0.073238 | $0.000000 | $0.012206 | $0.012206 | 6184/12784 (6) |

## Diferencias pareadas

| Comparación | Tareas | Discordantes a favor / en contra | Diferencia de acierto | IC 95% |
| --- | ---: | --- | ---: | --- |
| direct − single-review | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| single-tools − single-review | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − chain | 6 | 3 / 0 | 50.0% | muestra insuficiente |
| single-review − council | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − tree | 6 | 2 / 0 | 33.3% | muestra insuficiente |
| single-review − hybrid | 6 | 1 / 0 | 16.7% | muestra insuficiente |
| single-review − partial-join | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − quorum | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − debate | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − ring | 6 | 2 / 0 | 33.3% | muestra insuficiente |
| single-review − mesh | 6 | 2 / 0 | 33.3% | muestra insuficiente |
| single-review − independent | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − whiteboard | 6 | 1 / 0 | 16.7% | muestra insuficiente |
| single-review − dynamic | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − route | 6 | 2 / 0 | 33.3% | muestra insuficiente |
| single-review − team-lifecycle | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − shared-queue | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − human-escalation | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − critique-loop | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − message-pipeline | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − tool-gate-pipeline | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − dependency-diamond | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − hierarchical-reduce | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − layered-jury | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − first-success | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − settle-all | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − cold-failover | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − retry-before-fallback | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − automatic-referee | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − blind-review | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − post-answer-audit | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − dual-approval | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − approved-effect | 2 | 0 / 0 | — | muestra insuficiente |
| single-review − handoff-return | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − alternating-refinement | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − race-then-verify | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − repair-after-rejection | 2 | 0 / 0 | — | muestra insuficiente |
| single-review − team-memory | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| single-review − scoped-broker | 6 | 5 / 0 | 83.3% | muestra insuficiente |
| single-review − retain-draft | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − route | 6 | 2 / 0 | 33.3% | muestra insuficiente |
| dynamic − team-lifecycle | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − shared-queue | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − human-escalation | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − critique-loop | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − message-pipeline | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − tool-gate-pipeline | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − dependency-diamond | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − hierarchical-reduce | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − layered-jury | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − first-success | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − settle-all | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − cold-failover | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − retry-before-fallback | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − automatic-referee | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − blind-review | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − post-answer-audit | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − dual-approval | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − approved-effect | 2 | 0 / 0 | — | muestra insuficiente |
| dynamic − handoff-return | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − alternating-refinement | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − race-then-verify | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − repair-after-rejection | 2 | 0 / 0 | — | muestra insuficiente |
| dynamic − team-memory | 6 | 0 / 0 | 0.0% | muestra insuficiente |
| dynamic − scoped-broker | 6 | 5 / 0 | 83.3% | muestra insuficiente |
| dynamic − retain-draft | 6 | 0 / 0 | 0.0% | muestra insuficiente |

Frontera observada repair-after-rejection.
- instruction · first-success
- goal · cold-failover
- judge · direct

La comparación por estrato, las ablaciones, los fallos, el camino crítico y las observaciones individuales están en [report.json](report.json).

## Decisión

Conservar el control mientras se obtiene confirmación pareada con respuestas de un proveedor.
