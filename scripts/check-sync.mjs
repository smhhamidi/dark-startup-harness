/**
 * Sync check for the dark-startup-harness pack: rules ↔ craft ↔ routing
 * consistency, plus upstream drift when a pack clone is configured.
 *
 * Internal consistency (always run):
 *   - orphan rule: a rule file whose "Craft:" lines cite no craft doc that exists
 *   - broken citation: a "Craft:" line citing a craft doc that does not
 *     exist — with or without the `.md` suffix (`second-order-thinking`
 *     and `second-order-thinking.md` are the same citation)
 *   - unmapped craft: a craft doc cited by no rule and not named in the entry file
 *   - unresolved dependency: a skill's "Pairs with X" that neither ships in
 *     skills/ nor is listed in PROVENANCE.md's "Referenced, not shipped" table
 *   - routing line: the entry file (and the pack's AGENT-SETUP.md, when present)
 *     must name the routing table the adopting project builds
 *   - dead link: a relative markdown link in the pack's own .md/.mdc files
 *     that resolves to nothing inside the pack — a deliberately absent item
 *     is named in PROVENANCE.md ("Referenced, not shipped"), never linked
 *     (first outside adoption, 2026-11-02: craft linked a source-repo path
 *     that does not exist in the pack)
 *   - manifest: when a MANIFEST.json exists (the packing slip the build writes),
 *     every listed file is present with its recorded sha256 and every tree file
 *     is listed — what shipped is what is on disk, nothing swapped or missing
 *
 * Upstream drift (--pack <path to a pack clone>): every rules/*.mdc and
 * craft/*.md in the clone is compared against the local copies under
 * --rules / --craft, with line endings normalized (\r\n vs \n is not
 * content — a project whose git rewrites the adopted copies to CRLF must
 * not trip drift on every file; first outside adoption, 2026-11-02). A
 * difference or an absent file fails — that is an
 * update arriving, or a local copy drifting. A project that adopted the
 * pack under its own names (AGENT-SETUP step 6) records the pairing in a
 * map file (default sync-map.txt next to the entry file), one line per
 * file: `pack-basename -> local-basename`. A craft copy may carry ONE
 * stamped provenance header: a single HTML comment block of at most 8
 * lines ahead of the pack's bytes, which must survive verbatim as the
 * tail — any other prepended text is drift, not a header. A deliberately diverged, not-adopted, or out-of-scope file
 * (e.g. a project-native rule in a shared directory) is recorded one
 * basename per line in an overrides file (default sync-overrides.txt next
 * to the entry file); listed files are reported as deliberate overrides
 * and never fail. On a run against a git clone the check reports the
 * clone's revision, so the project can record which pack revision its
 * copies were last synced to.
 *
 * The check fails closed: a missing directory or entry file is reported as
 * a failure naming the flag that fixes it, never a silent pass. With
 * --pack, --entry is required for the same reason: without it the routing
 * lanes would read the pack's own README and pass vacuously, and the
 * skills/ and PROVENANCE.md lanes anchor at the pack root, never the
 * caller's cwd (independent review, 2026-12-02). --rules and --craft are
 * required with --pack too: omitted, they would default to the clone's own
 * copies and the drift lane would compare the pack against itself — the
 * same vacuous pass (independent review, 2026-12-03).
 * --self-test plants one defect of every class in a throwaway fixture tree
 * and requires every check to fire — prove the gate fires before trusting
 * it (the same planted-marker pattern as check-scrub.mjs).
 *
 * Usage, from the pack root (checks the pack itself):
 *   node scripts/check-sync.mjs
 * Usage, adopter side (run from the pack clone, checking an installed
 * project; --rules/--craft/--entry are required with --pack — omitted, the
 * drift lane would compare the clone against itself and pass vacuously):
 *   node scripts/check-sync.mjs --rules <project rules dir> \
 *     --craft <project craft dir> --entry <project entry file> \
 *     [--pack <this clone>] [--overrides <file>]
 * Prove the gate fires:
 *   node scripts/check-sync.mjs --self-test
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");

function parseArgs(argv) {
  const opt = { selfTest: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--self-test") opt.selfTest = true;
    else if (a === "--help" || a === "-h") opt.help = true;
    else if (a === "--rules") opt.rules = argv[++i];
    else if (a === "--craft") opt.craft = argv[++i];
    else if (a === "--entry") opt.entry = argv[++i];
    else if (a === "--pack") opt.pack = argv[++i];
    else if (a === "--manifest") opt.manifest = argv[++i];
    else if (a === "--overrides") opt.overrides = argv[++i];
    else if (a === "--map") opt.map = argv[++i];
    else {
      console.error(`sync check FAILED: unknown argument "${a}" (try --help)`);
      process.exit(1);
    }
  }
  return opt;
}

function walkDir(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (name === ".git" || name === "node_modules") continue;
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walkDir(p));
    else out.push(p);
  }
  return out;
}

function listFiles(dir, exts) {
  if (!existsSync(dir)) return null;
  try {
    if (!statSync(dir).isDirectory()) return null;
  } catch {
    return null;
  }
  // recursive: skills live as skills/<name>/SKILL.md, and a non-recursive
  // scan silently skips them — a false pass on the dependency check
  return walkDir(dir)
    .filter((f) => exts.some((e) => path.basename(f).toLowerCase().endsWith(e)))
    .sort();
}

// Names cited on "Craft:" lines — backticked tokens, `.md` stripped.
// Lowercase-kebab only: camelCase tokens sharing the line (`assertModelWeight`
// after a "Gate:" mention) are gate ids, never craft citations; the pack's
// craft doc names are all lowercase kebab.
function ruleCitations(text) {
  const names = new Set();
  for (const line of text.split(/\r?\n/)) {
    if (!/craft\s*:/i.test(line)) continue;
    for (const m of line.matchAll(/`([^`]+)`/g)) {
      const n = m[1].replace(/\.md$/i, "");
      if (/^[a-z0-9][a-z0-9-]*$/.test(n)) names.add(n.toLowerCase());
    }
  }
  return [...names];
}

function sha256(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

function loadOverrides(file) {
  const set = new Set();
  if (file && existsSync(file)) {
    for (const l of readFileSync(file, "utf8").split(/\r?\n/)) {
      const t = l.trim();
      if (t && !t.startsWith("#")) set.add(path.basename(t));
    }
  }
  return set;
}

// Pack basename -> local basename (or relative path) for files adopted
// under the project's own names; lines look like `pack-file.mdc -> local.mdc`.
function loadMap(file) {
  const map = new Map();
  const bad = [];
  if (file && existsSync(file)) {
    for (const l of readFileSync(file, "utf8").split(/\r?\n/)) {
      const t = l.trim();
      if (!t || t.startsWith("#")) continue;
      const m = t.match(/^(\S+)\s*->\s*(\S+)$/);
      if (!m) {
        bad.push(t);
        continue;
      }
      map.set(m[1], m[2]);
    }
  }
  return { map, bad };
}

function runChecks(cfg) {
  const problems = [];
  const notes = [];
  const overrides = loadOverrides(
    cfg.overrides ??
      (cfg.entry ? path.join(path.dirname(path.resolve(cfg.entry)), "sync-overrides.txt") : null),
  );
  const { map: syncMap, bad: badMapLines } = loadMap(
    cfg.map ??
      (cfg.entry ? path.join(path.dirname(path.resolve(cfg.entry)), "sync-map.txt") : null),
  );
  for (const line of badMapLines) {
    problems.push(
      `sync-map: "${line}" does not pair "pack-file -> local-file" — fix the line so the mapping loads`,
    );
  }

  // --- rules ↔ craft ---
  // With --pack, --rules and --craft are required for the same reason
  // --entry is: omitted, they would default to the clone's own copies and
  // the drift lane below would compare the pack against itself — a vacuous
  // pass (independent review, 2026-12-03). Without --pack the defaults stay
  // (run from the project or pack root).
  const rulesDir = cfg.rules ?? (cfg.pack ? null : path.resolve("rules"));
  const craftDir = cfg.craft ?? (cfg.pack ? null : path.resolve("craft"));
  const ruleFiles = rulesDir ? listFiles(rulesDir, [".mdc", ".md"]) : null;
  const craftFiles = craftDir ? listFiles(craftDir, [".md"]) : null;
  if (!rulesDir) {
    problems.push(
      "configuration: --rules <project rules dir> is required with --pack — without it the drift lane compares the pack clone against itself and passes vacuously",
    );
  } else if (!ruleFiles) {
    problems.push(`configuration: rules directory "${rulesDir}" not found — pass --rules <dir>`);
  }
  if (!craftDir) {
    problems.push(
      "configuration: --craft <project craft dir> is required with --pack — without it the drift lane compares the pack clone against itself and passes vacuously",
    );
  } else if (!craftFiles) {
    problems.push(`configuration: craft directory "${craftDir}" not found — pass --craft <dir>`);
  }
  const craftNames = new Set((craftFiles ?? []).map((f) => path.basename(f, path.extname(f))));
  const cited = new Set();
  // When the craft dir is missing the configuration problem above already
  // names the fix — running the citation lanes against an empty craft set
  // would bury that one cause line under derivative orphan/broken-citation
  // noise (ship-review note, 2026-12-03).
  if (craftFiles) {
    for (const rf of ruleFiles ?? []) {
      if (overrides.has(path.basename(rf))) continue;
      const text = readFileSync(rf, "utf8");
      const cites = ruleCitations(text);
      const resolved = cites.filter((n) => craftNames.has(n));
      for (const n of cites) cited.add(n);
      if (resolved.length === 0) {
        problems.push(
          `orphan rule: ${rf} cites no craft doc that exists (found: ${cites.length ? cites.join(", ") : "none on Craft lines"})`,
        );
      }
      for (const n of cites) {
        if (!craftNames.has(n)) {
          problems.push(`broken citation: ${rf} names "${n}" on a Craft line but no such craft doc exists`);
        }
      }
    }
  }

  // --- entry file (required with --pack: the default would be the pack's
  // own README and the lanes below would validate the pack, not the
  // project — a vacuous pass; independent review, 2026-12-02) ---
  const entryPath = cfg.entry ?? (cfg.pack ? null : path.resolve("README.md"));
  const entryText =
    entryPath && existsSync(entryPath) ? readFileSync(entryPath, "utf8").toLowerCase() : null;
  if (cfg.pack && !cfg.entry) {
    problems.push(
      "configuration: --entry <project entry file> is required with --pack — without it the check reads the pack's own README and passes vacuously",
    );
  } else if (!entryText) {
    problems.push(`configuration: entry file "${entryPath}" not found — pass --entry <file>`);
  }

  // --- unmapped craft ---
  for (const cf of craftFiles ?? []) {
    if (!entryText) break; // the configuration problem above already names the fix
    if (!ruleFiles) break; // same — a missing rules dir makes every doc look unmapped
    const base = path.basename(cf);
    if (overrides.has(base)) continue;
    const name = path.basename(cf, path.extname(cf));
    if (!cited.has(name) && !entryText.includes(name)) {
      problems.push(`unmapped craft: ${cf} is cited by no rule and not named in the entry file — map it or drop it`);
    }
  }

  // --- routing line ---
  if (entryText && !entryText.includes("routing table")) {
    problems.push(
      `routing line: ${entryPath} never mentions a "routing table" — the adopting project needs one (task type → craft doc)`,
    );
  }
  const setupPath = path.join(ROOT, "AGENT-SETUP.md");
  if (existsSync(setupPath) && !readFileSync(setupPath, "utf8").toLowerCase().includes("routing table")) {
    problems.push("routing line: AGENT-SETUP.md never mentions a routing table");
  }

  // --- skill dependencies (pack layout: skills/ + PROVENANCE.md resolvable) ---
  if (cfg.skills && existsSync(cfg.skills)) {
    const provText =
      cfg.provenance && existsSync(cfg.provenance)
        ? readFileSync(cfg.provenance, "utf8").toLowerCase()
        : null;
    if (!provText) {
      notes.push("dependency check: no PROVENANCE.md found — every 'Pairs with' dependency must ship in skills/");
    }
    for (const sf of listFiles(cfg.skills, ["skill.md"]) ?? []) {
      if (overrides.has(path.basename(path.dirname(sf)))) continue;
      const text = readFileSync(sf, "utf8");
      for (const m of text.matchAll(/pairs with\s+`?([a-z0-9][a-z0-9-]*)`?/gi)) {
        const dep = m[1].toLowerCase();
        if (existsSync(path.join(cfg.skills, dep))) continue; // bundled
        if (provText?.includes(dep)) continue; // declared not-shipped
        problems.push(
          `unresolved dependency: ${sf} says "Pairs with ${dep}" but it neither ships in skills/ nor is listed in PROVENANCE.md`,
        );
      }
    }
  } else {
    notes.push("dependency check skipped: no skills/ directory here");
  }

  // --- upstream drift ---
  if (cfg.pack) {
    const lanes = [
      [path.join(cfg.pack, "rules"), rulesDir, "rules"],
      [path.join(cfg.pack, "craft"), craftDir, "craft"],
    ];
    const seenPackBases = new Set();
    for (const [packDir, localDir, lane] of lanes) {
      if (!localDir) continue; // the configuration problem above already names the fix
      const files = listFiles(packDir, [".mdc", ".md"]);
      if (!files) {
        notes.push(`drift check: ${packDir} not found — nothing to compare`);
        continue;
      }
      for (const f of files) {
        const base = path.basename(f);
        seenPackBases.add(base);
        if (overrides.has(base)) {
          notes.push(`deliberate override: ${base}`);
          continue;
        }
        const rel = syncMap.get(base) ?? base;
        const shown = rel === base ? base : `${base} → ${rel}`;
        if (rel !== base) notes.push(`sync-map: ${base} → ${rel}`);
        const local = path.join(localDir, rel);
        if (!existsSync(local)) {
          problems.push(
            `drift: ${base} exists in the pack clone but not as ${rel} under ${localDir} — adopt it, or record its local name in sync-map.txt, or record the deliberate non-adoption in the overrides file`,
          );
          continue;
        }
        // Line endings are not content: compare with \r\n normalized away
        // (a Windows project whose git rewrote the adopted copies to CRLF
        // tripped drift on every file — noise that buries a real update).
        // The pack clone itself stays byte-exact: its .gitattributes
        // (eol=lf) and the manifest lane below still fingerprint exact bytes.
        const eol = (s) => s.replace(/\r\n/g, "\n");
        let same = eol(readFileSync(f, "utf8")) === eol(readFileSync(local, "utf8"));
        if (!same && lane === "craft") {
          // ONE stamped provenance header is an adoption mark, not drift: a
          // single HTML comment block of at most 8 lines, after which the
          // pack's bytes must survive verbatim. Anything else prepended is
          // drift (an unbounded "header" let a 40-line project override
          // pass as tolerated — independent review, 2026-12-02).
          const localText = eol(readFileSync(local, "utf8"));
          const header = localText.match(/^<!--[\s\S]*?-->\n/);
          same =
            !!header &&
            (header[0].match(/\n/g) ?? []).length <= 8 &&
            localText.slice(header[0].length) === eol(readFileSync(f, "utf8"));
          if (same) notes.push(`craft provenance header tolerated: ${base}`);
        }
        if (!same) {
          problems.push(
            `drift: ${shown} differs from the pack clone — an update arrived (or the local copy was edited); adopt what changed or record the divergence in the overrides file`,
          );
        }
      }
    }
    for (const base of syncMap.keys()) {
      if (!seenPackBases.has(base)) {
        notes.push(
          `sync-map: ${base} has no file in the pack clone — a stale mapping from an older pack revision?`,
        );
      }
    }
    try {
      const rev = execFileSync("git", ["-C", cfg.pack, "rev-parse", "--short", "HEAD"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
      notes.push(
        `pack revision ${rev} — record it wherever the project notes its synced pack revision`,
      );
    } catch {
      // not a git clone (a zip, say) — the revision note is best-effort
    }
  }

  // --- manifest (pack integrity: the tree matches what was packed) ---
  const manifestPath = cfg.manifest
    ? path.resolve(cfg.manifest)
    : path.join(cfg.pack ?? ROOT, "MANIFEST.json");
  let manifestVerified = false;
  if (existsSync(manifestPath)) {
    let manifest;
    let parsed = false;
    try {
      manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
      parsed = true;
    } catch {
      problems.push("manifest: MANIFEST.json is not valid JSON");
    }
    // A valid-JSON non-object (`null`, `false`, …) must fail loudly, not skip
    // the lane with a quiet pass (review note 2, 2026-10-29)
    if (parsed && (manifest === null || typeof manifest !== "object" || Array.isArray(manifest))) {
      problems.push('manifest: MANIFEST.json is not a manifest object (expected {"pack":…, "files":{…}})');
    } else if (parsed && (typeof manifest.files !== "object" || manifest.files === null || Array.isArray(manifest.files))) {
      problems.push('manifest: MANIFEST.json has no "files" map');
    } else if (parsed) {
      const rootDir = path.dirname(manifestPath);
      const listed = new Set(Object.keys(manifest.files));
      for (const [rel, hash] of Object.entries(manifest.files)) {
        const p = path.join(rootDir, ...rel.split("/"));
        if (!existsSync(p)) {
          problems.push(`manifest: ${rel} is listed but missing from the tree — the pack is incomplete`);
          continue;
        }
        if (statSync(p).isDirectory()) {
          problems.push(`manifest: ${rel} is a directory, not a file`);
          continue;
        }
        if (typeof hash !== "string" || sha256(p) !== hash) {
          problems.push(`manifest: ${rel} does not match its recorded fingerprint — the file changed after packing`);
        }
      }
      // The packing slip must cover the whole box: scrub-markers.txt is a
      // build-time transient (written then deleted) and MANIFEST.json never
      // lists itself; everything else on disk must appear on the slip.
      for (const f of walkDir(rootDir)) {
        const rel = path.relative(rootDir, f).split(path.sep).join("/");
        if (rel === "MANIFEST.json" || rel === "scripts/scrub-markers.txt") continue;
        if (!listed.has(rel)) {
          problems.push(`manifest: ${rel} is in the tree but not listed — rebuild the pack or add it`);
        }
      }
      manifestVerified = true;
    }
  } else {
    notes.push("manifest check skipped: no MANIFEST.json here (an older pack, or a source checkout)");
  }
  // --- dead relative links (a shipped doc pointing at nothing) ---
  // Every relative markdown link in the pack's own .md/.mdc files must
  // resolve inside the pack. In-pack layout links (README → PROVENANCE.md,
  // a skill's references) pass; a link to the source repo's tree does not —
  // name the absence in PROVENANCE.md instead of linking it. Links inside
  // code (fenced blocks, inline backticks) are examples, not links — the
  // persian-writing skill documents `[link](url)` as markdown syntax, and
  // backtick citations of the source deployment's code paths are
  // reference-only by PROVENANCE's live-surface rule, so neither is in
  // this lane's scope. Known edges, accepted: a fence longer than three
  // backticks would strip short (none exist in the pack); a titled link
  // (](path "title")) is not matched; a missing image reports as a dead
  // link — mislabeled, but a missing image is still worth surfacing.
  const linkRoot = cfg.pack ?? ROOT;
  for (const f of walkDir(linkRoot).filter((p) => /\.(md|mdc)$/i.test(p))) {
    const rel = path.relative(linkRoot, f);
    const prose = readFileSync(f, "utf8")
      .replace(/```[\s\S]*?```/g, "")
      .replace(/`[^`\n]*`/g, "");
    for (const m of prose.matchAll(/\]\(\s*([^)\s]+)\s*\)/g)) {
      const raw = m[1];
      if (/^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith("#") || raw.startsWith("/")) continue; // external URL, anchor, absolute — not pack layout
      const target = raw.split("#")[0];
      if (!target) continue; // pure anchor
      if (!existsSync(path.resolve(path.dirname(f), target))) {
        problems.push(
          `dead link: ${rel} links "${raw}" which is not in the pack — fix the source, or name the absence in PROVENANCE.md ("Referenced, not shipped") instead of linking it`,
        );
      }
    }
  }

  return { problems, notes, manifestVerified };
}

function selfTest() {
  const tmp = path.join(os.tmpdir(), `check-sync-selftest-${process.pid}-${Date.now()}`);
  const mk = (p) => mkdirSync(path.join(tmp, p), { recursive: true });
  mk("rules");
  mk("craft");
  mk(path.join("skills", "dummy"));
  mk(path.join("packclone", "rules"));
  mk(path.join("packclone", "craft"));
  const w = (p, s) => writeFileSync(path.join(tmp, p), s);
  w(path.join("rules", "good.mdc"), "# good rule\n\nBody.\n\nCraft: `good-craft.md`\n");
  w(path.join("rules", "orphan.mdc"), "# orphan rule\n\nBody with no craft citation at all.\n");
  w(
    path.join("rules", "broken.mdc"),
    "# broken citation\n\nCraft: `plain-craft.md`, `missing-craft.md`, `missing-other`\n",
  );
  // renamed adoption: the pack's renamed-pack.mdc lives here as local-name.mdc
  // (paired in sync-map.txt) and its content has drifted — the map lane must
  // fire under the pairing, and the good-craft craft copy carries a provenance
  // header ahead of the pack's bytes, which must be tolerated, not drift
  w(
    path.join("rules", "local-name.mdc"),
    "# local rule — drifted\n\nCraft: `good-craft.md`\n",
  );
  w(path.join("craft", "good-craft.md"), "<!-- Provenance: adopted from the pack. -->\n# good craft\n\nSee [the guide](no-such-guide.md). Code example: `[link](url)`.\n\n```\n[fenced](also-missing.md)\n```\n");
  // an oversized prepended "header" is drift, never a provenance stamp
  w(
    path.join("craft", "plain-craft.md"),
    "PROJECT OVERRIDE — supersedes everything below.\n".repeat(12) + "# plain craft\n",
  );
  w(path.join("packclone", "craft", "plain-craft.md"), "# plain craft\n");
  w(path.join("craft", "unmapped-craft.md"), "# unmapped craft\n");
  w(
    path.join("skills", "dummy", "SKILL.md"),
    "---\nname: dummy\ndescription: Pairs with `ghost-skill` before deciding.\n---\n\nBody.\n",
  );
  w(path.join("packclone", "rules", "good.mdc"), "# good rule — drifted\n\nCraft: `good-craft.md`\n");
  w(
    path.join("packclone", "rules", "renamed-pack.mdc"),
    "# renamed rule\n\nBody.\n\nCraft: `good-craft.md`\n",
  );
  // line-ending tolerance: identical content rewritten with CRLF must NOT
  // fire drift — a Windows project whose git rewrites the adopted copies
  // (first outside adoption, 2026-11-02). It must also raise no other
  // problem: the noise check below fails on anything unexpected.
  w(
    path.join("packclone", "rules", "crlf-same.mdc"),
    "# crlf rule\n\nBody.\n\nCraft: `good-craft.md`\n",
  );
  w(
    path.join("rules", "crlf-same.mdc"),
    "# crlf rule\r\n\r\nBody.\r\n\r\nCraft: `good-craft.md`\r\n",
  );
  // the dead-link fixture: both craft copies carry a link to a file
  // that is in neither tree — the lane must fire. The same file also
  // plants a backticked code example and a fenced block whose link
  // targets nothing: both must stay silent (code is example, not link),
  // and the noise check below fails the self-test if either fires.
  w(path.join("packclone", "craft", "good-craft.md"), "# good craft\n\nSee [the guide](no-such-guide.md). Code example: `[link](url)`.\n\n```\n[fenced](also-missing.md)\n```\n");
  // manifest fixture: the craft entry carries its true hash, the rule entry a
  // wrong one — the fingerprint mismatch must fire and nothing else may
  const goodCraftHash = sha256(path.join(tmp, "packclone", "craft", "good-craft.md"));
  const plainCraftHash = sha256(path.join(tmp, "packclone", "craft", "plain-craft.md"));
  const renamedHash = sha256(path.join(tmp, "packclone", "rules", "renamed-pack.mdc"));
  const crlfHash = sha256(path.join(tmp, "packclone", "rules", "crlf-same.mdc"));
  w(
    path.join("packclone", "MANIFEST.json"),
    `${JSON.stringify(
      {
        pack: "selftest",
        counts: { rules: 1, craft: 1, skillFiles: 0 },
        files: {
          "rules/good.mdc": "0".repeat(64),
          "rules/renamed-pack.mdc": renamedHash,
          "rules/crlf-same.mdc": crlfHash,
          "craft/good-craft.md": goodCraftHash,
          "craft/plain-craft.md": plainCraftHash,
        },
      },
      null,
      2,
    )}\n`,
  );
  w("entry.md", "# entry file missing its task-type map\n");
  w("sync-map.txt", "renamed-pack.mdc -> local-name.mdc\n");
  const { problems } = runChecks({
    rules: path.join(tmp, "rules"),
    craft: path.join(tmp, "craft"),
    entry: path.join(tmp, "entry.md"),
    skills: path.join(tmp, "skills"),
    provenance: null,
    pack: path.join(tmp, "packclone"),
  });
  const expected = [
    ["orphan rule", /orphan rule: .*orphan\.mdc/],
    ["broken citation", /broken citation: .*broken\.mdc names "missing-craft"/],
    ["extensionless citation", /broken citation: .*broken\.mdc names "missing-other"/],
    ["unmapped craft", /unmapped craft: .*unmapped-craft\.md/],
    ["unresolved dependency", /unresolved dependency: .*ghost-skill/],
    ["routing line", /routing line: .*entry\.md/],
    ["drift", /drift: good\.mdc differs/],
    ["sync-map drift", /drift: renamed-pack\.mdc → local-name\.mdc differs/],
    ["manifest fingerprint", /manifest: rules\/good\.mdc does not match its recorded fingerprint/],
    ["dead link", /dead link: craft\/good-craft\.md links "no-such-guide\.md"/],
    ["oversized header is drift", /drift: plain-craft\.md differs/],
  ];
  // a missing --entry in adopter mode must fail closed — never validate the
  // pack's own README as if it were the project's entry file
  const { problems: noEntryProblems } = runChecks({
    rules: path.join(tmp, "rules"),
    craft: path.join(tmp, "craft"),
    entry: null,
    skills: path.join(tmp, "skills"),
    provenance: null,
    pack: path.join(tmp, "packclone"),
  });
  const entryGuardFired = noEntryProblems.some((p) => /--entry .* is required with --pack/.test(p));
  // a missing --rules/--craft in adopter mode must fail closed too —
  // omitted, the drift lane would compare the pack clone against itself
  const { problems: noDirsProblems } = runChecks({
    rules: null,
    craft: null,
    entry: path.join(tmp, "entry.md"),
    skills: path.join(tmp, "skills"),
    provenance: null,
    pack: path.join(tmp, "packclone"),
  });
  const dirsGuardFired =
    noDirsProblems.some((p) => /--rules .* is required with --pack/.test(p)) &&
    noDirsProblems.some((p) => /--craft .* is required with --pack/.test(p)) &&
    !noDirsProblems.some((p) => /orphan rule|broken citation/.test(p)); // the guard lines name the cause; derivative citation noise would bury them (ship-review note, 2026-12-03)
  const missed = expected.filter(([, re]) => !problems.some((p) => re.test(p)));
  const noise = problems.filter((p) => !expected.some(([, re]) => re.test(p)));
  rmSync(tmp, { recursive: true, force: true });
  if (missed.length || noise.length || !entryGuardFired || !dirsGuardFired) {
    console.error("sync check self-test FAILED: the planted defects did not fire exactly as expected");
    for (const [name] of missed) console.error(`  did NOT fire: ${name}`);
    for (const p of noise) console.error(`  unexpected extra problem: ${p}`);
    if (!entryGuardFired) console.error("  did NOT fire: missing --entry in adopter mode fails closed");
    if (!dirsGuardFired) console.error("  did NOT fire: missing --rules/--craft in adopter mode fails closed");
    process.exit(1);
  }
  console.log(
    "sync check self-test: PASS — all 13 planted defects fired (orphan rule, broken citation and its extensionless form, unmapped craft, unresolved dependency, routing line, drift, sync-map drift, manifest fingerprint, dead link, an oversized prose header counted as drift, and missing --entry / --rules / --craft in adopter mode failing closed); a CRLF-rewritten identical copy passes as same, not drift, and a small HTML-comment provenance header is tolerated",
  );
}

const opt = parseArgs(process.argv.slice(2));
if (opt.help) {
  console.log(
    [
      "Usage:",
      "  node scripts/check-sync.mjs                                   # pack self-check",
      "  node scripts/check-sync.mjs --rules <dir> --craft <dir> --entry <file> \\",
      "       --pack <clone> [--overrides <file>] [--map <file>]   # adopter check",
      "       (--rules/--craft/--entry are required with --pack — omitted, the drift",
      "        lane would compare the clone against itself and pass vacuously)",
      "  node scripts/check-sync.mjs --self-test                        # prove the gate fires",
      "Checks: orphan rule, broken citation, unmapped craft, unresolved skill",
      "dependency, routing line, dead relative link; clone drift when --pack is given (renamed",
      "adoptions pair through sync-map.txt, craft provenance headers are",
      "tolerated, the clone's revision is reported); and the packing manifest",
      "(MANIFEST.json) when one exists. Fails closed — missing configuration",
      "is a failure, never a silent pass.",
    ].join("\n"),
  );
  process.exit(0);
}
if (opt.selfTest) {
  selfTest();
  process.exit(0);
}
const packRoot = opt.pack ? path.resolve(opt.pack) : null;
const { problems, notes, manifestVerified } = runChecks({
  rules: opt.rules ? path.resolve(opt.rules) : null,
  craft: opt.craft ? path.resolve(opt.craft) : null,
  entry: opt.entry ? path.resolve(opt.entry) : null,
  // the skills and PROVENANCE lanes inspect the pack, so anchor them at the
  // pack root — resolving them from the caller's cwd silently checked (or
  // skipped) whatever happened to be there
  skills: path.resolve(packRoot ?? ".", "skills"),
  provenance: path.resolve(packRoot ?? ".", "PROVENANCE.md"),
  pack: packRoot,
  manifest: opt.manifest ?? null,
  overrides: opt.overrides ? path.resolve(opt.overrides) : null,
  map: opt.map ? path.resolve(opt.map) : null,
});
for (const n of notes) console.log(`note: ${n}`);
if (problems.length) {
  for (const p of problems) console.error(`sync check FAILED: ${p}`);
  console.error(`sync check: ${problems.length} problem(s) — see above`);
  process.exit(1);
}
console.log(
  "sync check: PASS — rules ↔ craft ↔ routing consistent" +
    (opt.pack ? ", no drift versus the pack clone" : "") +
    (manifestVerified ? ", manifest verified" : ""),
);
