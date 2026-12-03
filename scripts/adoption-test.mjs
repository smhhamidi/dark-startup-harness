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
 *   6. missing --rules/--craft
 *                           → adopter mode fails closed (never compares the
 *                              pack clone against itself)
 *   7. pack self-check      → the received pack itself passes (incl. MANIFEST)
 *   8. gate-fires proof     → check-sync --self-test passes 13 planted defects
 *   9. renamed adoption     → a pack file adopted under the project's own name
 *                              (AGENT-SETUP step 6) pairs through sync-map.txt
 *  10. provenance header    → a craft copy stamped with a small HTML-comment
 *                              header ahead of the pack's bytes is tolerated,
 *                              not drift
 *  11. scrub control         → the scrub gate passes the clean pack when a
 *                              marker list is present
 *  12. scrub plants          → a planted marker FAILS the gate in a text file,
 *                              in a NUL-containing binary, and in a BOM-less
 *                              UTF-16 file — nothing is skipped
 *  13. scrub ignore-list     → a marker in .gitignore FAILS the gate too
 *  14. scrub fail-closed     → no marker list never passes by default
 *  15. retirement self-test  → the retirement check fires on planted logs
 *
 * Exits 0 only when every step behaved; prints one PASS line per step and a
 * summary. Pure Node builtins — no install, nothing left behind (the
 * throwaway project is a temp dir, removed on exit; the scrub plants live
 * inside the pack root for one run each and are removed in the same
 * finally, and a pre-existing marker list or .gitignore is restored
 * byte-for-byte — or removed when it was absent before).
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
const CHECK_SCRUB = path.join(PACK_ROOT, "scripts", "check-scrub.mjs");
const RETIREMENT = path.join(PACK_ROOT, "scripts", "rulebook-retirement.mjs");

/** Run a pack script with args; never throws — returns {code, out}. */
function runScript(script, args, opts = {}) {
  try {
    const out = execFileSync(process.execPath, [script, ...args], {
      encoding: "utf8",
      cwd: opts.cwd ?? PACK_ROOT,
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { code: 0, out };
  } catch (e) {
    return { code: e.status ?? 1, out: `${e.stdout ?? ""}${e.stderr ?? ""}` };
  }
}
const runCheckSync = (args, opts) => runScript(CHECK_SYNC, args, opts);
const runCheckScrub = (args) => runScript(CHECK_SCRUB, args ?? []);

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

  // 6. missing --rules/--craft in adopter mode fails closed too — omitted,
  //    they would default to the clone's own copies and the drift lane would
  //    compare the pack against itself (same class as --entry)
  r = runCheckSync(["--entry", entry, "--pack", PACK_ROOT]);
  step(
    "missing --rules/--craft: adopter mode fails closed instead of comparing the pack to itself",
    r.code === 1 && /--rules .* is required with --pack/.test(r.out) && /--craft .* is required with --pack/.test(r.out),
    r.code === 1 ? "" : failLine(r.out),
  );

  // 7. the received pack itself passes (rules ↔ craft ↔ routing + MANIFEST)
  r = runCheckSync([]);
  step(
    "pack self-check: the received pack passes, manifest verified",
    r.code === 0 && /manifest verified/.test(r.out),
    r.code === 0 ? "" : failLine(r.out),
  );

  // 8. the gate-fires proof passes on this machine
  r = runCheckSync(["--self-test"]);
  step(
    "self-test: all 13 planted defects fire on this machine",
    r.code === 0 && /13 planted defects/.test(r.out),
  );

  // 9. renamed adoption — a pack file adopted under the project's own name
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

  // 10. provenance header — a craft copy stamped by the adopting project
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

  // 11-14. the scrub gate behaves on the receiving side, not only on the
  // publisher's: with a probe marker list it passes the clean pack, fails on
  // a planted marker in a text file / a NUL-containing binary / a BOM-less
  // UTF-16 file / .gitignore, and fails closed with no list at all. Plants
  // sit inside the pack root for one run each (the gate walks only its own
  // root); a publisher's pre-existing marker list and the real .gitignore
  // are held in memory and restored in the finally, byte-for-byte.
  const markersPath = path.join(PACK_ROOT, "scripts", "scrub-markers.txt");
  const probeMarker = `ADOPTION-PROBE-MARKER-${process.pid}`;
  const priorMarkers = existsSync(markersPath) ? readFileSync(markersPath, "utf8") : null;
  const gitignorePath = path.join(PACK_ROOT, ".gitignore");
  const priorGitignore = existsSync(gitignorePath) ? readFileSync(gitignorePath, "utf8") : null;
  const plantText = path.join(PACK_ROOT, "craft", ".adoption-scrub-plant.txt");
  const plantBin = path.join(PACK_ROOT, "craft", ".adoption-scrub-plant.bin");
  const plantU16 = path.join(PACK_ROOT, "craft", ".adoption-scrub-plant.u16");
  try {
    writeFileSync(markersPath, `${priorMarkers ?? ""}${probeMarker}\n`);

    let s = runCheckScrub();
    step(
      "scrub control: the clean pack passes with a marker list present",
      s.code === 0 && /scrub gate: PASS/.test(s.out),
      s.code === 0 ? "" : failLine(s.out),
    );

    writeFileSync(plantText, `prose ${probeMarker} prose\n`);
    writeFileSync(plantBin, Buffer.concat([Buffer.from(`prefix ${probeMarker} `), Buffer.from([0]), Buffer.from("suffix\n")]));
    writeFileSync(plantU16, Buffer.from(`${probeMarker.split("").join("\0")}\0`, "utf8"));
    s = runCheckScrub();
    step(
      "scrub plants: a marker fails the gate in plain text, in a NUL-containing binary, and in BOM-less UTF-16",
      s.code === 1 && s.out.includes(".adoption-scrub-plant.txt") && s.out.includes(".adoption-scrub-plant.bin") && s.out.includes(".adoption-scrub-plant.u16"),
      s.code === 1 ? "" : failLine(s.out),
    );
    rmSync(plantText, { force: true });
    rmSync(plantBin, { force: true });
    rmSync(plantU16, { force: true });

    writeFileSync(gitignorePath, `${priorGitignore ?? ""}${probeMarker}\n`);
    s = runCheckScrub();
    step(
      "scrub ignore-list plant: a marker in .gitignore fails the gate",
      s.code === 1 && /scrub gate FAILED: \.gitignore:/.test(s.out),
      s.code === 1 ? "" : failLine(s.out),
    );
    if (priorGitignore === null) rmSync(gitignorePath, { force: true });
    else writeFileSync(gitignorePath, priorGitignore);

    rmSync(markersPath, { force: true });
    s = runCheckScrub();
    step(
      "scrub fail-closed: with no marker list the gate never passes by default",
      s.code === 1 && /never passes by default/.test(s.out),
      s.code === 1 ? "" : failLine(s.out),
    );
  } finally {
    if (priorGitignore === null) rmSync(gitignorePath, { force: true });
    else writeFileSync(gitignorePath, priorGitignore);
    if (priorMarkers === null) rmSync(markersPath, { force: true });
    else writeFileSync(markersPath, priorMarkers);
    rmSync(plantText, { force: true });
    rmSync(plantBin, { force: true });
    rmSync(plantU16, { force: true });
  }

  // 15. the retirement check fires on planted logs
  r = runScript(RETIREMENT, ["--self-test"]);
  step(
    "retirement self-test: the retirement check fires on planted logs",
    r.code === 0 && /10 planted cases/.test(r.out),
    r.code === 0 ? "" : failLine(r.out),
  );

  const passed = results.filter(Boolean).length;
  if (results.some((ok) => !ok)) {
    console.error(`adoption test: ${passed}/${results.length} steps behaved — see the FAIL lines above`);
    process.exitCode = 1; // never process.exit inside the try — the finally owns the temp dir
  } else {
    console.log(`adoption test: PASS — ${passed}/${results.length} steps behaved (install, drift detection, override, fail-closed, entry required with --pack, rules/craft required with --pack, pack integrity, gate-fires proof, renamed adoption, provenance header, scrub control, scrub plants, scrub ignore-list, scrub fail-closed, retirement self-test)`);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
