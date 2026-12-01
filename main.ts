// Token Radar — entrypoint.
//
// Reads a DefiLlama protocol snapshot, scores every pre-token protocol by
// the implied value its launch would carry, and writes the graded outputs:
// board.json (the full ranked board), data.js (the slim rows the dashboard
// renders), dossier.json (the submission dossier), plus verbatim copies of
// the dashboard and its screenshots.
//
// Usage:
//   node main.ts --input <snapshot.json | directory>
//   MAKEFUN_OUTPUT_DIR=out node main.ts --input snapshot.json
//
// With no --input the sealed grader mount is used: /input/snapshot.json.
// The output directory comes from MAKEFUN_OUTPUT_DIR (default "out").
//
// The scoring model lives in lib/model.ts; the dossier builder and the
// canonical JSON writer live in vendor/makefun-board.ts. This file only
// wires them together: parse the snapshot, score it, write the outputs,
// and report what was written.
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

const DEFAULT_INPUT = "/input/snapshot.json";
const DEFAULT_OUTPUT_DIR = "out";

// This file lives at the repo root, so its own directory is the repo root:
// it holds dashboard/ and screenshots/, which are copied verbatim into
// the output directory.
const REPO_DIR = dirname(fileURLToPath(import.meta.url));

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

// Read --input <path> (or --input=<path>) out of argv. Anything else is
// a usage error: the entrypoint takes no other flags.
function parseInputFlag(argv: string[]): string {
  let input = DEFAULT_INPUT;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--input") {
      const value = argv[i + 1];
      if (!value) fail("token radar: --input needs a path");
      input = value;
      i += 1;
    } else if (arg.startsWith("--input=")) {
      input = arg.slice("--input=".length);
      if (!input) fail("token radar: --input needs a path");
    } else {
      fail(`token radar: unknown argument ${arg}`);
    }
  }
  return input;
}

// --input takes a snapshot file or a directory that holds snapshot.json.
// Anything missing is the sealed-mount error, not a crash: the grader
// runs this with the snapshot mounted, and a local run needs --input.
function resolveSnapshotPath(input: string): string {
  let stat;
  try {
    stat = statSync(input);
  } catch {
    fail(
      `token radar: no snapshot at ${input}: pass --input <snapshot.json|directory> or mount the sealed /input`,
    );
  }
  if (stat.isDirectory()) return join(input, "snapshot.json");
  return input;
}

// Copy every file in one directory into another and return how many
// were copied. The dashboard and the screenshots are copied verbatim:
// the grader screenshots exactly what is committed here.
function copyDirectory(from: string, to: string): number {
  mkdirSync(to, { recursive: true });
  const files = readdirSync(from);
  for (const file of files) {
    copyFileSync(join(from, file), join(to, file));
  }
  return files.length;
}

function main(): void {
  const input = parseInputFlag(process.argv.slice(2));
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || DEFAULT_OUTPUT_DIR;
  const snapshotPath = resolveSnapshotPath(input);

  let text: string;
  try {
    text = readFileSync(snapshotPath, "utf8");
  } catch {
    fail(
      `token radar: no snapshot at ${snapshotPath}: pass --input <snapshot.json|directory> or mount the sealed /input`,
    );
  }

  let parsed;
  try {
    parsed = parseSnapshot(text);
  } catch (error) {
    fail(`token radar: ${error instanceof Error ? error.message : error}`);
  }

  // The board is the graded artefact: one full row per ranked protocol,
  // in rank order. buildRadar returns the same board plus the slim
  // document the dashboard renders (data.js).
  const board = buildBoard(parsed);
  const radar = buildRadar(parsed).radar;

  mkdirSync(outDir, { recursive: true });

  const boardPath = join(outDir, "board.json");
  const dataPath = join(outDir, "data.js");
  const dossierPath = join(outDir, "dossier.json");
  const dashboardDir = join(outDir, "dashboard");
  const screenshotsDir = join(outDir, "screenshots");

  // board.json is plain JSON in the model's own key order (rank, slug,
  // name, ...), one trailing newline — exactly what the grader reads.
  writeFileSync(boardPath, JSON.stringify({ rows: board }) + "\n");
  writeFileSync(dataPath, dataScript(radar));
  writeFileSync(
    dossierPath,
    buildDossier(REPO_DIR, {
      text_max_bytes: DOSSIER_MAX_BYTES,
      images_max: DOSSIER_MAX_IMAGES,
    }),
  );

  const dashboardFiles = copyDirectory(join(REPO_DIR, "dashboard"), dashboardDir);
  const screenshotFiles = copyDirectory(
    join(REPO_DIR, "screenshots"),
    screenshotsDir,
  );

  const early = board.length - parsed.watchlist.length;
  console.log(
    `token radar: ${parsed.protocols.length} protocols, ${parsed.watchlist.length} on the watchlist, ${board.length} rows scored (${early} early, ${radar.live.length} live set aside)`,
  );
  console.log(
    `token radar: wrote ${boardPath}, ${dataPath}, ${dashboardDir} (${dashboardFiles} files), ${screenshotsDir} (${screenshotFiles} images) and ${dossierPath}`,
  );
}

main();
