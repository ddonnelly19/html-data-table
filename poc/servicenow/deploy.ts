// Install the proof of concept. Dry run unless --execute:  tsx build.ts && tsx generate.js incidents.json && tsx deploy.ts [--execute]
// The loader is renamed to include a hash of its content, so browsers cannot keep running an old copy.
import { createHash } from "node:crypto";
import { execFileSync, execSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const INSTANCE = "dev387380"; // the sys_ids below belong to this instance only
const IDS = {
  engine: "27bf36419745dbd429c4793de053af70",
  loader: "88cfbe419745dbd429c4793de053af95",
  page: "2ccf32819745dbd429c4793de053afd7",
  updateSet: "6dbf768d9705dbd429c4793de053afcc",
};
const execute = process.argv.includes("--execute");
const lf = (s: string) => s.replace(/\r\n/g, "\n");
const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 8);

const snu = (args: string) => JSON.parse(execSync(`snu ${args} --instance ${INSTANCE} --json`, { maxBuffer: 1e7 }).toString());
const get = (table: string, id: string, field: string): string => lf(snu(`record get ${table} ${id} --fields ${field}`).record[field]);

const engine = lf(readFileSync("out/hdt_engine.js", "utf8"));
const loader = lf(readFileSync("out/loader.template.js", "utf8")).replace("__ENGINE_VERSION__", hash(engine));
const loaderName = "hdt_incidents_" + hash(loader);
const page = lf(readFileSync("page.xml", "utf8")).replace("__LOADER__", loaderName);
mkdirSync("out", { recursive: true });
writeFileSync("out/loader.js", loader);
writeFileSync("out/page.xml", page);

// Order matters: the page is changed last, once the script it names exists.
const writes = [
  { table: "sys_ui_script", id: IDS.engine, field: "script", want: engine, file: "out/hdt_engine.js" },
  { table: "sys_ui_script", id: IDS.loader, field: "script", want: loader, file: "out/loader.js" },
  { table: "sys_ui_script", id: IDS.loader, field: "name", want: loaderName },
  { table: "sys_ui_script", id: IDS.loader, field: "script_name", want: loaderName },
  { table: "sys_ui_page", id: IDS.page, field: "html", want: page, file: "out/page.xml" },
];
const pending = writes.filter(w => get(w.table, w.id, w.field).trim() !== w.want.trim());
console.log(pending.length ? pending.map(w => `change ${w.table}.${w.field} (${w.id.slice(0, 8)})`).join("\n") : "nothing to change");
console.log("loader name:", loaderName);
if (!execute || !pending.length) process.exit(0);

const user = snu(`query sys_user_preference "name=sys_update_set^user.user_name=admin" --fields value`).records[0]?.value;
snu(`switch updateset ${IDS.updateSet}`);
try {
  for (const w of pending) {
    const value = w.file ? ["--file", w.file] : ["--value", w.want];
    execFileSync(process.env.ComSpec ?? "cmd.exe", ["/c", "snu", "record", "update", w.table, w.id, w.field, ...value, "--instance", INSTANCE, "--json"]);
    if (get(w.table, w.id, w.field).trim() !== w.want.trim()) throw new Error(`read-back differs: ${w.table}.${w.field}`);
    console.log("verified", `${w.table}.${w.field}`);
  }
} finally {
  if (user) snu(`switch updateset ${user}`);
}
