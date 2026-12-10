# Source publication

The December 10, 2026 private GitHub snapshot contains the benchmark and
provider adapters, agent source, design fixtures, tests, protocol notes,
and the experiment summaries. It includes the native Decisions readout from
the public-benchmark study. Source checks use scripted provider responses.
[Decisions readout](results/2026/12-04/public-benchmarks-v1/decisions-readout-v2.json)

The original workstation retains the historical provider traces, SQLite
ledgers, complete replay archives, and discovery notes. Links in the retained
summaries may refer to those original files. Use the same source revision and
its corresponding archive to reproduce a historical campaign. A new offline
campaign can use this snapshot's fixtures.

The existing local Node environment passed all 27 checks for the graph
runner and public benchmark before publication. No dependency installation,
live provider request, worktree copy, or app build was needed for this check.
Storage Guard measured 1.7 GiB free. LAB's standing storage exception applied
to the bounded Git snapshot. The original archives stayed in place.

```sh
node --test test/graph-bench.test.mjs test/public-benchmarks.test.mjs
```
