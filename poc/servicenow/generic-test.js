// Local test of the generic page with a mocked instance:  tsx build.ts && node generic-test.js
const fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const { generate } = require("./generate.js");
const convert = require("./convert.js");
const BASE = "http://hdt.test";
let failed = 0;
const check = (name, ok, info = "") => { if (!ok) failed++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${info ? "  (" + info + ")" : ""}`); };
const loader = generate(require("./generic.json"));

const meta = {
  name: { label: "Name", internal_type: "string", max_length: 255 },
  state: { label: "State <i>", internal_type: "integer", choices: [{ value: "1", label: "On" }] },
  owner: { label: "Owner", internal_type: "reference", reference: "u_base" },
  extra: { label: "Extra", internal_type: "string", max_length: 40 },
  blank: { label: "Blank", internal_type: "string", max_length: 40 },
  secret: { label: "Secret", internal_type: "string", max_length: 40 },
  pw: { label: "Password", internal_type: "password2" },
};
// no "secret" key in any record: the user can't read it
const rec = (i) => ({ sys_id: { value: "id" + i, display_value: "id" + i }, name: { value: "same", display_value: "same" },
  state: { value: String(i), display_value: "On" }, owner: { value: "a".repeat(32), display_value: "Pat" }, extra: { value: "x", display_value: "x" }, blank: { value: "", display_value: "" } });

async function open(browser, search, { total = 3, row = rec, fields = meta, layout = ["name", "state", "owner", "secret", "pw", "owner.name"] } = {}) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 800 } }), errors = [], urls = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(BASE + "/**", (route) => {
    const u = new URL(route.request().url());
    const js = (body) => route.fulfill({ contentType: "text/javascript; charset=utf-8", body });
    const json = (result, headers) => route.fulfill({ contentType: "application/json", headers, body: JSON.stringify({ result }) });
    if (u.pathname === "/hdt_table.do") return route.fulfill({ contentType: "text/html; charset=utf-8",
      body: '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body><script>window.g_ck="t"</script><div id="hdt_load">Loading</div><script src="/loader.js"></script></body></html>' });
    if (u.pathname === "/loader.js") return js(loader);
    if (u.pathname === "/hdt_engine.jsdbx") return js(fs.readFileSync(path.join(__dirname, "out/hdt_engine.js"), "utf8"));
    urls.push(u);
    // u_base is a parent table of u_thing
    if (u.pathname === "/api/now/table/u_base") return json([{ sys_class_name: "u_thing" }]);
    if (u.pathname === "/api/now/ui/meta/u_thing") return json({ columns: fields });
    if (u.pathname === "/api/now/ui/table_layout/u_thing")
      return layout ? json({ columns: layout.map((name) => ({ name })) }) : route.fulfill({ status: 404, body: "" });
    if (u.pathname === "/api/now/table/u_thing") return json(Array.from({ length: total }, (_, i) => row(i + 1)), { "X-Total-Count": String(total) });
    return route.fulfill({ status: 404, body: "" });
  });
  await page.goto(BASE + "/hdt_table.do" + search);
  await page.waitForFunction(() => document.querySelector("#hdt_notes") || /Could not/.test(document.body.textContent), null, { timeout: 20000 });
  return { page, errors, urls, body: () => page.locator("body").innerText(),
    cols: () => page.evaluate(() => window.HDT.COLS.map((c) => c.k).join()) };
}

(async () => {
  check("no ${ or $[ in the loader", !/\$[{[]/.test(loader));
  const s = convert.toSchema(meta, ["name", "state", "pw", "nope", "toString", "name"]);
  check("converter drops password, unknown and repeated fields", s.fields.map((f) => f.name).join() === "name,state");
  check("a number with choices is a text choice column", s.fields[1].type === "string" && s.fields[1]["x-table"].sel === 1);
  check("long text wraps", s.fields[0]["x-table"].wide === 1);
  check("a plain integer stays a number", convert.toSchema({ n: { internal_type: "integer" } }, ["n"]).fields[0].type === "integer");

  const browser = await chromium.launch();
  let t = await open(browser, "?table=u_thing&query=active%3Dtrue");
  check("columns follow the layout, unreadable and password dropped", (await t.cols()) === "name,state,owner,src", await t.cols());
  const q = t.urls.find((u) => u.pathname.startsWith("/api/now/table/")).searchParams.get("sysparm_query");
  check("query is sent and sorted", q === "active=true^ORDERBYname", q);
  await t.page.locator(".cmpb").nth(0).check();
  check("ticking one of three same-named rows ticks only that one", (await t.page.locator(".cmpb:checked").count()) === 1);
  check("no page errors", !t.errors.length, t.errors.join("; "));
  await t.page.close();

  // name readable on one record only
  t = await open(browser, "?table=u_thing", { row: (i) => { const r = rec(i); if (i > 1) delete r.name; return r; } });
  const id = await t.page.evaluate(() => window.HDT.CONFIG.idCols.join());
  check("title skips a mostly blank column", id === "state", id);
  await t.page.close();
  t = await open(browser, "?table=u_thing&fields=owner,state");
  check("fields= picks the columns", (await t.cols()) === "owner,state,src", await t.cols());
  await t.page.close();
  t = await open(browser, "?table=u_thing", { layout: null });
  check("falls back when there is no layout", (await t.cols()) === "name,src", await t.cols());
  await t.page.close();
  t = await open(browser, "?table=u_thing", { total: 0 });
  check("no rows is said", (await t.body()).includes("No records are visible"));
  await t.page.close();
  t = await open(browser, "?table=" + encodeURIComponent("../x<img>"));
  check("bad table name is refused without a request", (await t.body()).includes("add ?table=") && !t.urls.length);
  await t.page.close();

  t = await open(browser, "?table=u_thing");
  const link = t.page.locator("#t tbody a.ref").first();
  const href = await link.getAttribute("href");
  check("a reference value links to its record", href === "/hdt_table.do?table=u_base&record=" + "a".repeat(32) && (await link.innerText()) === "Pat", href);
  check("the link opens a new tab", (await link.getAttribute("target")) === "_blank");
  await t.page.close();

  t = await open(browser, "?table=u_base&record=" + "b".repeat(32), { total: 1 });
  check("a card uses the record's own class", (await t.page.title()) === "u_thing", await t.page.title());
  check("a card opens in card layout", await t.page.evaluate(() => document.documentElement.classList.contains("cards")));
  check("a card adds fields outside the list layout", (await t.cols()) === "name,state,owner,extra,src", await t.cols());
  const cq = t.urls.filter((u) => u.pathname === "/api/now/table/u_thing").map((u) => u.searchParams.get("sysparm_query")).join();
  check("a card asks for that record only", cq === "sys_id=" + "b".repeat(32) + "^ORDERBYname", cq);
  check("a card says 1 record", (await t.body()).includes("1 record visible"));
  for (const sel of ["#q", "#fbtn", "#reset", "#count", "#t thead", ".cmpb"])
    check("a card hides " + sel, !(await t.page.locator(sel).first().isVisible()));
  check("a card keeps Export", await t.page.locator("#exp summary").isVisible());
  const width = (await t.page.locator("#t tbody tr").boundingBox()).width;
  check("a card is wide", width > 600, Math.round(width) + "px");
  check("a card link is also on the card", (await t.page.locator("#t tbody a.ref").count()) === 1);
  check("no page errors on a card", !t.errors.length, t.errors.join("; "));
  await t.page.close();

  // 40 blank fields ahead of 35 filled ones
  const many = { name: meta.name };
  for (let i = 0; i < 40; i++) many["b" + i] = { label: "B" + i, internal_type: "string" };
  for (let i = 0; i < 35; i++) many["f" + i] = { label: "F" + i, internal_type: "string" };
  const wide = () => Object.fromEntries(["sys_id", ...Object.keys(many)].map((k) => {
    const v = k.startsWith("b") ? "" : k === "sys_id" ? "c".repeat(32) : "v";
    return [k, { value: v, display_value: v }];
  }));
  t = await open(browser, "?table=u_thing&record=" + "c".repeat(32), { total: 1, row: wide, fields: many, layout: ["name"] });
  const got = (await t.cols()).split(",");
  check("blank fields do not use up the card's limit", got.length === 31 && got[1] === "f0" && !got.some((k) => k.startsWith("b")), got.length - 1 + " fields");
  await t.page.close();
  t = await open(browser, "?table=u_thing", { fields: many, layout: Object.keys(many) });
  check("a list still stops at 30 columns", (await t.cols()).split(",").length <= 31);
  await t.page.close();

  const sys = { name: meta.name, sys_class_path: { label: "Class path", internal_type: "string" },
    sys_updated_on: { label: "Updated", internal_type: "glide_date_time" }, extra: meta.extra };
  const sysRow = () => Object.fromEntries(["sys_id", ...Object.keys(sys)].map((k) => {
    const v = k === "sys_id" ? "d".repeat(32) : "v";
    return [k, { value: v, display_value: v }];
  }));
  const card = "?table=u_thing&record=" + "d".repeat(32);
  const opts = { total: 1, row: sysRow, fields: sys, layout: ["name", "sys_updated_on"] };
  t = await open(browser, card, opts);
  check("a card keeps only the system fields in the list layout", (await t.cols()) === "name,sys_updated_on,extra,src", await t.cols());
  await t.page.close();
  t = await open(browser, card + "&fields=name,sys_class_path", opts);
  check("fields= can still ask for a system field", (await t.cols()) === "name,sys_class_path,src", await t.cols());
  await t.page.close();

  t = await open(browser, "?table=u_thing&record=abc");
  check("a bad record id is refused without a request", (await t.body()).includes("must be a sys_id") && !t.urls.length);
  await t.page.close();

  await browser.close();
  console.log(failed ? `${failed} FAILED` : "ALL PASSED");
  process.exit(failed ? 1 : 0);
})();
