#!/usr/bin/env node
/// <reference types="node" />
// Every version field in the repo must match package.json, and CHANGELOG.md must have a section for it.
// Checked first by scripts/test.js, so CI fails when a release bump misses a file.
'use strict';
const fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..'),read=(/** @type {string} */ f)=>JSON.parse(fs.readFileSync(path.join(root,f),'utf8'));
const want=read('package.json').version;
const files=['.claude-plugin/plugin.json',...fs.readdirSync(path.join(root,'packages')).map(d=>`packages/${d}/package.json`).filter(f=>fs.existsSync(path.join(root,f)))];
const bad=files.filter(f=>read(f).version!==want).map(f=>`${f} has ${read(f).version}`);
const lock=read('package-lock.json');for(const v of [lock.version,lock.packages&&lock.packages[''].version])if(v!==want)bad.push(`package-lock.json has ${v}`);
const log=fs.readFileSync(path.join(root,'CHANGELOG.md'),'utf8');
if(!new RegExp('^## '+want.replace(/\./g,'\\.')+'\\b','m').test(log))bad.push(`CHANGELOG.md has no "## ${want}" section`);
if(bad.length){console.error(`Version ${want} (package.json) does not match:\n  `+bad.join('\n  '));process.exit(1)}
console.log(`PASS versions match ${want} in package.json and ${files.length} other files; CHANGELOG.md has its section`);
