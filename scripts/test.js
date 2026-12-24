#!/usr/bin/env node
/// <reference types="node" />
// Runs every self-test once, in order, stopping at the first failure. Usage: node scripts/test.js [--shots dir]
// npm test, test:ci (--shots shots) and test:browsers (HDT_BROWSER=firefox|webkit) all call this, so a new self-test is listed here only.
'use strict';
const cp=require('child_process'),path=require('path');
const root=path.join(__dirname,'..'),si=process.argv.indexOf('--shots'),shots=si>0?process.argv[si+1]:null;
/** @type {string[][]} */
const steps=[
  ['scripts/check-versions.js'],
  ['packages/table/build.js','examples/planets/spec.json','examples/planets/data.json','examples/planets/planets.html'],
  ['packages/table/selftest.js','examples/planets/planets.html',...(shots?['--shots',shots]:[])],
  ['packages/table/selftest-build.js'],
  ['packages/table/selftest-list.js'],
  ['packages/table/selftest-tree.js'],
  ['packages/table/selftest-img.js'],
  ['packages/multisource/selftest-merge.js'],
  ['packages/feed/selftest-schema.js'],
  ['packages/table/selftest-feed.js'],
  ['packages/extract/selftest-extract.js'],
  ['packages/table/selftest-virtual.js'],
  ['packages/table/selftest-source.js'],
  ['packages/table/selftest-print.js'],
  ['packages/table/selftest-prov.js'],
  ['examples/orders/gen.js'],
  ['packages/table/build.js','examples/orders/spec.json','examples/orders/data.json','examples/orders/orders.html'],
  ['packages/table/selftest-orders.js'],
];
for(const s of steps){
  console.log('\n> node '+s.join(' '));
  const r=cp.spawnSync(process.execPath,s,{cwd:root,stdio:'inherit'});
  if(r.status!==0){console.error(`\n${s[0]} failed (exit ${r.status})`);process.exit(r.status||1)}
}
console.log('\nAll self-tests passed');
