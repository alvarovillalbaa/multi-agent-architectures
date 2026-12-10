# Protocolo del banco de pruebas

## Contratos de ejecución

| Objeto | Identidad y contenido |
| --- | --- |
| `ArchitectureSpec/v1` | Grafo propuesto, capacidades registradas, visibilidad, canales, políticas de activación, límites y conjuntos de nodos activables. [Validador](../../src/graph-contract.mjs) |
| `TrialManifest/v1` | Tarea, estrato, semilla, arquitectura, proveedor, modelo, puntuación, tope, repetición y código identificado por hash. [Constructor del plan](../../src/graph-plan.mjs) |
| `ExecutionTrace/v1` | Dependencias que se activaron, tiempos, argumentos efectivos, trabajo visible, propietario, estado, versiones de artefacto, causa de parada y puntuación reconstruible. [Motor y replay](../../src/graph-engine.mjs) |

El hash se calcula sobre JSON canónico con claves ordenadas. Una arista elige la condición terminal, la proyección permitida y la transferencia de control. `subset` permite iniciar D tras A+B mientras C sigue activo. El fan-in final espera C y E. Los lazos propios tienen un máximo explícito y los ciclos entre roles se representan con rondas finitas. Una decisión selecciona una plantilla o activa un grupo conocido. Una opción inválida se registra como fallo y el grafo sigue dentro de su registro.

Un handoff cambia el propietario de la responsabilidad. Una llamada a un agente como herramienta conserva el propietario hasta la devolución al llamador. El historial de rol tiene alcance propio y la pizarra aplica las vistas filtradas de cada rol. Dos escrituras sobre la misma base guardan la primera propuesta y una alternativa atribuida. La versión y el orden quedan en eventos. Las decisiones humanas de los fixtures llevan la marca `simulated: true`, incluso la revisión asíncrona y el escalado.

## Corpus y criterios

El corpus contiene 24 tareas de desarrollo, 9 de piloto y 36 de holdout. Cada partición tiene el mismo número de tareas de instrucción, objetivo y juicio. Las nueve familias quedan ligadas a una sola partición y cada caso conserva semilla, estado inicial, permisos, rúbrica, verificadores y criterio de fallo crítico. El oráculo usa búsqueda de itinerarios factibles, enumeración de agendas pequeñas y comparación de etiquetas con hechos ficticios. El evaluador no participa como agente del grafo. [Corpus y puntuación](../../src/graph-corpus.mjs)

La comparación de presupuesto igual usa el mayor techo de episodio para los brazos pagos del mismo bloque. Sus controles son llamada directa, agente con herramientas y un agente con revisiones. El simulador y la regla barata dan referencias gratuitas. La comparación de calidad objetivo usa capas de 512 y 1.024 tokens de salida y un umbral de 80 %. El simulador de respuestas hace explícita su dependencia del nivel para verificar el análisis.

El análisis mantiene juntas las repeticiones de cada tarea. Los intervalos usan 2.000 remontajes estratificados cuando hay al menos ocho tareas pareadas por estrato evaluado. El informe conserva observaciones individuales, causas de fallo y recuentos discordantes cuando faltan pares. Los costes pendientes impiden una promoción. Para promover se exige una mejora de 5 puntos de acierto con límite inferior mayor que cero y sin más fallos críticos, o una reducción del coste por acierto de 20 % con calidad dentro de −3 puntos y p95 dentro de +10 %. El archivo de selección liga el criterio y el informe de desarrollo al holdout.

## Correspondencias con publicaciones

| Publicación | Familia | Supuesto que cambia | Reproducción disponible | Hueco |
| --- | --- | --- | --- | --- |
| *Towards a Science of Scaling Agent Systems* | Individual, independiente, centralizado, descentralizado e híbrido | Quién ve las propuestas y quién agrega | `direct`, `independent`, `council`, `ring` y `hybrid` ejecutan análogos personales | Benchmarks originales, parámetros exactos y escala del estudio. [Artículo](https://arxiv.org/abs/2512.08296) |
| *AFlow* | Búsqueda sobre workflows | Selección aleatoria o guiada por resultados | Seis candidatos por política en un subconjunto de desarrollo y evaluación en el resto. Se registran intentos y coste de diseño por separado | Generación de código y búsqueda en árbol a escala del artículo. [Artículo](https://proceedings.iclr.cc/paper_files/paper/2025/hash/5492ecbce4439401798dcd2c90be94cd-Abstract-Conference.html) |

La taxonomía también materializa árbol jerárquico, estrella, equipos por representantes, vecinos en anillo, malla, debate, pizarra, crítica acotada y subconjuntos cancelables. `team-lifecycle` forma un equipo registrado y cancela el trabajo pendiente cuando el coordinador lo disuelve. `offer-assignment` adjudica por confianza entre ofertas de nodos autorizados y `shared-queue` admite una única reclamación de la tarea por episodio. Las firmas estructurales agrupan candidatos equivalentes por renombrado y las firmas por caso identifican coincidencias de ejecución. La equivalencia de firma es una pista para revisar diferencias antes de deduplicar una campaña. [Trazas de coordinación](../results/2026/12-03/architecture-live-admission/README.md)

La memoria entre episodios, las tareas largas, el streaming externo y la revisión humana real requieren mediciones propias. El bloque `mixed-models` liga otro modelo a actores registrados y conserva el mismo grafo, proveedor, tareas y techo por episodio en los dos brazos. Solo admite presupuestos de exploración y requiere calibración de ambos modelos para usar respuestas reales.

## Protocolo de crédito

La instrucción de esta ronda prioriza crédito disponible de Gateway y fija un máximo de $50 para OpenAI directo. El plan 03 conserva sus techos de $30 total, $3 de calibración, $12 de exploración y $15 de confirmación. La asignación efectiva por proveedor depende del crédito personal disponible tras los demás planes de la cartera. La siguiente mensualidad de $35 queda como propuesta, dividida en $5, $15 y $15.

El adaptador de Responses usa OpenAI Agents SDK y guarda un hash del cuerpo, la asignación del rol, los IDs de respuesta y petición y la evidencia del proveedor. El brazo separado de Decisions usa el SDK oficial con Luna y un menú de plantillas. El adaptador de Gateway usa el endpoint compatible con Responses y requiere evidencia del backend y de la facturación de sistema. El transport precisa credenciales personales cargadas sin imprimirlas. El modo live exige `--budget` positivo y las mismas asignaciones en el registro persistente del ciclo. [Precios de OpenAI](https://developers.openai.com/api/docs/pricing) · [Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) · [Decisions](https://developers.openai.com/api/docs/guides/decisions) · [Hydrogen en Gateway](https://vercel.com/ai-gateway/models/google/gemini-4-hydrogen)

La reserva por llamada usa el tamaño en bytes del cuerpo y margen para el formato del proveedor, topado en 8.192 tokens de entrada, más el límite de salida. Las tarifas de reserva incluyen margen sobre las tarifas estándar verificadas. El ledger usa transacciones SQLite para exigir simultáneamente el límite de fase, ciclo, proveedor y episodio. Un `pending` ocupa su reserva hasta reconciliación; un ID de respuesta duplicado se registra una sola vez como coste. Cada inicio conserva su ID. `resume` reclama los ensayos todavía libres y conserva las trazas parciales de los que ya iniciaron. [Ledger](../../src/graph-ledger.mjs)

```sh
node --env-file=/path/to/provider.env bin/graph-bench.mjs probe
node bin/graph-bench.mjs estimate --plan /path/to/authorized-calibration-plan.json
node --env-file=/path/to/provider.env bin/graph-bench.mjs run --live \
  --budget 3 --ledger /path/to/cycle-ledger.sqlite \
  --plan /path/to/authorized-calibration-plan.json --out /path/to/fresh-calibration-archive
```

El siguiente bloque de pago es una calibración que cubra los tres estratos. Si falta crédito para una comparación balanceada, se conserva la estimación y el hueco queda sin medición. La selección de exploración, la ablación elegida y el plan de análisis quedan sellados antes de medir calidad en la nueva cohorte. Esta ronda usa fixtures para probar el recorrido completo y conserva separados los números de proveedor aún pendientes.

El comando `portfolio` deriva una asignación sellada del crédito confirmado y de la deuda pendiente por proveedor. Usa los techos del ciclo en céntimos y reserva crédito directo para APIs reales antes de distribuir el resto. `plan --portfolio` liga el importe de arquitecturas y el hash de la asignación al ciclo. Prepara la fase con `--max 1` para estimar un microcaso por estrato. Después de una calibración medida, `qualify --input DIRECTORIO` sella la evidencia y `plan --calibration RECIBO` la liga a desarrollo o confirmación. El registro del mismo ciclo debe contener los ensayos y los importes de ese recibo.

Gateway consulta el catálogo y el saldo como observaciones separadas. Un catálogo accesible sigue requiriendo consulta autenticada a `/v1/credits`. Las reservas pendientes reducen el crédito usable para nuevos despachos. `--gateway-backend` fija el backend para admitir mediciones en el bloque y por defecto espera `google`. El adaptador compara el backend observado y exige un único intento de sistema. Una discrepancia conserva el cargo estimado si hay recibo válido y detiene el bloque. [Metadatos de enrutamiento y credenciales](https://vercel.com/academy/ai-gateway/bring-your-own-keys)

`plan --experiment mixed-models --mixed-model gpt-6-luna --mixed-actors choose` prepara el contraste cuyo selector usa otro modelo y conserva el modelo principal en los workers. Se pasan `--calibration` y `--mixed-calibration` con los respectivos recibos para ejecutar con proveedor. Para ensayar el mismo bloqueo de factores sin proveedor, `plan --experiment mixed-models --max 1` usa las dos identidades del fixture y $0.
