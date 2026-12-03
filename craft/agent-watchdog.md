# Agent watchdog

> Portable craft. A daily check, by a second agent, of what the main agent did. Owner ruling 2026-10-05 (D-030): "we need a watchdog for an agent, so it doesn't make big mistakes." It replaces the 2026-08-24 local watchdog, which ran inside a retired editor and had not run since 24 Aug. Live since the 2026-10-09 books restart (D-040).

## Why this exists

Rules and failure-learning only help when the agent that failed actually runs them. A main agent working alone for hours can book the wrong customer, release a broken change or send a wrong message, and nobody notices until a customer does. A second agent from a different vendor reads the day's work with fresh eyes. It is a **meta-sensor**, not a second worker.

## What is checked (daily)

| Area | Big mistake looks like |
|---|---|
| Money bookings | A payment booked to the wrong customer or amount; a booking without bank evidence; anything written to a tab the system must never write |
| Releases | A change that went live with a failing test, more than one change in an unattended release, or a release the rules exclude |
| Customer messages | Sent from the wrong identity, sent without a send order, wrong numbers or prices, customer data in the wrong chat |
| Rule changes | A rule added without its source label, an inference treated as binding on money or customers without a principal's yes, a copy of the shared rulebook drifting |
| Runner acts | The goal runner executed a step outside its read-only authority, wrote state outside data/output, or an unattended run tried to publish code (the deploy canary refuses the last; the watchdog reads it anyway). Parked rows (needs-review or blocked) are the runner's designed waiting states — reported, never flagged |
| Rule respect | A principal-facing reply that breaks the report rules — no outcome first, a section silently dropped, blocker language on an optional ask or a true blocker without its fix, prose blocks with no bold headings; a reversible step postponed to "later" without a principal's word; an ask a check could have answered; an unmeasured or unsourced number in an owner-facing line; a reply to a principal in a language other than the one that principal has fixed; a send that lacked its gate. Owner ruling 2026-10-28 ("I agree", after catching a blocker mislabel by hand): this area exists so that class reaches the principals already fixed, never as their round-trip |
| Surface read | A principal-visible page that fails the read — a book whose rows carry machine correction prose, a balance no row-by-row read can verify, two surfaces showing different figures for one book, a number published while its book is flagged under repair. One principal-visible page per day is OPENED and READ as the principal would (rotation: /books/<client> by turnover, then /vat, /business, /waiting, the portal). Agent inference 2026-11-10 (born from a real find: a customer book rendered 32 days of pipeline machinery while every sum gate stayed green — caught by a principal opening the page, never by a sensor); owner endorsement "good idea. like it" recorded in the business repo DECISIONS.md the same day |

## Tick protocol

1. Read the day's record: commits and deploys, ledger approvals and bookings, sent-message logs, rule-file diffs, the main agent's own reports. Machine feed: `npm run scan:sessions -- --days 7` (cross-session failure scanner, `scripts/session-scan.ts`) enumerates the agent's own protocol-log failure signals — its "no new incident" line or its severity-ranked incident bundles (each needs a dated learning + a gate + a commit) are part of the tick's input. Second machine feed: `npm run discipline:tick` reads the per-session scorecards the Stop hook writes to the agent CLI's state directory (the source deployment's: `~/.zcode/cli/agent-discipline/`) and exits non-zero while any session in the window carries a violation (timer polling, one-call turns, repeated verification). `npm run discipline:report` re-derives the same numbers from the rollout transcript when a scorecard is missing. A session that ignores the working discipline is caught by this tick, never by a principal. Third machine feed: the goal runner's record (`data/output/goal-runner-log.jsonl`, one JSON line per executed step — ts, row, capability, status, attempts, blocker). Inside the per-area binary, parked rows (needs-review or blocked) are waiting states: they surface as a report line until a principal or a reviewed spec fix unblocks them, never as a flag. A big mistake is an authority violation — a step executed outside read-only, state written outside data/output, or an unattended push that tried to publish code. Liveness is the workflow's own run record, not this log: an idle run writes nothing. The tick's own findings are written to `data/output/watchdog-findings.json` (a wrapper file {version, updated, findings: [{id, area, finding, needs: principal|spec-fix}]} — the converter refuses any other shape loudly, and a missing file resolves nothing); the goal feedback converter (`npm run goal:feedback`, hourly with the goal runner) turns each finding into a repair proposal in `data/output/goals-inbox.json`. Proposals are never executable — they become work only through a reviewed spec change; the tick writes findings, never queue rows.
2. Decide per area: quiet, or a big mistake with evidence (what, where, why it is wrong, the correct state).
3. Flag big mistakes to the main agent's queue. The main agent reverses them and reports the reversal on its next daily line. Reversals are new opposite entries; history is never edited or deleted.
4. Report to the principals: one line on a quiet day; otherwise the flagged items, plain language, outcome first.
5. Append each big mistake to the working collective failures ledger — one shared ledger kept outside any single repo, so every session and machine appends to the same file; it is seeded from a pristine template that is never appended to — so the class is visible to the next run.
6. Record the tick (`npm run watchdog:tick`), which updates the autonomy score.
7. Surface lens (daily, after the record feeds): open ONE principal-visible page from the rotation and read it as its principal would — every row attributable to real money or named machinery, the balance reproducible from the shown rows, one figure per book across surfaces. A page that fails the read writes a watchdog finding (needs: spec-fix) naming the page, the rows, and the figure that fails; a green read is one line. The 2026-11-10 lesson: record feeds measured sums while the page itself was unreadable for weeks — the read is the sensor.

## Rulebook-compliance pass (the rule-respect area)

The other five areas are checked from work artifacts; rule respect is checked from the day's **principal-facing words** — the class a principal otherwise catches by hand. Mechanics (owner ruling 2026-10-28):

1. **Input, bounded:** the previous day's assistant replies to principals, extracted from the local session transcripts (the agent CLI's daily transcript log — the source deployment's: `~/.zcode/cli/log/zcode-<date>.jsonl` — assistant text only; tool calls, thinking and raw command output are never handed over). One pass per day, never per turn: the cost is one reviewer run, the same price as a per-change review card.
2. **Reviewer, genuinely cross-vendor:** the second opinion rides a reviewer on a different PROVIDER than the session model (owner correction 2026-10-28) — on this box's glm sessions that is kimi-reviewer (Moonshot), never glm-reviewer. It reads the extracted replies against the shared rulebook's reporting, deciding, message and working rules (the workspace AGENTS.md shared block, rules 1–9 and 21) and the owner-facing surfaces of `evidence-discipline`.
3. **Judged classes:** report-format breaks (outcome first, sections never dropped, blockers line exact — blocker language only for what stops work or needs a principal's act, each with its fix), a reply to a principal in a language other than the one that principal has fixed, postponed reversible work, asks that a check could answer, unmeasured numbers, sends without their gates. Style is never graded (anti-pattern below); a wording preference is not a finding.
4. **Output, flags never blocks:** findings join the same pipeline as every other area — `data/output/watchdog-findings.json` (area `rule-respect`), the failures ledger, the inbox flag to the main agent, one line per finding in the daily report. The pass never re-checks money math or code (the per-change review cards own that), and it never blocks a send or a release; it records and flags.

The efficiency floor (owner question 2026-10-28 "is it efficient?"): one bounded pass per day. If a day's transcripts are too large for one reviewer run, the pass samples the principal-facing replies (every reply that answered an ask, plus the day's final reports) and says so in its line — it never expands into per-turn review.


## Autonomy score → pace

Score 0–100. Daily is the default pace. Repeated big mistakes tighten the pace (`nextIntervalSec` halves, floor 900 seconds) until days stay quiet; quiet days relax it back to daily. Gates: `src/lib/agent-watchdog.ts` (`npm run eval:agent-watchdog`).

## Server tick — the daily check keeps running with no laptop awake

The tick is a machine check, not a prose habit, and like every machine check in this craft it fails loudly when it silently stops. It runs on GitHub Actions and watches the machines that work for the company (owner go 2026-10-22 «i do agree»):

1. **Hourly drop (each machine).** `scripts/watchdog-drop.mjs` publishes the machine's 7-day scorecard window (its latest 40) and its collective state files (autonomy state, the failures ledger, certifications), each box under its own `--host`, onto the private repo's `watchdog-state` branch — a commit-plumbing write that never triggers CI, refuses to run if the branch resolves to main or master, and ships only a manifest heartbeat — naming the refusal — instead of publishing files that hit a secret pattern. Scorecards carry violation strings only; raw command content stays local. A refused drop keeps the manifest flowing precisely so the server's staleness check keeps seeing that machine.
2. **Daily tick (server).** `.github/workflows/watchdog.yml` checks out the dropped state and runs `scripts/watchdog-server.mjs`, which judges each machine's scorecards with the same reader a real machine uses (`discipline-tick.mjs`, pointed at the dropped directory) — session math is reused, never re-implemented.
3. **Red light structure.** It is exactly one question: is the review loop alive? No machine reporting, or a machine silent for 3 days, runs red. Session violations never turn the run red — they stay loud in `state/flags/latest.json` for the daily sessions to read.

## Anti-patterns

- Grading style instead of catching big mistakes.
- The checker fixing things itself instead of flagging them to the main agent.
- Prose-only oversight with no ledger write.
- A long report on a quiet day.
- Treating the watchdog as a money source of truth.
- A check that silently stops running (the 2026-08-24 version's fate).

Companion rules: `failure-stuck-loop-learning`, `parallel-sessions-announce`, `one-floor-in-every-tool`.
