# Task-weight routing

> Portable craft. Assign model strength to **task weight**, not to habit. A cheap model on judgment work produces a confident wrong answer whose cost exceeds the token saving.
> Renamed 2026-12-03 from "model-weight routing" (owner ruling): the weight is the task's, not the model's — the old name read as routing by model weights (parameters) or as weighted traffic-splitting.

Complements the high-stakes class B section of [`second-order-thinking.md`](second-order-thinking.md) (owner-facing review must be strongest) and [`evidence-discipline.md`](evidence-discipline.md) (a wrong judgment is not caught by HTTP 200).

## First principles (trunk)

1. Work has a **detectability** of error, and detectability means *coverage*: a cheaper model is safe only when an independent probe covers the failure modes that actually occur. A named test that asserts the wrong thing — or code written to the test — catches nothing. Mechanical-looking work can hide judgment (a Persian RTL layout break looks mechanical until it isn't; the pack's own bilingual rule exists for exactly that).
2. Judgment work (architecture, ambiguous root-cause, money/security paths, any review/audit — and the exam of [`second-order-thinking.md`](second-order-thinking.md)'s class B) has **low detectability**. The failure mode is a fluent wrong answer.
3. Token cost is linear; a wrong judgment on money, trust, or direction is not. Optimise for error cost, not for token cost, on that class.

## Routing — two axes, either one up-tiers

Weight is not one axis. Score the task on both; the higher score wins.

| Axis | Ask | Up-tier when |
|------|-----|--------------|
| **Detectability** | does an independent probe catch a miss, for the failure modes that actually occur? | no probe, or the probe covers the wrong thing |
| **Blast radius** | what does a wrong answer cost — money, security, tenancy, trust, direction? | more than a re-run |

| Weight | Examples | Model |
|--------|----------|--------|
| Mechanical, low blast radius | search, format, boilerplate, mechanical edits | Light |
| Bounded implementation, probe covers it | a named change with a named test that asserts the real failure modes | Medium |
| Judgment, or anything money/security touches | architecture, unclear RCA, any review/audit/exam — including mechanical-looking work on a money path | Strongest |

**When in doubt:** higher tier. Doubt means an axis is unscored — score it.

This does **not** force the host editor to switch the parent chat model. It **does** gate: subagent model choice, review/audit assignment, and claiming that judgment work is done after a light pass.

## Calibration and feedback

- **Calibrate the tier mapping once**, the way [`second-order-thinking.md`](second-order-thinking.md) calibrates a reviewer lane: a planted defect the lower tier must catch. A tier that passes the planted defect is not the tier the table claims.
- **"Strongest" is a pinned list, not a feeling.** The project keeps its current tier mapping (which models count as light/medium/strongest now) in its own configuration and refreshes it when the roster changes — strength is domain-dependent: a model strongest at code can be mid at Persian prose.
- **A tier miss that reaches the owner is a routing-table defect**, not just a task failure: log it and reclassify the task type upward, same turn (`failure-stuck-loop-learning`).

## Anti-patterns

- Using a light model for a review and ticking Class B / exam Pass.
- Labelling architecture as "just implementation" to justify a cheaper model — and labelling a money-path task as "mechanical" for the same reason.
- Picking strongest for every mechanical grep (waste, not a gate failure). Chronic over-tiering is also a signal: the middle tiers are not trusted, so the table is mis-calibrated.

## Gate

Reference gate implementation: `src/lib/model-weight-routing.ts` (`assertModelWeight`, `npm run eval:model-weight`) — the source deployment's name for this check; instructed, not shipped (PROVENANCE, "Referenced, not shipped").

## Validity boundary

Does not replace Class B, TDD, or domain safety. Does not claim a particular vendor ranking — "strongest" means the strongest model available to this agent for that turn, per the project's pinned tier mapping, not a branded name.
