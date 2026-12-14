// Splits ../../packages/table/template.html (or argv[2]) into a UI Script "engine" that reads window.HDT.
import { readFileSync, writeFileSync } from "node:fs";
const tpl = readFileSync(process.argv[2] ?? "../../packages/table/template.html", "utf8").replace(/\r\n/g, "\n");
const cut = (a: string, b: string) => {
  const i = tpl.indexOf(a), j = tpl.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(`template marker missing: ${a}`);
  return tpl.slice(i + a.length, j);
};
const css = cut("<style>", "</style>");
const markup = cut("<body>", "<script>");
let js = cut("<script>", "</script>");
for (const n of ["DATA", "META", "CONFIG", "COLS"]) {
  const line = `const ${n}=__${n}__;`;
  if (!js.includes(line)) throw new Error("missing " + line);
  js = js.replace(line, () => `const ${n}=window.HDT.${n};`);
}
const boot = `(function(){
var s=document.createElement("style");s.textContent=${JSON.stringify(css)};document.head.appendChild(s);
var t=window.HDT,m=${JSON.stringify(markup)};
var e=function(v){return String(v).replace(/[&<>"]/g,function(c){return "&#"+c.charCodeAt(0)+";"})};
m=m.split("__TITLE__").join(e(t.title)).split("__SUBTITLE__").join(e(t.subtitle)).split("__NOTES__").join(t.notes);
document.body.innerHTML=m;document.title=t.title;
})();
`;
writeFileSync("out/hdt_engine.js", boot + js);
console.log("engine bytes", (boot + js).length);

// UI Scripts served as .jsdbx lose every ${...}, so rewrite template literals as concatenation.
import { createRequire } from "node:module";
import { join } from "node:path";
const req = createRequire(join(process.env.APPDATA!, "npm/node_modules/tsx/package.json"));
const { transformSync } = req("esbuild");
const out = transformSync(boot + js, { supported: { "template-literal": false }, charset: "utf8" }).code as string;
if (/\$\{|\$\[/.test(out)) throw new Error("output still contains ${ or $[: " + out.match(/.{0,60}(\$\{|\$\[).{0,60}/)![0]);
writeFileSync("out/hdt_engine.js", out);
console.log("rewritten bytes", out.length);
