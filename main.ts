// Token Radar — the entrypoint (radar-6).
//
// A snapshot goes in, the graded outputs come out. This file reads a
// DefiLlama protocol snapshot, scores it with the model in
// lib/model.ts, and writes what the grader reads:
//
//   board.json    the full ranked board, one row per ranked protocol
//   data.js       the slim rows the dashboard renders (window.RADAR)
//   dossier.json  the submission dossier, built from dashboard/ +
//                 screenshots/ by vendor/makefun-board.ts
//   dashboard/    the dashboard, copied verbatim
//   screenshots/  the dashboard screenshots, copied verbatim
//
// Run it as:
//
//   node main.ts --input <snapshot.json | directory>
//   MAKEFUN_OUTPUT_DIR=out node main.ts --input snapshot.json
//
// Without --input the sealed grader mount is used (/input/snapshot.json);
// the output directory is MAKEFUN_OUTPUT_DIR, defaulting to "out".
// TypeScript runs directly under Node 22+, no build step, no install.
import {
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildBoard,
  buildRadar,
  dataScript,
  parseSnapshot,
} from "./lib/model.ts";
import {
  buildDossier,
  DOSSIER_MAX_BYTES,
  DOSSIER_MAX_IMAGES,
} from "./vendor/makefun-board.ts";

/** The sealed snapshot's mount point, used when --input is not given. */
const SEALED_INPUT = "/input/snapshot.json";
/** Where outputs go when MAKEFUN_OUTPUT_DIR is not set. */
const FALLBACK_OUTPUT_DIR = "out";

// main.ts lives at the repo root, so its own directory is the repo root —
// the directory that holds dashboard/ and screenshots/ for the copies
// below.
const REPO_ROOT = dirname(fileURLToPath(import.meta.url));

/** Print the message and exit nonzero. */
function die(text: string): never {
  console.error(text);
  process.exit(1);
}

/**
 * Pull --input <path> (or --input=<path>) out of argv. The entrypoint
 * takes no other flag: anything else is a usage error.
 */
function inputFromArgv(argv: string[]): string {
  let selected = SEALED_INPUT;
  let i = 0;
  while (i < argv.length) {
    const token = argv[i]!;
    if (token === "--input") {
      const path = argv[i + 1];
      if (path === undefined || path === "") {
        die("token radar: --input needs a path");
      }
      selected = path;
      i += 2;
      continue;
    }
    if (token.startsWith("--input=")) {
      const path = token.slice("--input=".length);
      if (path === "") die("token radar: --input needs a path");
      selected = path;
      i += 1;
      continue;
    }
    die(`token radar: unknown argument ${token}`);
  }
  return selected;
}

/**
 * Turn the --input value into the snapshot file itself. A directory
 * means the snapshot.json inside it. A missing path is the sealed-mount
 * error, not a crash: the grader runs this with the snapshot mounted,
 * and a local run needs --input.
 */
function snapshotFileFor(given: string): string {
  let stat;
  try {
    stat = statSync(given);
  } catch {
    die(
      `token radar: no snapshot at ${given}: pass --input <snapshot.json|directory> or mount the sealed /input`,
    );
  }
  return stat.isDirectory() ? join(given, "snapshot.json") : given;
}

/**
 * Copy one directory's files into another, making the target first, and
 * say how many files were copied. The dashboard and the screenshots are
 * copied verbatim: the grader screenshots exactly what is committed.
 */
function copyFiles(src: string, dest: string): number {
  mkdirSync(dest, { recursive: true });
  const entries = readdirSync(src);
  for (const entry of entries) copyFileSync(join(src, entry), join(dest, entry));
  return entries.length;
}

/** Read the snapshot file's text, or die with the sealed-mount error. */
function readSnapshotText(file: string): string {
  try {
    return readFileSync(file, "utf8");
  } catch {
    die(
      `token radar: no snapshot at ${file}: pass --input <snapshot.json|directory> or mount the sealed /input`,
    );
  }
}

function main(): void {
  const snapPath = snapshotFileFor(inputFromArgv(process.argv.slice(2)));
  const out = process.env.MAKEFUN_OUTPUT_DIR || FALLBACK_OUTPUT_DIR;
  let snap;
  try {
    snap = parseSnapshot(readSnapshotText(snapPath));
  } catch (error) {
    die(`token radar: ${error instanceof Error ? error.message : error}`);
  }

  // The board is the graded artefact: one full row per ranked protocol,
  // in rank order. buildRadar returns that same board plus the slim
  // document the dashboard renders (data.js).
  const rows = buildBoard(snap);
  const doc = buildRadar(snap).radar;

  mkdirSync(out, { recursive: true });

  const boardFile = join(out, "board.json");
  const dataFile = join(out, "data.js");
  const dossierFile = join(out, "dossier.json");
  const dashboardDir = join(out, "dashboard");
  const screenshotsDir = join(out, "screenshots");

  // board.json is plain JSON in the model's own key order (rank, slug,
  // name, ...), one trailing newline — exactly what the grader reads.
  writeFileSync(boardFile, JSON.stringify({ rows }) + "\n");
  writeFileSync(dataFile, dataScript(doc));
  writeFileSync(
    dossierFile,
    buildDossier(REPO_ROOT, {
      text_max_bytes: DOSSIER_MAX_BYTES,
      images_max: DOSSIER_MAX_IMAGES,
    }),
  );

  const dashboardCount = copyFiles(join(REPO_ROOT, "dashboard"), dashboardDir);
  const screenshotCount = copyFiles(
    join(REPO_ROOT, "screenshots"),
    screenshotsDir,
  );

  const early = rows.length - snap.watchlist.length;
  console.log(
    `token radar: ${snap.protocols.length} protocols accounted for — ${rows.length} ranked (${early} early), ${doc.live.length} live, ${doc.excluded.length} not ranked`,
  );
  console.log(
    `token radar: wrote ${boardFile}, ${dataFile}, ${dashboardDir} (${dashboardCount} files), ${screenshotsDir} (${screenshotCount} images) and ${dossierFile}`,
  );
}

main();
