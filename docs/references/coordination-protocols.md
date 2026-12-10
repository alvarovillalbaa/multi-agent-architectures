# Distributed optimization, authenticated agreement, and durable coordination

These additions give the mechanism inventory executable reference implementations for three open coverage areas. The implementations use local fixtures and deterministic scenarios so that correctness can be checked independently of model quality. [Baseline mechanism inventory](../results/2026/12-04/coordination-mechanisms-v1/README.md)

## Distributed constraint optimization

`solveDpop` handles bounded discrete agents with unary utilities and binary constraints, including infeasible cells and disconnected components. It assigns binary factors to the deeper endpoint in a depth-first pseudo-tree. Agents send utility tables over their ancestor separator. A downward VALUE pass recovers assignments from selected contexts. A missing utility message produces an incomplete outcome, and a complete infeasible problem produces a separate outcome. The driver schedules the logical messages locally. [Implementation](../../src/distributed-optimization.mjs) · [DPOP paper](https://ijcai.org/proceedings/2005/21)

The paired Max-Sum implementation sends normalized utility vectors across the same binary graph until they stabilize or hit the round cap. The report preserves both convergence and the feasibility of the decoded assignment. When local argmax choices tie, independently chosen values may be incompatible even when the vectors have stabilized. The bounded study compares both methods with exhaustive enumeration. [Max-Sum paper](https://profs.scienze.univr.it/~farinelli/pubs/farinelli-AAMAS-08.pdf)

## Authenticated Byzantine agreement

The synchronous agreement driver runs one Dolev–Strong-style signed broadcast for each proposer. Signatures bind the value, proposal owner, ordered signer prefix, membership, and epoch. A value requires a chain of the correct length for its round with each signer used once. Honest replicas forward the values they discover. After `f + 1` rounds they discard equivocal and missing broadcasts and run the same deterministic selection over the resulting vector. The test driver covers silent, equivocating, forging, late, and duplicate-signer participants. [Implementation](../../src/byzantine-agreement.mjs) · [Dolev and Strong](https://epubs.siam.org/doi/abs/10.1137/0212045)

The studied model assumes fixed membership, authenticated keys, delivery of honest traffic by the round deadline, and a bound on faulty participants. Test fixtures generate reproducible keys solely for local evidence. This implementation supplies authenticated synchronous agreement, with production network transport and asynchronous partition tolerance outside that model.

## Durable multi-user workflow

The SQLite runtime records a hash-linked journal of signed user commands and reconstructs state from the journal after reopening. Roles and public keys are frozen in the workflow definition. A requester submits or withdraws, and distinct risk and operations principals must approve before any effect becomes eligible. The store rejects stale versions, modified idempotency keys, unauthorized actors, and approvals that arrive after the deadline. Two concurrent writers can submit against the same version. The database serializes them and returns a version conflict for the losing writer. [Runtime](../../src/durable-coordination.mjs) · [Local CLI](../../bin/durable-coordination.mjs)

The approval transaction creates an outbox entry. A local worker claims it with an expiring lease and a fencing counter. Delivery to the synthetic effect table uses a stable idempotency key and is acknowledged separately. A subprocess crash between delivery and acknowledgement exercises lease recovery and replay of the same committed effect. Exactly-once application is verified for the local destination that implements that idempotency key. Independent external destinations need their own idempotency and authorization contracts. [Process and replay harness](../../bin/coordination-protocol-study.mjs) · [Temporal history model](https://docs.temporal.io/durable-execution)

The CLI accepts a JSON operation payload on standard input and uses the host clock by default. This is a local service boundary. A deployed version would still need independently authenticated clients, scoped reads, operational key management, and an external destination contract.

## Live comparisons

The full native roster uses six task fixtures across the same three strata and purpose-limits itinerary side effects to instruction tasks. After development the active multi-agent finalist and the strongest standby variant are frozen against direct and same-agent revision controls on a fresh cohort. The separate protocol comparison uses model outputs as factor extraction, signed replica proposals, or role decisions before executing the deterministic protocol. It compares with a direct answer on the same fixtures, and reports task correctness separately from protocol integrity. These arms represent different architectures and deliberately retain their actual call counts. [Native live runner](../../bin/coordination-live.mjs) · [Protocol live runner](../../bin/coordination-bridge.mjs)
