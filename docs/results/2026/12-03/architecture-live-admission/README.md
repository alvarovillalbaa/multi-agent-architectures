# Coordinación de equipos y admisión de la campaña en vivo

Este seguimiento amplía el catálogo a **417 configuraciones estructurales**. Añade tres patrones al registro y ejecuta 18 ensayos preparados, con dos órdenes de llegada sobre los tres estratos. Ambos informes se reconstruyeron byte a byte con `fetch` deshabilitado. El informe del holdout anterior de 216 ensayos conservó su hash canónico al reproducirse con el código actual. [Catálogo](design/catalog.json) · [Holdout de la campaña v3](../architecture-plan03-v3/holdout/report.json)

| Patrón | Evidencia |
| --- | --- |
| Formación y disolución | El coordinador activa un equipo registrado. Tras recibir el primer trabajo, retira el equipo y conserva ese trabajo. La rama aún activa se cancela y su respuesta tardía queda en el registro. [Trazas](perfect/runs.jsonl) |
| Ofertas | La decisión compara la confianza de los nodos registrados y adjudica el trabajo posterior a una sola opción. [Trazas](perfect/runs.jsonl) |
| Cola compartida | Con los dos órdenes lógicos cambia el destinatario. En cada episodio solo empieza un trabajo adjudicado. [Primer orden](perfect/runs.jsonl) · [Orden inverso](reverse/runs.jsonl) |

El contraste `mixed-models` ejecutó otros seis ensayos preparados. Los dos brazos comparten el hash del grafo y el techo de coste. En la prueba de transporte del SDK se observó un selector Luna y un worker Sol bajo la misma ruta OpenAI, con una reserva y un recibo por petición. El informe de fixtures volvió a coincidir byte a byte al reproducirse sin red. [Plan](mixed-models-plan.json) · [Informe](mixed-models/report.json) · [Pruebas del SDK](../../../../../test/graph-bench.test.mjs)

El pase final `env -i PATH="$PATH" node --test --test-concurrency=1 test/*.test.mjs` completó 69 tests sin fallos, cancelaciones ni omisiones. La prueba histórica que crea y reproduce varias campañas había agotado su límite de 10 segundos en intentos anteriores. Se amplió su tiempo a 30 segundos y se mantuvieron las aserciones. Los archivos de seguimiento ocupan 2,9 MiB. El ledger usado solo para verificar admisión se eliminó de su directorio temporal al salir. [Prueba histórica](../../../../../test/compare-factor-runs.test.mjs)

El reparto de ejemplo reserva $15 de OpenAI directo a APIs reales antes de aplicar las proporciones. A arquitecturas le corresponden $13,33 de Gateway y $16,66 de OpenAI, con el sobrante de redondeo sin asignar. Las cifras ilustran las entradas de $60 y $90 del brief. La asignación efectiva requiere saldo de Gateway y saldo directo utilizable tras los otros compromisos. [Reparto de ejemplo](illustrative-portfolio.json)

Se invocó la ruta de calibración sin credenciales y la de exploración sin un recibo de calibración. Ambas se detuvieron antes de reclamar ensayos. La consulta del ledger confirmó **cero ensayos reclamados y cero llamadas reservadas**. Una prueba independiente con el SDK real simuló la pérdida de respuesta tras el envío y confirmó que se conserva la reserva y se emite una sola llamada incluso si el nodo permite reintentos. [Comprobante de admisión](admission-verification.json) · [Pruebas](../../../../../test/graph-bench.test.mjs)

## Bloque de proveedor

El runner se ejecutó en Seatbelt con acceso de red deshabilitado y sin proxy HTTPS en el entorno. Las comprobaciones de metadatos de OpenAI y las consultas separadas al catálogo y saldo de Gateway fallaron con `ENOTFOUND` antes de HTTP. Sigue pendiente medir coste, latencia y acierto con respuestas reales. El gasto de esta ejecución fue **$0**. [Entorno](runtime-network.json) · [Preflight autenticado con las claves del entorno](provider-preflight.json)

La siguiente ejecución requiere una sesión autorizada con acceso HTTPS a `api.openai.com` y `ai-gateway.vercel.sh`. Si la sesión aprobada proporciona un proxy HTTPS, el Node instalado admite `--use-env-proxy`. Primero se repite `probe` con el transporte de la sesión. Después se fija el sobre del ciclo y se ejecuta la calibración de Gateway si su saldo personal alcanza. Tras ese bloque, `qualify` deriva el recibo necesario para admitir exploración y confirmación. [Protocolo](../../../../references/architecture-plan03.md)
