#!/usr/bin/env node
/**
 * Runs every lab check once against the lab build and prints one verdict per check: the routes, every file in
 * lab/states and the labs of package.json. The speed lab runs last and alone, its numbers need a quiet machine.
 *
 *   npm run build:lab && node lab/run-all.mjs --out <dir> [--jobs 5] [--port 5300] [--only tabs,states/inputs] [--skip latency]
 *
 * --list prints the names and runs nothing; an option it does not know stops it. The build is made once, before the run: every
 * check gets it as LAB_BUNDLE, so none builds again under the checks beside it.
 *
 * Each check writes to <out>/<name>/ and <out>/<name>.log; <out>/summary.json lists exit codes and times. Exit 1 when one failed.
 */
import { spawn } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { bundle } from "./lab-common.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
const root = join(here, "..");
const argv = process.argv.slice(2);
const KNOWN = ["--out", "--jobs", "--port", "--only", "--skip", "--list"];
const unknown = argv.filter((a) => a.startsWith("--") && !KNOWN.includes(a));
if (unknown.length) {
  console.error(`run-all: unknown option ${unknown.join(", ")}, known are ${KNOWN.join(", ")}`);
  process.exit(2);
}
const option = (name, fallback) => {
  const at = argv.indexOf(`--${name}`);
  return at < 0 ? fallback : argv[at + 1];
};
const out = resolve(option("out", join(root, ".lab-out/all")));
const jobs = Number(option("jobs", "5"));
const firstPort = Number(option("port", "5300"));
const list = (name) => option(name, "").split(",").filter(Boolean);

/** The labs of package.json ("lab:tabs": "node lab/tabs-clip.mjs") without the runner itself. */
const scripts = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).scripts;
const labs = Object.entries(scripts)
  .filter(([key]) => key.startsWith("lab:") && key !== "lab:all")
  .map(([key, command]) => ({ name: key.slice(4), args: command.replace(/^node /, "").split(" ") }));
const states = readdirSync(join(here, "states"))
  .filter((f) => f.endsWith(".mjs"))
  .map((f) => f.slice(0, -4))
  .map((key) => ({ name: `states/${key}`, args: ["lab/serve-and-shoot.mjs", "--state-file", key] }));
const only = list("only");
const skip = list("skip");
const checks = [{ name: "routes", args: ["lab/serve-and-shoot.mjs", "--routes", "wall,frames,library,schedules,activity,settings", "--lang", "de,en"] }, ...states, ...labs].filter(
  ({ name }) => (!only.length || only.includes(name)) && !skip.includes(name),
);

if (argv.includes("--list")) {
  for (const { name } of checks) console.log(name);
  process.exit(0);
}
if (!existsSync(join(bundle, "artframe-studio.js"))) {
  console.error("No bundle found. Run `npm run build:lab` first (or point LAB_BUNDLE at a lab build).");
  process.exit(1);
}

const results = [];
function run({ name, args }, port) {
  const started = Date.now();
  const dir = join(out, name);
  mkdirSync(dir, { recursive: true });
  mkdirSync(dirname(`${dir}.log`), { recursive: true });
  const log = createWriteStream(`${dir}.log`);
  return new Promise((done) => {
    const child = spawn(process.execPath, [...args, "--port", String(port), "--out", dir], { cwd: root, env: { ...process.env, LAB_BUNDLE: bundle } });
    child.stdout.pipe(log, { end: false });
    child.stderr.pipe(log, { end: false });
    child.on("close", (code) => {
      log.end();
      const seconds = Math.round((Date.now() - started) / 1000);
      results.push({ name, code, seconds });
      console.log(`${code === 0 ? "ok  " : "FAIL"} ${name} (${seconds} s)`);
      done();
    });
  });
}

const quiet = checks.filter((c) => c.name === "latency");
const queue = checks.filter((c) => c.name !== "latency");
await Promise.all(
  Array.from({ length: jobs }, async (_, worker) => {
    // a port of its own per worker: two checks never share a server
    for (let next = queue.shift(); next; next = queue.shift()) await run(next, firstPort + worker * 10);
  }),
);
for (const check of quiet) await run(check, firstPort);

const failed = results.filter((r) => r.code !== 0);
writeFileSync(join(out, "summary.json"), JSON.stringify(results, null, 2));
console.log(`${results.length - failed.length} of ${results.length} checks passed${failed.length ? `, failed: ${failed.map((r) => r.name).join(", ")}` : ""}`);
process.exit(failed.length ? 1 : 0);
