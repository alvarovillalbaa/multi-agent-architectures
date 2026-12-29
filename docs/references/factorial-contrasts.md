# Factorial contrasts in a matched architecture study

In a one-factor study, change one part of a reference configuration
and keep the others fixed. To learn whether role specialization helps
more with shared tools or role-specific tools, you need the four
combinations of role and tool settings. Crossing both with two levels
of expertise gives a full `2 × 2 × 2` factorial design with eight
profiles for each task and architecture. [NIST full factorial example](https://itl.nist.gov/div898/handbook/pri/section3/pri3332.htm)

| Factor | Level 0 | Level 1 |
| --- | --- | --- |
| Roles | General | Specialized |
| Tools | Shared | Role-specific |
| Expertise | Shared | Role-specific |

Write `y(r,t,e)` for the recorded grade at roles `r`, tools `t` and
expertise `e`. A pass is 1 and a graded failure is 0. At a fixed
expertise level, compute the change from shared to role-specific tools
under each role setting. Subtract the change under general roles from
the change under specialized roles.

```text
role × tool at expertise e
  = [y(1,1,e) − y(1,0,e)] − [y(0,1,e) − y(0,0,e)]

role × tool × expertise
  = (role × tool at e=1) − (role × tool at e=0)
```

The report gives six conditional two-factor contrasts, two for each
pair of factors, and one three-factor contrast. Its values are raw
differences on the binary outcome scale. A conditional two-factor
contrast can range from −2 to 2, and the three-factor contrast from
−4 to 4. In a regression with ±1-coded levels, the three-way coefficient
is the report's three-way contrast divided by eight, because the eight
signed terms each contribute one copy of that coefficient.
[NIST effect coding and scale](https://itl.nist.gov/div898/handbook/pri/section6/pri615.htm)

## One passing configuration

In the scripted CLI test, only the configuration with all three factors
at level 1 passes.

| Expertise | General roles, shared tools | General roles, role-specific tools | Specialized roles, shared tools | Specialized roles, role-specific tools | Role × tool |
| --- | ---: | ---: | ---: | ---: | ---: |
| Shared | 0 | 0 | 0 | 0 | 0 |
| Role-specific | 0 | 0 | 0 | 1 | 1 |

At shared expertise, neither change in tool access affects the grade.
At role-specific expertise, changing tool access adds one pass under
specialized roles and zero under general roles. The three-way contrast
is `1 − 0 = 1`.

If the journal stops before the passing case's `run-result`, replay
retains the seven graded failures and marks the eighth cell unscored.
The role × tool contrast at shared expertise is still 0. Its counterpart
at role-specific expertise and the three-way contrast are `null`.
`interactions.json` and replay's `jointFactors` use the same convention.
The comparison report records seven matched scores out of eight planned
pairs. A caveat applies to any aggregate score based on matched cases
when infrastructure failures cluster in particular configurations.
[Interrupted journal test](../../test/compare-factor-runs.test.mjs)

## Verify the order that made a grade possible

In a parallel council, `explore` and `review` can settle in either order.
The final `decide` actor needs both contributions. The recorded causal
order therefore requires both settlements before the final invocation.
Swapping the sibling settlements preserves that requirement. Moving one
settlement past the final invocation breaks it even if the recorded
decision text, grade, and contributions all agree.

Replay rebuilds the workflow and records how many actor calls have
settled before each invocation or workflow decision. The original
parallel council has two settled calls before `decide`. A trace that
records one at that point fails. It cannot contribute a grade to a
paired comparison. The same check applies to finished cases inside a
stopped campaign, and an interrupted case can supply a valid prefix of
the workflow. This uses the journal order and requires no wall-clock
measurements.
[CLI regression](../../test/compare-factor-runs.test.mjs) · [Lab verification (archive)](../../SOURCES.md#archive-lab-docs-results-2026-11-25-completed-actor-stage-barriers-md)

## Keep an unscored case out of the numerator

An infrastructure failure can leave a provider receipt or a partial actor
trace. Those records establish work and cost. A grade requires a scored
case result. In a seven-case example, one passes, five fail their task
checks, and one actor throws before reaching a verdict. The tally is one
pass over six scored cases. A pass attached to the actor error would
inflate the numerator to two while leaving the contrast unscored.

Replay rejects any grade on an infrastructure failure, interrupted case,
or unstarted case. The usage audit joins the replay to the corresponding
result and checks its status, verdict, and failure reason before reporting
the case. A file hash binds the exact journal or result bytes. It cannot
prove that a separate replay report transcribed those outcomes correctly.
The original v2 router replay has one documented conversion. A completed
router reply outside the registered menu is reconstructed as a graded
`invalid_route` failure. Its archived actor receipt still counts toward usage.
[Outcome validation and cross-run evidence (archive)](../../SOURCES.md#archive-lab-docs-results-2026-11-20-architecture-outcome-consistency-md)

## Account for an overrun in an unscored case

When a request reserves `r` microdollars, outstanding liability `L`
includes that hold. A reported charge of `c` changes it to
`L - r + c`. Admission checks whether the next reservation fits.
An already admitted request can report more usage than its bound
allowed. Keep the resulting charge in the ledger even though the
actor's reply cannot earn a grade.

In the scripted campaign, the first request is admitted under
4,000,000 microdollars. The reply reports 4,000,001 input tokens and
seven output tokens. The authored rates of one and five microdollars
per token give a charge of 4,000,036. That replaces the reservation
and leaves the campaign 36 microdollars above its budget. Following
requests cannot reserve more in this run.

Amount and token caps can bind separately. With an output cap of 2,048,
a reply of 2,049 output tokens and nine input tokens costs 10,254
microdollars at the same authored rates. The unused input allowance
can keep that charge below the original reservation. The output cap
still fails, so the reply contributes usage while the case stays
unscored. Later reservations can fit the remaining budget.

The versioned plan requires input and output bounds on each
reservation. The audit recomputes its quote, matches the actual tokens
to their charge, and links an overrun to an interrupted or failed actor.
The same receipt survives a journal cut immediately after settlement.
[Regression and historical replay (archive)](../../SOURCES.md#archive-lab-docs-results-2026-11-21-architecture-usage-overrun-md)

## Reproduce the checks

From this project directory, run the independent arithmetic oracle and
the scripted CLI replay with the existing local dependencies.

```sh
node --test --test-name-pattern 'all ternary factorial panels|partial joint replay' \
  test/factor-study.test.mjs test/compare-factor-runs.test.mjs
```

The oracle uses successive subtraction to check every possible assignment
of pass, fail and unscored across the eight profiles. The CLI test exercises
the actual actor trace, grader and sealed plan. One binary outcome per
profile measures that task under the recorded conditions. Repeated runs
and a broader set of tasks are needed to assess variability and transfer.
[Verification report (archive)](../../SOURCES.md#archive-lab-docs-results-2026-11-20-architecture-factorial-coverage-md) · [Replication and randomization](https://itl.nist.gov/div898/handbook/pri/section3/pri3332.htm)
