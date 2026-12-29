/** Guided setup: npm run setup. Safe to run again; it only asks about what is missing. */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { findArchive, modelFor, setEnv } from "../src/lib/setup";

const ENV = ".env.local";
const EMBED = "qwen3-embedding:0.6b";
const windows = process.platform === "win32";
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const yes = async (q: string) => !/^n/i.test((await rl.question(`${q} [Y/n] `)).trim());
const run = (cmd: string, args: string[]) => spawnSync(cmd, args, { stdio: "inherit", shell: windows && cmd === "npm" }).status === 0;
const read = (cmd: string, args: string[]) => {
  const r = spawnSync(cmd, args, { encoding: "utf8" });
  return r.status === 0 ? r.stdout : null;
};
const env = (k: string) => new RegExp(`^${k}=(.*)$`, "m").exec(fs.existsSync(ENV) ? fs.readFileSync(ENV, "utf8") : "")?.[1].trim().replace(/^"(.*)"$/, "$1") ?? "";
const save = (v: Record<string, string>) => fs.writeFileSync(ENV, setEnv(fs.readFileSync(fs.existsSync(ENV) ? ENV : ".env.example", "utf8"), v));

async function main() {
  console.log("\n1. Manuals");
  let dir = env("ARCHIVE_DIR") && findArchive(env("ARCHIVE_DIR"), 0);
  while (!dir) {
    const typed = (await rl.question("Folder with your copy of the manuals: ")).trim().replace(/^["']|["']$/g, "");
    if (!typed) continue;
    dir = findArchive(path.resolve(typed));
    if (!dir) console.log("No lemon or charm folder with an index.json was found there. Check the path and try again.");
  }
  save({ ARCHIVE_DIR: dir.replaceAll("\\", "/") });
  console.log(`Using ${dir}`);
  for (const db of ["lemon", "charm"]) if (!fs.existsSync(path.join(dir, db, "pages.mtbl"))) console.log(`${db}/pages.mtbl is missing. Those cars will not open until it is downloaded.`);

  console.log("\n2. Vehicle list");
  if (!run("npm", ["run", "-s", "import-vehicles"])) throw new Error("The vehicle list could not be loaded.");

  console.log("\n3. Written answers (optional)");
  const gpu = read("nvidia-smi", ["--query-gpu=memory.total", "--format=csv,noheader,nounits"]);
  const vram = gpu ? Math.max(...gpu.trim().split("\n").map(Number)) : null;
  console.log(vram ? `NVIDIA graphics card with ${(vram / 1024).toFixed(0)} GB found.` : "No NVIDIA graphics card found. Answers will be slow; search is not affected.");
  const list = read("ollama", ["list"]);
  if (list === null) console.log("Ollama is not installed or not running. Search works without it. To add answers, install it from https://ollama.com and run this again.");
  else {
    const chat = env("CHAT_MODEL") && list.includes(env("CHAT_MODEL")) ? env("CHAT_MODEL") : modelFor(vram);
    const missing = [chat, EMBED].filter((m) => !list.includes(m));
    if (missing.length && (await yes(`Download ${missing.join(" and ")} (up to 4 GB)?`))) for (const m of missing) if (!run("ollama", ["pull", m])) console.log(`${m} could not be downloaded.`);
    save({ CHAT_MODEL: chat });
    if (!missing.length) console.log(`${chat} and ${EMBED} are ready.`);
  }

  console.log("\n4. Same-part lookup (optional)");
  console.log("Reading every parts table takes one to three hours, once. The app works while it runs, and you can stop and continue it.");
  console.log("Start it whenever you like with: npm run index-parts");
  console.log("\nSetup is done. Start the app with: npm run build, then npm start\n");
}
main().then(() => rl.close(), (e) => { console.error((e as Error).message); process.exit(1); });
