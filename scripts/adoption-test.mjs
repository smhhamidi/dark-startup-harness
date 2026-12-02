/**
 * Adoption test for the dark-startup-harness pack: a dress rehearsal of the
 * install, run once by the adopting project right after copying the pack in.
 *
 * Copying files into a project proves nothing was *copied wrong* only if
 * something then *reads* them the way the real project will. So this script
 * builds a throwaway project (rules/ + craft/ + an entry file naming the
 * routing table and every craft doc), then drives scripts/check-sync.mjs
 * against it in the exact modes the adopter will use, and requires each one
 * to behave:
 *
 *   1. clean install        → check-sync adopter mode passes (files readable,
 *                              citations resolve, no drift vs the pack)
 *   2. planted drift        → a local edit vs the pack clone FAILS the check
 *                              (the gate must fire, not just pass)
 *   3. deliberate override  → recording the drift in sync-overrides.txt turns
 *                              the failure into a reported override
 *   4. missing configuration→ a nonexistent rules dir fails closed
 *   5. missing --entry      → adopter mode fails closed (never validates the
 *                              pack's own README as the project)
 *   6. pack self-check      → the received pack itself passes (incl. MANIFEST)
 *   7. gate-fires proof     → check-sync --self-test passes 12 planted defects
 *   8. renamed adoption     → a pack file adopted under the project's own name
 *                              (AGENT-SETUP step 6) pairs through sync-map.txt
 *   9. provenance header    → a craft copy stamped with a small HTML-comment
 *                              header ahead of the pack's bytes is tolerated,
 *                              not drift
 *
 * Exits 0 only when every step behaved; prints one PASS line per step and a
 * summary. Pure Node builtins — no install, nothing left behind (the
 * throwaway project is a temp dir, removed on exit).
 *
 * Usage, from the pack root (after receiving or cloning the pack):
 *   node scripts/adoption-test.mjs
 */
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PACK_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CHECK_SYNC = path.join(PACK_ROOT, "scripts", "check-sync.mjs");

/** Run check-sync with args; never throws — returns {code, out}. */
function runCheckSync(args, opts = {}) {
  try {
    const out = execFileSync(process.execPath, [CHECK_SYNC, ...args], {
      encoding: "utf8",
      cwd: opts.cwd ?? PACK_ROOT,
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { code: 0, out };
  } catch (e) {
    return { code: e.status ?? 1, out: `${e.stdout ?? ""}${e.stderr ?? ""}` };
  }
}

const results = [];
/** The line that carries the failure — never a stdout note printed ahead of it. */
function failLine(out) {
  return out.split("\n").find((l) => /FAILED|FAIL:/.test(l)) ?? out.trim().split("\n")[0];
}
function step(name, ok, detail = "") {
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

const tmp = mkdtempSync(path.join(os.tmpdir(), "adoption-test-"));
try {
  // --- throwaway project: the pack's rules and craft, an entry file naming
  // the routing table and every craft doc, exactly as the install steps say
  const projRules = path.join(tmp, "rules");
  const projCraft = path.join(tmp, "craft");
  mkdirSync(projRules);
  mkdirSync(projCraft);
  const craftNames = [];
  for (const f of readdirSync(path.join(PACK_ROOT, "craft"))) {
    if (!f.endsWith(".md")) continue;
    copyFileSync(path.join(PACK_ROOT, "craft", f), path.join(projCraft, f));
    craftNames.push(path.basename(f, ".md"));
  }
  for (const f of readdirSync(path.join(PACK_ROOT, "rules"))) {
    if (!f.endsWith(".mdc")) continue;
    copyFileSync(path.join(PACK_ROOT, "rules", f), path.join(projRules, f));
  }
  const entry = path.join(tmp, "AGENTS.md");
  writeFileSync(
    entry,
    [
      "# Throwaway project entry file",
      "",
      "routing table (task type → craft doc):",
      "",
      ...craftNames.map((n) => `- ${n}`),
      "",
    ].join("\n"),
  );
  const adopterArgs = ["--rules", projRules, "--craft", projCraft, "--entry", entry, "--pack", PACK_ROOT];

  // 1. clean install
  let r = runCheckSync(adopterArgs);
  step(
    "clean install: check-sync adopter mode passes",
    r.code === 0 && /sync check: PASS/.test(r.out),
    r.code === 0 ? "" : failLine(r.out),
  );

  // 2. planted drift — a local edit must FAIL (prove the gate fires)
  const drifted = path.join(projCraft, `${craftNames[0]}.md`);
  writeFileSync(drifted, "locally edited — this content no longer matches the pack\n");
  r = runCheckSync(adopterArgs);
  step(
    "planted drift: a local edit fails the check",
    r.code === 1 && new RegExp(`drift: ${craftNames[0]}\\.md differs`).test(r.out),
    r.code === 1 ? "" : "the planted drift did NOT fail the check",
  );

  // 3. deliberate override — the recorded divergence becomes a note, not a failure
  writeFileSync(path.join(tmp, "sync-overrides.txt"), `${path.basename(drifted)}\n`);
  r = runCheckSync(adopterArgs);
  step(
    "deliberate override: the recorded drift passes as an override",
    r.code === 0 && new RegExp(`deliberate override: ${craftNames[0]}\\.md`).test(r.out),
    r.code === 0 ? "" : failLine(r.out),
  );

  // 4. missing configuration fails closed
  r = runCheckSync(["--rules", path.join(tmp, "no-such-dir"), "--craft", projCraft, "--entry", entry]);
  step(
    "fail-closed: a missing rules directory is a failure, never a silent pass",
    r.code === 1 && /configuration: rules directory/.test(r.out),
  );

  // 5. missing --entry in adopter mode fails closed — without it the check
  //    would read the pack's own README and pass vacuously
  r = runCheckSync(["--rules", projRules, "--craft", projCraft, "--pack", PACK_ROOT]);
  step(
    "missing --entry: adopter mode fails closed instead of validating the pack",
    r.code === 1 && /--entry .* is required with --pack/.test(r.out),
    r.code === 1 ? "" : failLine(r.out),
  );

  // 6. the received pack itself passes (rules ↔ craft ↔ routing + MANIFEST)
  r = runCheckSync([]);
  step(
    "pack self-check: the received pack passes, manifest verified",
    r.code === 0 && /manifest verified/.test(r.out),
    r.code === 0 ? "" : failLine(r.out),
  );

  // 7. the gate-fires proof passes on this machine
  r = runCheckSync(["--self-test"]);
  step(
    "self-test: all 12 planted defects fire on this machine",
    r.code === 0 && /12 planted defects/.test(r.out),
  );

  // 8. renamed adoption — a pack file adopted under the project's own name
  //    (AGENT-SETUP step 6) maps through a sync map and passes clean; the map
  //    is passed via --map at a non-default path, proving the flag is wired
  const packRules = readdirSync(path.join(PACK_ROOT, "rules")).filter((f) => f.endsWith(".mdc"));
  const packRule = packRules[0];
  const renamedLocal = `renamed-${packRule}`;
  copyFileSync(path.join(PACK_ROOT, "rules", packRule), path.join(projRules, renamedLocal));
  rmSync(path.join(projRules, packRule));
  const mapFile = path.join(tmp, "adopter-map.txt");
  writeFileSync(mapFile, `${packRule} -> ${renamedLocal}\n`);
  r = runCheckSync([...adopterArgs, "--map", mapFile]);
  step(
    "renamed adoption: a sync map (via --map) pairs a pack file to the project's own name",
    r.code === 0 && r.out.includes(`sync-map: ${packRule} → ${renamedLocal}`),
    r.code === 0 ? "" : failLine(r.out),
  );

  // 9. provenance header — a craft copy stamped by the adopting project
  //    (one small HTML-comment block ahead of the pack's bytes) is
  //    tolerated, not drift
  const headedBase = `${craftNames[1]}.md`;
  writeFileSync(
    path.join(projCraft, headedBase),
    `<!-- Provenance: adopted from the harness pack. -->\n${readFileSync(path.join(PACK_ROOT, "craft", headedBase), "utf8")}`,
  );
  r = runCheckSync([...adopterArgs, "--map", mapFile]);
  step(
    "provenance header: a stamped craft copy passes, not drift",
    r.code === 0 && r.out.includes(`craft provenance header tolerated: ${headedBase}`),
    r.code === 0 ? "" : failLine(r.out),
  );

  if (!existsSync(path.join(PACK_ROOT, "MANIFEST.json"))) {
    step("manifest present: the pack ships a MANIFEST.json", false, "missing — rebuild the pack");
  }

  const passed = results.filter(Boolean).length;
  if (results.some((ok) => !ok)) {
    console.error(`adoption test: ${passed}/${results.length} steps behaved — see the FAIL lines above`);
    process.exitCode = 1; // never process.exit inside the try — the finally owns the temp dir
  } else {
    console.log(`adoption test: PASS — ${passed}/${results.length} steps behaved (install, drift detection, override, fail-closed, entry required with --pack, pack integrity, gate-fires proof, renamed adoption, provenance header)`);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
