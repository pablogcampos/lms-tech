const fs=require('node:fs'),assert=require('node:assert/strict');
const html=fs.readFileSync('public/index.html','utf8');
const required=['house','route','book-open','clipboard-check','chart-no-axes-combined','coins','award','sparkles','search','bell','user-round','log-out','panel-left','chevron-down','chevron-right','arrow-right','circle-check','lock','book-check','clipboard-list','trophy'];
const symbols=new Set([...html.matchAll(/<symbol id="ui-([a-z0-9-]+)"/g)].map(match=>match[1]));
for(const name of required)assert(symbols.has(name),'Missing required Lucide icon: '+name);
for(const match of html.matchAll(/<use href="#ui-([a-z0-9-]+)"/g))assert(symbols.has(match[1]),'Broken icon reference: '+match[1]);
assert(html.includes('Generated from lucide-static 1.90.0'));
assert(html.includes('function uiIcon(name,extra='));
console.log(`PASS Lucide: ${required.length} required SVGs and all static references are embedded in the production build.`);
