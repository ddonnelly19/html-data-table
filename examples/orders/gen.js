#!/usr/bin/env node
/// <reference types="node" />
// Generates examples/orders/data.json: 5,000 synthetic orders (deterministic, fixed seed). Not real data.
// Missing text values are "—" (the template's convention); missing numbers are null.
// Usage: node examples/orders/gen.js
const fs=require('fs'),path=require('path');
let a=20261207;const rnd=()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
const pick=(/** @type {any} */ arr)=>arr[Math.floor(rnd()*arr.length)],pickW=(/** @type {any} */ arr,/** @type {any} */ w)=>{let r=rnd()*w.reduce((/** @type {any} */ x,/** @type {any} */ y)=>x+y,0);for(let i=0;i<arr.length;i++){r-=w[i];if(r<0)return arr[i]}return arr[arr.length-1]};
const countries={Europe:['Germany','France','Spain','Italy','Poland','Sweden','Netherlands'],'North America':['United States','Canada','Mexico'],'South America':['Brazil','Argentina','Chile','Colombia'],Asia:['India','Japan','South Korea','Singapore','Indonesia'],Africa:['Nigeria','Kenya','South Africa'],Oceania:['Australia','New Zealand']};
/** @type {Record<string,string>} */
const regionOf={};Object.entries(countries).forEach(([r,cs])=>cs.forEach(c=>regionOf[c]=r));const all=Object.keys(regionOf);
const cats=[['Laptops',900,1800],['Monitors',150,700],['Keyboards',20,150],['Mice',10,90],['Docking stations',80,300],['Headsets',30,250],['Webcams',25,180],['Printers',90,600],['Tablets',200,900],['Phones',250,1200],['Networking',40,500],['Storage',30,400]];
const segs=['Consumer','Corporate','Public sector','Education'];
const statuses=['Delivered','Shipped','Backordered','Returned','Cancelled'],sw=[70,12,6,6,6];
const notes=['Customer asked for a delivery window after 5 pm.','Gift order: remove the price slip from the box.','Split shipment: monitors left the warehouse first.','Address corrected by the customer after dispatch.','Large order from a returning customer; priority handling.','Bundle discount agreed with the account manager.'];
const day=(/** @type {any} */ n)=>{const d=new Date(Date.UTC(2026,0,1)+n*864e5);return d.toISOString().slice(0,10)};
// order flags (a multi-value column) come from a second generator, so the other columns stay as they were
let b2=7121226;const rnd2=()=>{b2|=0;b2=b2+0x6D2B79F5|0;let t=Math.imul(b2^b2>>>15,1|b2);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
const FLAGS=['Gift','Express','Insured','Split shipment','Bulk','Repeat customer'],flagW=[.12,.2,.15,.08,.1,.3];
const rows=[];
for(let i=1;i<=5000;i++){
 const country=pick(all),[category,lo,hi]=pick(cats),status=pickW(statuses,sw),od=Math.floor(rnd()*330),units=1+Math.floor(rnd()*rnd()*40);
 const price=Math.round(lo+rnd()*(hi-lo)),disc=Math.round(rnd()*rnd()*300)/10,revenue=Math.round(units*price*(1-disc/100));

 /** @type {Record<string,any>} */
 const r={order:'ORD-'+String(i).padStart(6,'0'),date:day(od),ship:status==='Cancelled'||status==='Backordered'?'—':day(od+1+Math.floor(rnd()*6)),region:regionOf[country],country,category,segment:pickW(segs,[50,30,12,8]),status,
  units,price:rnd()<0.02?null:price,disc,revenue,margin:rnd()<0.03?null:Math.round((5+rnd()*35-disc/3)*10)/10,
  comment:rnd()<0.12?pick(notes):'—',
  flags:FLAGS.filter((_,j)=>rnd2()<flagW[j]),
  note:status==='Delivered'?'Delivered and signed for':status==='Shipped'?'With the carrier':status==='Backordered'?'Waiting for stock':status==='Returned'?'Returned by the customer':'Cancelled before dispatch',
  src:[{n:'ERP export (synthetic)',u:'https://example.com/erp/orders/'+i}]};
 if(rnd()<0.4)r.src.push({n:'Billing system (synthetic)',u:'https://example.com/billing/invoices/'+i});
 if(r.src.length>1&&rnd()<0.05){const alt=r.revenue+Math.round((rnd()-0.5)*r.revenue*0.04)||1;if(alt!==r.revenue){r.dis={revenue:[{s:'ERP export (synthetic)',v:r.revenue},{s:'Billing system (synthetic)',v:alt}]};r.disShown='ERP export (synthetic)'}}
 rows.push(r)}
fs.writeFileSync(path.join(__dirname,'data.json'),JSON.stringify(rows));console.log('wrote examples/orders/data.json ('+rows.length+' rows)');
