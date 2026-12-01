// Token Radar — the entrypoint (radar-6).
//
// One snapshot in, the graded outputs out. This file takes a DefiLlama
// protocol snapshot, hands it to the model in lib/model.ts, and writes
// what the grader reads:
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
function die(message: string): never {
  console.error(message);
  process.exit(1);
}

/**
 * Pull --input <path> (or --input=<path>) out of argv. The entrypoint
 * takes no other flag: anything else is a usage error.
 */
function inputFromArgv(argv: string[]): string {
  let chosen = SEALED_INPUT;
  let index = 0;
  while (index < argv.length) {
    const arg = argv[index]!;
    if (arg === "--input") {
      const value = argv[index + 1];
      if (value === undefined || value === "") {
        die("token radar: --input needs a path");
      }
      chosen = value;
      index += 2;
      continue;
    }
    if (arg.startsWith("--input=")) {
      const value = arg.slice("--input=".length);
      if (value === "") die("token radar: --input needs a path");
      chosen = value;
      index += 1;
      continue;
    }
    die(`token radar: unknown argument ${arg}`);
  }
  return chosen;
}

/**
 * Turn the --input value into the snapshot file itself. A directory
 * means the snapshot.json inside it. A missing path is the sealed-mount
 * error, not a crash: the grader runs this with the snapshot mounted,
 * and a local run needs --input.
 */
function snapshotFileFor(input: string): string {
  let info;
  try {
    info = statSync(input);
  } catch {
    die(
      `token radar: no snapshot at ${input}: pass --input <snapshot.json|directory> or mount the sealed /input`,
    );
  }
  return info.isDirectory() ? join(input, "snapshot.json") : input;
}

/**
 * Copy one directory's files into another, making the target first, and
 * say how many files were copied. The dashboard and the screenshots are
 * copied verbatim: the grader screenshots exactly what is committed.
 */
function copyFiles(from: string, to: string): number {
  mkdirSync(to, { recursive: true });
  const names = readdirSync(from);
  for (const name of names) copyFileSync(join(from, name), join(to, name));
  return names.length;
}

/** Read the snapshot file's text, or die with the sealed-mount error. */
function readSnapshotText(path: string): string {
  try {
    return readFileSync(path, "utf8");
  } catch {
    die(
      `token radar: no snapshot at ${path}: pass --input <snapshot.json|directory> or mount the sealed /input`,
    );
  }
}

function main(): void {
  const snapshotPath = snapshotFileFor(inputFromArgv(process.argv.slice(2)));
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || FALLBACK_OUTPUT_DIR;
  let snapshot;
  try {
    snapshot = parseSnapshot(readSnapshotText(snapshotPath));
  } catch (error) {
    die(`token radar: ${error instanceof Error ? error.message : error}`);
  }

  // The board is the graded artefact: one full row per ranked protocol,
  // in rank order. buildRadar returns that same board plus the slim
  // document the dashboard renders (data.js).
  const board = buildBoard(snapshot);
  const radar = buildRadar(snapshot).radar;

  mkdirSync(outDir, { recursive: true });

  const boardPath = join(outDir, "board.json");
  const dataPath = join(outDir, "data.js");
  const dossierPath = join(outDir, "dossier.json");
  const dashboardOut = join(outDir, "dashboard");
  const screenshotsOut = join(outDir, "screenshots");

  // board.json is plain JSON in the model's own key order (rank, slug,
  // name, ...), one trailing newline — exactly what the grader reads.
  writeFileSync(boardPath, JSON.stringify({ rows: board }) + "\n");
  writeFileSync(dataPath, dataScript(radar));
  writeFileSync(
    dossierPath,
    buildDossier(REPO_ROOT, {
      text_max_bytes: DOSSIER_MAX_BYTES,
      images_max: DOSSIER_MAX_IMAGES,
    }),
  );

  const dashboardCount = copyFiles(join(REPO_ROOT, "dashboard"), dashboardOut);
  const screenshotCount = copyFiles(
    join(REPO_ROOT, "screenshots"),
    screenshotsOut,
  );

  const early = board.length - snapshot.watchlist.length;
  console.log(
    `token radar: ${snapshot.protocols.length} protocols accounted for — ${board.length} ranked (${early} early), ${radar.live.length} live, ${radar.excluded.length} not ranked`,
  );
  console.log(
    `token radar: wrote ${boardPath}, ${dataPath}, ${dashboardOut} (${dashboardCount} files), ${screenshotsOut} (${screenshotCount} images) and ${dossierPath}`,
  );
}

main();
