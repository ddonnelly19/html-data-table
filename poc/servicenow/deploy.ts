// Install the proof of concept. Dry run unless --execute:  tsx build.ts && tsx generate.js incidents.json && tsx deploy.ts [--execute]
// Generic page:                 tsx build.ts && tsx generate.js generic.json && tsx deploy.ts --generic [--execute]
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
const generic = process.argv.includes("--generic");
const lf = (s: string) => s.replace(/\r\n/g, "\n");
const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 8);

const snu = (args: string) => JSON.parse(execSync(`snu ${args} --instance ${INSTANCE} --json`, { maxBuffer: 1e7 }).toString());
const get = (table: string, id: string, field: string): string => lf(snu(`record get ${table} ${id} --fields ${field}`).record[field]);

const engine = lf(readFileSync("out/hdt_engine.js", "utf8"));
const loader = lf(readFileSync("out/loader.template.js", "utf8")).replace("__ENGINE_VERSION__", hash(engine));
if (generic !== loader.includes('"generic":true')) throw new Error("out/loader.template.js is for the other page; run generate.js again");
const pageName = generic ? "hdt_table" : "hdt_incidents";
const loaderName = pageName + "_" + hash(loader);
const page = lf(readFileSync("page.xml", "utf8")).replace("__LOADER__", loaderName);
mkdirSync("out", { recursive: true });
writeFileSync("out/loader.js", loader);
writeFileSync("out/page.xml", page);

// The generic page's records are found by name; the incident page's are the fixed ids above.
const find = (table: string, query: string): string | undefined => {
  const rows = snu(`query ${table} "${query}" --fields sys_id`).records;
  if (rows.length > 1) throw new Error(`more than one ${table} matches ${query}`);
  return rows[0]?.sys_id;
};
const loaderId = generic ? find("sys_ui_script", "nameSTARTSWITHhdt_table_") : IDS.loader;
const pageId = generic ? find("sys_ui_page", "name=" + pageName) : IDS.page;

// Records that don't exist yet are created empty, then filled by the updates below.
const creates = [
  { key: "loader", id: loaderId, table: "sys_ui_script", values: `name=${loaderName} script_name=${loaderName} active=true global=false ui_type=0` },
  { key: "page", id: pageId, table: "sys_ui_page", values: `name=${pageName} direct=false category=general` },
].filter(c => !c.id);
const ids: Record<string, string | undefined> = { engine: IDS.engine, loader: loaderId, page: pageId };

// Order matters: the page is changed last, once the script it names exists.
const writes = [
  { table: "sys_ui_script", key: "engine", field: "script", want: engine, file: "out/hdt_engine.js" },
  { table: "sys_ui_script", key: "loader", field: "script", want: loader, file: "out/loader.js" },
  { table: "sys_ui_script", key: "loader", field: "name", want: loaderName },
  { table: "sys_ui_script", key: "loader", field: "script_name", want: loaderName },
  { table: "sys_ui_page", key: "page", field: "html", want: page, file: "out/page.xml" },
];
const differs = (w: (typeof writes)[number]) => !ids[w.key] || get(w.table, ids[w.key]!, w.field).trim() !== w.want.trim();
const pending = writes.filter(differs);
for (const c of creates) console.log(`create ${c.table} (${c.values})`);
for (const w of pending) console.log(`change ${w.table}.${w.field} (${ids[w.key]?.slice(0, 8) ?? "new " + w.key})`);
if (!pending.length) console.log("nothing to change");
console.log("instance:", INSTANCE, "| loader name:", loaderName);
if (!execute || !pending.length) process.exit(0);

const user = snu(`query sys_user_preference "name=sys_update_set^user.user_name=admin" --fields value`).records[0]?.value;
snu(`switch updateset ${IDS.updateSet}`);
try {
  for (const c of creates) {
    snu(`record create ${c.table} ${c.values}`);
    ids[c.key] = find(c.table, c.values.split(" ")[0]);
    if (!ids[c.key]) throw new Error("not found after create: " + c.table);
  }
  for (const w of pending) {
    const id = ids[w.key]!;
    const value = w.file ? ["--file", w.file] : ["--value", w.want];
    execFileSync(process.env.ComSpec ?? "cmd.exe", ["/c", "snu", "record", "update", w.table, id, w.field, ...value, "--instance", INSTANCE, "--json"]);
    if (get(w.table, id, w.field).trim() !== w.want.trim()) throw new Error(`read-back differs: ${w.table}.${w.field}`);
    console.log("verified", `${w.table}.${w.field}`);
  }
} finally {
  if (user) snu(`switch updateset ${user}`);
}
