// Local test of the hosted loader and engine with a mocked Table API:  tsx build.ts && tsx generate.js incidents.json && node hosted-test.js
// It does not emulate how the instance serves the files.
const fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const here = (f) => fs.readFileSync(path.join(__dirname, f), "utf8");
const BASE = "http://hdt.test";
let failed = 0;
const check = (name, ok, info = "") => { if (!ok) failed++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${info ? "  (" + info + ")" : ""}`); };

function record(i) {
  const f = (v, d = String(v)) => ({ value: String(v), display_value: d });
  const p = (i % 5) + 1;
  return { sys_id: f("id" + i), number: f("INC" + String(i).padStart(7, "0")), short_description: f(i === 3 ? 'Quote " <b>tag</b>' : "Issue " + i),
    priority: f(p, p + " - P"), state: f(1, i % 2 ? "New" : "Closed"), category: f("c", "Network"), assignment_group: f("", ""),
    assigned_to: f("", ""), opened_at: f("2026-01-01 00:00:00"), reassignment_count: f(i % 3) };
}

async function open(browser, total, opts = {}, hash = "") {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 800 }, acceptDownloads: true, ...opts });
  const page = await ctx.newPage(), errors = [], offsets = [], queries = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.route(BASE + "/**", (route) => {
    const u = new URL(route.request().url());
    const js = (body) => route.fulfill({ contentType: "text/javascript; charset=utf-8", body });
    if (u.pathname === "/hdt_incidents.do") return route.fulfill({ contentType: "text/html; charset=utf-8",
      body: '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body><script>window.g_ck="t"</script><div id="hdt_load">Loading</div><script src="/loader.js"></script></body></html>' });
    if (u.pathname === "/loader.js") return js(here("out/loader.template.js"));
    if (u.pathname === "/hdt_engine.jsdbx") return js(here("out/hdt_engine.js"));
    if (u.pathname === "/api/now/table/incident") {
      const off = Number(u.searchParams.get("sysparm_offset")), lim = Number(u.searchParams.get("sysparm_limit"));
      offsets.push(off); queries.push(u.searchParams.get("sysparm_query"));
      const result = Array.from({ length: Math.max(0, Math.min(lim, total - off)) }, (_, i) => record(off + i + 1));
      return route.fulfill({ contentType: "application/json", headers: { "X-Total-Count": String(total) }, body: JSON.stringify({ result }) });
    }
    return route.fulfill({ status: 404, body: "" });
  });
  await page.goto(BASE + "/hdt_incidents.do" + hash);
  await page.waitForSelector("#hdt_notes", { timeout: 20000 });
  return { ctx, page, errors, offsets, queries };
}
const text = (page, sel) => page.locator(sel).innerText();
const download = async (page, id) => {
  await page.click("#exp summary");
  const [d] = await Promise.all([page.waitForEvent("download"), page.click(id)]);
  return fs.readFileSync(await d.path(), "utf8");
};
const noPageScroll = (page) => page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1);

(async () => {
  const browser = await chromium.launch();
  let t = await open(browser, 60), page = t.page;
  check("loads all rows", (await text(page, "#count")).includes("60 of 60"), await text(page, "#count"));
  check("spec query is sent", t.queries[0] === "ORDERBYnumber", t.queries[0]);
  check("spec title is shown", (await text(page, "header")).includes("Incidents (live)"));
  check("window itself does not scroll", await noPageScroll(page));
  check("markup in data is shown as text", (await page.locator("#t tbody b").count()) === 0);
  await page.fill("#q", "Issue 1");
  check("search filters", (await text(page, "#count")).includes("11 of 60"), await text(page, "#count"));
  const csv = await download(page, "#csv");
  check("CSV holds only shown rows", csv.trim().split(/\r?\n/).length === 12, csv.trim().split(/\r?\n/).length + " lines");
  check("JSON export parses", Array.isArray(JSON.parse(await download(page, "#json"))) );
  check("Markdown export has rows", (await download(page, "#md")).includes("INC0000010"));
  await page.click("#reset");
  await page.locator("#t thead tr.f button.ms").first().click();
  check("choice filter popup is visible", await page.locator(".mspop").isVisible());
  await page.locator(".mspop .mslist input").first().check();
  check("choice filter applies", (await text(page, "#count")).includes("12 of 60"), await text(page, "#count"));
  await page.keyboard.press("Escape");
  const url = page.url();
  check("view is in the address", url.includes("#view="));
  const again = await open(browser, 60, {}, url.slice(url.indexOf("#")));
  check("view link restores the filter", (await text(again.page, "#count")).includes("12 of 60"), await text(again.page, "#count"));
  await again.ctx.close();
  await page.click("#views summary"); await page.fill("#vname", "mine"); await page.click("#vsave");
  check("named view is saved", (await text(page, "#vlist")).includes("mine"));
  await page.click("#views summary"); await page.click("#reset");
  await page.locator("#t tbody tr").first().click({ position: { x: 300, y: 10 } });
  check("row details open", await page.locator("#detail.open").isVisible());
  await page.keyboard.press("Escape");
  await page.locator(".cmpb").nth(0).check(); await page.locator(".cmpb").nth(1).check(); await page.click("#cmpgo");
  check("compare opens", await page.locator("#cmpm.open").isVisible());
  await page.keyboard.press("Escape");
  await page.click("#cmpclr"); // the compare bar covers the middle of the notes line while rows are ticked
  await page.keyboard.press("/");
  check("/ focuses search", await page.evaluate(() => document.activeElement.id === "q"));
  await page.evaluate(() => document.activeElement.blur()); await page.keyboard.press("?");
  check("? opens shortcuts", await page.locator("#keys.open").isVisible());
  await page.keyboard.press("Escape");
  await page.click("#disp summary"); await page.selectOption("#themesel", "dark");
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  check("dark theme applies", bg === "rgb(20, 20, 24)", bg);
  await page.selectOption("#themesel", "light"); await page.click("#disp summary");
  await page.click("#hdt_notes summary");
  check("notes open", await page.locator("#hdt_notes .hint").isVisible());
  check("open notes keep one scrollbar", await noPageScroll(page));
  await page.click("#hdt_notes summary");
  await page.emulateMedia({ media: "print" });
  await page.evaluate(() => dispatchEvent(new Event("beforeprint")));
  const pr = await page.evaluate(() => ({ rows: document.querySelectorAll("#t tbody tr").length,
    tall: document.documentElement.scrollHeight > innerHeight, notes: !!document.querySelector("#hdt_notes[open] .hint") }));
  check("print shows every row, not one screen", pr.rows === 60 && pr.tall, JSON.stringify(pr));
  check("print includes notes", pr.notes);
  const pdf = await page.pdf({ preferCSSPageSize: true });
  check("PDF has more than one page", (pdf.toString("latin1").match(/\/Type\s*\/Page\b/g) || []).length > 1);
  check("no console errors", !t.errors.length, t.errors.join("; "));
  await t.ctx.close();

  t = await open(browser, 60, { viewport: { width: 500, height: 800 } }); page = t.page;
  check("narrow screen uses cards", await page.evaluate(() => document.documentElement.classList.contains("cards")));
  await page.mouse.wheel(0, 3000); await page.waitForTimeout(400);
  check("cards page scrolls", await page.evaluate(() => scrollY > 0));
  await page.evaluate(() => scrollTo(0, 0)); await page.click("#fbtn");
  check("cards filter fields show", await page.locator("#t thead tr.f input").first().isVisible());
  check("no console errors (cards)", !t.errors.length, t.errors.join("; "));
  await t.ctx.close();

  t = await open(browser, 2500);
  check("pages past 1,000 rows", t.offsets.join() === "0,1000,2000" && (await text(t.page, "#count")).replace(/,/g, "").includes("2500 of 2500"), t.offsets.join());
  await t.ctx.close();
  t = await open(browser, 12000);
  check("stops at 10,000 and says so", t.offsets.length === 10 && (await text(t.page, "header")).includes("10000 of 12000"), t.offsets.length + " requests");
  check("no console errors (10,000 rows)", !t.errors.length, t.errors.join("; "));
  await t.ctx.close();

  await browser.close();
  console.log(failed ? `${failed} FAILED` : "ALL PASSED");
  process.exit(failed ? 1 : 0);
})();
