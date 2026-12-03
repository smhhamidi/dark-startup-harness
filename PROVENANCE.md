# Provenance — what is deliberately NOT here

This pack is derived from a live, private deployment of the harness. The
build strips by construction, and a machine gate blocks a push if any of the
following appear:

- **The business itself** — no company, product, colleague or customer names;
  no client codes; no vendor names; no currencies or figures from the books.
- **The decision log** — dated rulings exist upstream; here only the pattern
  survives (every rule names its source and date, rulings bind through a
  decision log you keep on your side).
- **Project-specific craft** — guides that depend on this deployment's
  vendors, books or channels are labelled upstream and excluded from the
  build; only craft labelled portable is copied.
- **Live surface** — no hosts, endpoints, account ids, tokens or secrets,
  and no file paths that open anything live. Rule and craft bodies may cite
  the source deployment's code paths, commands and evals as *references*
  (they name where a rule is enforced, and none of them resolve or
  authenticate from outside); what never ships is anything reachable.
- **History** — this repository was born fresh and only ever received built
  output, so no scrubbed original hides in an earlier commit. The private
  source's history is not, and cannot be, part of this pack.
- **The build script and the source repo identity** — the derivation tooling
  stays private; if you adopt the pattern, write your own gate and prove it
  fires on a planted marker before trusting it. The gate's marker list is
  private by the same necessity: it is the list of names that must never be
  published, so it never ships here — the gate fails closed without it, and
  you write your own list.

## Referenced, not shipped

The pack's text cites a few items that are deliberately absent. Every one is
listed here so a reader can tell "deliberately absent" from "broken install":

| Referenced | Cited from | Status | If absent |
|---|---|---|---|
| `data-sufficiency` skill | jobs-to-be-done (frontmatter, judge step), decision-framework (closing note) | not shipped — owner-supplied by hand | Degrades, never blocks: judge with a named evaluation instead of a number |
| `ops-access-before-ask` craft | pre-task-readiness ("when installed") | not shipped — project-local craft, write your own | Degrades: the access-probe rules in pre-task-readiness still apply |
| `audit-claims-pass` craft | independent-review-before-ship | not shipped — project-local craft, write your own | Degrades: the shipped review-trace gate (independent-review-before-ship) still applies; a full pre-report claims audit is yours to write |
| `src/lib/*.ts` gates, `npm run eval` and `eval:*` | every craft doc's gate lines | reference only — they name where the rule is enforced in the source deployment; none resolve from outside | Instructed, not enforced (see the levels below) |
| `check-harness.ts` | rulebook-governance | the portable equivalent ships here: `scripts/check-sync.mjs` | Partial: the shipped check fails on the first four gate classes (orphan rule, unmapped craft, rule citing no craft, drifted copy with `--pack`); the fifth — unstamped currently-true numbers — stays with the source gate |
| The shared rulebook itself (the project's rule↔craft map and entry-file block) | 14 lines across 7 files — one-floor-in-every-tool, harness-self-improving-loops, agent-watchdog, evidence-discipline, self-improving-harness, one-floor craft, jobs-to-be-done | not shipped — it is the adopting project's own state | No gap: AGENT-SETUP steps 2–3 create it |
| Review-and-ship machinery: `scripts/review-card.mjs`, `scripts/agent-discipline-hook.mjs`, `scripts/lib/discipline-gates.mjs`, `scripts/merge-gate.mjs` (`eval:discipline-gates`, `eval:merge-gate`) | independent-review-before-ship | reference only — the source deployment's enforcement | Instructed: the review-trace rule still binds; review by hand or write your own card |
| Watchdog machinery: `scripts/session-scan.ts`, `scripts/watchdog-drop.mjs`, `scripts/watchdog-server.mjs`, `scripts/discipline-tick.mjs`, `.github/workflows/watchdog.yml`, the `data/output/*` feeds | agent-watchdog | reference only — host machinery | Instructed: run the daily check by hand; the rule's bounds still apply |
| Non-eval npm scripts: `ci:state`, `check:craft-pack`, `check:discipline`, `check:harness`, `check:report`, `discipline:report`, `discipline:tick`, `evals:for`, `goal:feedback`, `query`, `scan:sessions`, `self-verify`, `watchdog:tick`, and the money-write wrappers `rails:approve`, `topups:pass`, `batch:accounting`, `db:migrate:remote`, `db:migrate:local` — with their `tests/evals/*` pins and workflows | self-improving-harness, evidence-discipline, agent-watchdog, second-order-thinking, pre-task-readiness, independent-review-before-ship, one-floor-in-every-tool, keep-current-shared-craft | reference only — source-repo commands | Instructed: the habit stands; the command is yours to write |
| `npm run rulebook:retirement` | rulebook-governance | the portable equivalent ships here: `scripts/rulebook-retirement.mjs` | Partial: the candidate list ships (any JSONL usage log, `--self-test` proves it fires); the monthly refresh workflow and the 35-day freshness gate stay with the source deployment |
| `scripts/scrub-markers.txt` | check-scrub.mjs (header and failure text), check-sync.mjs (manifest lane) | never ships — it is the list of names that must never be published | Intended: the gate fails closed without it; write your own list and prove it fires on a planted marker |
| SessionStart / pre-commit hook configs | startup-and-drift-gates | recipes only — the pack ships no installed hooks | Degrades: the session-start habit is text until you install one |
| "Match?" | 9 rule and craft files | the source business's name for the books-vs-system check, kept as a term | Cosmetic: read it as "does the number match the books" |

The shipped `persian-writing` skill is third-party work (upstream MIT,
fonts SIL OFL — see CREDITS.md). Its host's private layer was removed for
this pack: the host's provenance wording, one host-only routing row with
its private review-gate file, and the host variants and development trees
(`universal/`, `tests/`, `evals/`, repo dev docs and the banner). One
reference is host-authored and ships because it is fully portable and
names no host: `references/gate.md`, the outside review loop for prose
that ships. Everything else is the upstream body: SKILL.md, references,
scripts, and the bundled fonts and word list the scripts need. The
skill's own MIT licence file travels inside the skill directory.

## Enforcement levels

Per task-continuity-contract: **instructed** (prose only) / **fixture-tested**
(a synthetic scenario passes) / **host-integrated** (wired into the host) /
**witnessed end-to-end** (observed live). In this pack, every gate line
citing `src/lib/*.ts` or `npm run eval:*` is **instructed**. What ships and
runs: `scripts/check-scrub.mjs` (fails closed; prove it fires on a planted
marker), `scripts/check-sync.mjs` (`--self-test` proves it fires on thirteen
planted defect classes, including a dead relative link, an extensionless
craft citation, an oversized "provenance header" that is really drift, a
missing `--entry`, `--rules` or `--craft` in adopter mode, a sync-map
pairing drift and a manifest
fingerprint mismatch),
`scripts/rulebook-retirement.mjs` (`--self-test` proves it fires on ten
planted cases: a fresh read, a stale read, a never-read doc, a rule read
that must not retire the same-named craft doc and its mirror, a bare
kindless name covering both halves, a missing log, a malformed line, a
bare-year timestamp and a future timestamp), and
`scripts/adoption-test.mjs` — a fixture install of the whole pack into a
throwaway project, the pack's own **fixture-tested** proof that all four
shipped checks behave on the receiving side, not just on the publisher's —
the scrub gate included (planted markers in plain text, a NUL-containing
binary, BOM-less UTF-16 and the ignore-list all fail it, and with no marker
list it fails closed), and the retirement check firing on planted logs.
`MANIFEST.json`
fingerprints every shipped file; `node scripts/check-sync.mjs` verifying the
manifest is the received pack's completeness check — nothing missing,
nothing swapped after packing. An installation report states **enforcement
coverage** — which checks are green because a machine ran them — never just
copied files and reachable documents.

Dates and source labels (owner ruling / agent default / agent inference) are
kept deliberately: they are the portability lesson itself, and a date alone
identifies nothing.
