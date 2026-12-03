/**
 * Rulebook retirement check for the dark-startup-harness pack: lists rules
 * and craft docs with no logged read in the last N days — retirement
 * candidates for the principals, never auto-removed (craft/
 * rulebook-governance.md §3: usage is measured, not remembered; the pass
 * surfaces candidates, retiring stays a removal with a dated note).
 *
 * The pack cannot log your reads — your host does. Give the check your usage
 * log: one JSON object per line, {"ts": "<ISO-8601>", "file": "<rule or craft
 * name>"}. The name's form pins its half: an `.mdc` extension or a `rules/`
 * path segment is a rule read, `.md` or `craft/` a craft read, a bare name a
 * read of both halves (older logs carry no kind) — so a rule read never
 * retires the same-named craft doc. ts needs a full date (YYYY-MM-DD…) and
 * must not run ahead of the clock: a shorthand or future stamp is a loud
 * error, never a silent read. A missing log file is a configuration error,
 * never an empty month; a malformed line is a loud error, never a silently
 * dropped read.
 *
 * Usage:
 *   node scripts/rulebook-retirement.mjs --usage <log.jsonl> [--rules rules] [--craft craft] [--days 30]
 *   node scripts/rulebook-retirement.mjs --self-test   # proves the check fires on planted logs
 *
 * Known edges, accepted: an impossible calendar date (2026-02-30) is read as
 * its rollover date — a day's drift inside a month-long window; a dotted
 * name with no rule/craft extension (rules/v1.delta) matches nothing — a
 * false candidate, the conservative direction.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PACK_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

class Usage extends Error {} // configuration or log-shape problem — exit 1, never a candidate list

/** Basename without its rule/craft extension, lowercased — a log entry may
 *  carry a path or skip the extension; the name is the identity. */
function normalizeName(file) {
  return path
    .basename(String(file))
    .replace(/\.(mdc|md)$/i, "")
    .toLowerCase();
}

/** A log entry's half: an `.mdc` extension or a `rules/` path segment pins a
 *  rule read, `.md` or `craft/` a craft read; a bare name reads both halves
 *  (older logs carry no kind — the read still counts for the rule and the
 *  same-named craft doc). Entries naming another file type are not rulebook
 *  reads and match nothing. */
function classifyEntry(file) {
  const p = String(file).replace(/\\/g, "/");
  const base = p.split("/").pop();
  const ext = base.match(/\.(mdc|md)$/i);
  if (ext) {
    return { half: ext[0].toLowerCase() === ".mdc" ? "rule" : "craft", name: base.slice(0, -ext[0].length).toLowerCase() };
  }
  if (/\.[^./]+$/.test(base)) return null;
  const segments = p.toLowerCase().split("/");
  const name = base.toLowerCase();
  if (segments.includes("rules")) return { half: "rule", name };
  if (segments.includes("craft")) return { half: "craft", name };
  return { half: "both", name };
}

/** Read the usage log into latest-read stamps per half — { rule, craft,
 *  both }: normalized name → latest read (ms). */
function readUsageLog(logPath, now) {
  if (!existsSync(logPath)) {
    throw new Usage(`configuration: usage log not found: ${logPath} — the check measures reads, it does not guess them; point --usage at your host's log`);
  }
  const latest = { rule: new Map(), craft: new Map(), both: new Map() };
  const lines = readFileSync(logPath, "utf8").split(/\r?\n/);
  lines.forEach((line, i) => {
    if (!line.trim()) return;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      throw new Usage(`usage log line ${i + 1} is not JSON — a malformed line is a loud error, never a silently dropped read: ${line.slice(0, 60)}`);
    }
    const ts = Date.parse(entry?.ts);
    if (!entry || typeof entry.file !== "string" || !entry.file || Number.isNaN(ts)) {
      throw new Usage(`usage log line ${i + 1} needs {"ts": "<ISO-8601>", "file": "<name>"} — got: ${line.slice(0, 60)}`);
    }
    if (typeof entry.ts !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(entry.ts)) {
      throw new Usage(`usage log line ${i + 1} needs a full ISO-8601 date (YYYY-MM-DD…) in ts, got ${String(entry.ts).slice(0, 40)} — a shorthand stamp is a log bug, never a read`);
    }
    if (ts > now) {
      throw new Usage(`usage log line ${i + 1} carries a future timestamp (${entry.ts}) — a read logged ahead of the clock is a log bug, never evidence`);
    }
    const hit = classifyEntry(entry.file);
    if (!hit) return;
    const map = latest[hit.half];
    if (!map.has(hit.name) || map.get(hit.name) < ts) map.set(hit.name, ts);
  });
  return latest;
}

/** The check itself, injectable for the self-test. Returns candidate lines. */
function findCandidates({ rulesDir, craftDir, usagePath, days, now }) {
  for (const [label, dir] of [["rules", rulesDir], ["craft", craftDir]]) {
    if (!existsSync(dir)) throw new Usage(`configuration: ${label} directory not found: ${dir}`);
  }
  const latest = readUsageLog(usagePath, now);
  const cutoff = now - days * 24 * 60 * 60 * 1000;
  const candidates = [];
  const scan = (dir, ext, label, half) => {
    for (const f of readdirSync(dir).filter((f) => f.endsWith(ext)).sort()) {
      const name = normalizeName(f);
      const stamps = [latest[half].get(name), latest.both.get(name)].filter((v) => v !== undefined);
      const last = stamps.length ? Math.max(...stamps) : undefined;
      if (last === undefined) {
        candidates.push(`${label}/${f} — no logged read in the last ${days} days`);
      } else if (last < cutoff) {
        candidates.push(`${label}/${f} — last read ${new Date(last).toISOString().slice(0, 10)}`);
      }
    }
  };
  scan(rulesDir, ".mdc", "rules", "rule");
  scan(craftDir, ".md", "craft", "craft");
  return candidates;
}

function parseArgs(argv) {
  const args = { rulesDir: path.join(PACK_ROOT, "rules"), craftDir: path.join(PACK_ROOT, "craft"), days: 30, usagePath: null, selfTest: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--self-test") args.selfTest = true;
    else if (argv[i] === "--usage") args.usagePath = argv[++i];
    else if (argv[i] === "--rules") args.rulesDir = argv[++i];
    else if (argv[i] === "--craft") args.craftDir = argv[++i];
    else if (argv[i] === "--days") args.days = Number(argv[++i]);
    else throw new Usage(`usage: unknown argument ${argv[i]} — see the header comment`);
  }
  if (!args.selfTest && !args.usagePath) {
    throw new Usage("configuration: --usage <log.jsonl> is required — a retirement pass without a usage log is memory, not measurement");
  }
  if (!Number.isFinite(args.days) || args.days <= 0) throw new Usage("configuration: --days must be a positive number");
  return args;
}

function selfTest() {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "retirement-test-"));
  const failures = [];
  const check = (name, ok) => {
    failures.push(...(ok ? [] : [name]));
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  };
  try {
    mkdirSync(path.join(tmp, "rules"));
    mkdirSync(path.join(tmp, "craft"));
    writeFileSync(path.join(tmp, "rules", "fresh-rule.mdc"), "");
    writeFileSync(path.join(tmp, "rules", "stale-rule.mdc"), "");
    writeFileSync(path.join(tmp, "craft", "unread-craft.md"), "");
    // same-named rule/craft pairs: a read of one half must never retire the
    // other; a bare (kindless) name still covers both
    writeFileSync(path.join(tmp, "rules", "typed-rule.mdc"), "");
    writeFileSync(path.join(tmp, "craft", "typed-rule.md"), "");
    writeFileSync(path.join(tmp, "rules", "typed-craft.mdc"), "");
    writeFileSync(path.join(tmp, "craft", "typed-craft.md"), "");
    writeFileSync(path.join(tmp, "rules", "bare-pair.mdc"), "");
    writeFileSync(path.join(tmp, "craft", "bare-pair.md"), "");
    const now = Date.parse("2026-12-03T00:00:00Z");
    const log = path.join(tmp, "usage.jsonl");
    writeFileSync(
      log,
      [
        JSON.stringify({ ts: "2026-12-01T10:00:00Z", file: "fresh-rule" }), // extensionless name still matches
        JSON.stringify({ ts: "2026-10-01T10:00:00Z", file: "nested/dir/stale-rule.mdc" }), // a path still matches
        JSON.stringify({ ts: "2026-12-01T10:00:00Z", file: "rules/typed-rule.mdc" }), // the rule half only
        JSON.stringify({ ts: "2026-12-01T10:00:00Z", file: "typed-craft.md" }), // the craft half only
        JSON.stringify({ ts: "2026-12-01T10:00:00Z", file: "bare-pair" }), // no kind: both halves
        "",
      ].join("\n"),
    );
    const base = { rulesDir: path.join(tmp, "rules"), craftDir: path.join(tmp, "craft"), usagePath: log, days: 30, now };

    const candidates = findCandidates(base);
    check("a rule read inside the window is not a candidate", !candidates.some((c) => c.includes("fresh-rule")));
    check("a rule last read before the window is a candidate, with its date", candidates.some((c) => c.includes("stale-rule") && c.includes("2026-10-01")));
    check("a craft doc with no logged read is a candidate", candidates.some((c) => c.includes("unread-craft") && c.includes("no logged read")));
    check(
      "a rule read does not retire the same-named craft doc",
      !candidates.some((c) => c.includes("rules/typed-rule.mdc")) && candidates.some((c) => c.includes("craft/typed-rule.md")),
    );
    check(
      "a craft read does not retire the same-named rule",
      !candidates.some((c) => c.includes("craft/typed-craft.md")) && candidates.some((c) => c.includes("rules/typed-craft.mdc")),
    );
    check("a bare name still covers both halves (older logs carry no kind)", !candidates.some((c) => c.includes("bare-pair")));

    let threw = null;
    try {
      findCandidates({ ...base, usagePath: path.join(tmp, "absent.jsonl") });
    } catch (e) {
      threw = e;
    }
    check("a missing log file is a configuration error, not an empty month", threw instanceof Usage && /not found/.test(threw.message));

    const expectUsage = (label, logText, re) => {
      writeFileSync(log, logText);
      let err = null;
      try {
        findCandidates(base);
      } catch (e) {
        err = e;
      }
      check(label, err instanceof Usage && re.test(err.message));
    };
    expectUsage(
      "a malformed log line is a loud error naming its line",
      '{"ts":"2026-12-01T00:00:00Z","file":"fresh-rule"}\nnot json\n',
      /line 2/,
    );
    expectUsage(
      "a shorthand timestamp (a bare year) is a loud error, never a read",
      '{"ts":"2026","file":"fresh-rule"}\n',
      /line 1 .*full ISO-8601 date/,
    );
    expectUsage(
      "a future timestamp is a loud error, never evidence",
      '{"ts":"2027-01-01T00:00:00Z","file":"fresh-rule"}\n',
      /line 1 .*future timestamp/,
    );
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  if (failures.length) {
    console.error(`retirement self-test: ${failures.length} planted case(s) did not behave`);
    process.exit(1);
  }
  console.log("retirement self-test: PASS — all 10 planted cases behaved (fresh read, stale read, never read, a rule read not retiring the same-named craft doc, a craft read not retiring the same-named rule, a bare name covering both halves, missing log, malformed line, bare-year stamp, future stamp)");
}

try {
  const args = parseArgs(process.argv.slice(2));
  if (args.selfTest) {
    selfTest();
  } else {
    const candidates = findCandidates({ ...args, now: Date.now() });
    for (const c of candidates) console.log(`retirement candidate: ${c}`);
    console.log(`rulebook retirement: ${candidates.length} candidate(s), window ${args.days} days — candidates go to the principals; retiring stays a dated decision, never this script's act`);
  }
} catch (e) {
  if (e instanceof Usage) {
    console.error(`rulebook retirement: ${e.message}`);
    process.exit(1);
  }
  throw e;
}
