const fs=require('node:fs');
const path=require('node:path');
const icons=require('lucide-static/icon-nodes.json');
const names=[
 'house','route','book-open','clipboard-check','chart-no-axes-combined','coins','award','sparkles',
 'search','bell','user-round','log-out','panel-left','chevron-down','chevron-right','arrow-right',
 'circle-check','lock','book-check','clipboard-list','trophy','chart-line','clock-3','file-text',
 'target','circle-play','headphones','circle-question-mark','calendar-days','message-circle','x','send',
 'arrow-down','arrow-left','arrow-up','external-link','ban','chart-pie','circle','circle-exclamation-point',
 'copy','download','ellipsis-vertical','eye','file-up','file-spreadsheet','file-type','list-filter',
 'flame','folder-open','gift','globe','graduation-cap','headset','id-card','key-round','layers',
 'lightbulb','list-checks','medal','paperclip','pen','play','plus','rotate-cw','shield-half','star',
 'trash','triangle-exclamation-point','user-check','user-plus','users','settings','layout-dashboard',
 'palette','sliders-horizontal','crown','book-copy','chart-column','house-plus','wallet',
 'code-xml','gamepad-2','messages-square','monitor-play','maximize','panel-left-close','circle-x',
];
const escape=value=>String(value).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');
for(const name of names)if(!icons[name])throw Error(`Lucide icon missing: ${name}`);
const symbols=names.map(name=>`<symbol id="ui-${name}" viewBox="0 0 24 24">${icons[name].map(([tag,attrs])=>`<${tag} ${Object.entries(attrs).map(([key,value])=>`${key}="${escape(value)}"`).join(' ')}/>`).join('')}</symbol>`).join('');
const aliases={book:'book-open',check:'circle-check','chart-column':'chart-no-axes-combined','bullseye':'target','file-lines':'file-text','wand-magic-sparkles':'sparkles',clock:'clock-3',badge:'award','layer-group':'layers'};
const out=`<!-- Generated from lucide-static ${require('lucide-static/package.json').version}. Run npm run build to refresh. -->\n`+
 `<svg class="ui-icon-defs" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" style="position:absolute;width:0;height:0;overflow:hidden"><defs>${symbols}</defs></svg>\n`+
 `<script>\nconst UiIconNames=new Set(${JSON.stringify(names)});\nconst UiIconAliases=${JSON.stringify(aliases)};\n`+
 `function uiIcon(name,extra=''){const icon=UiIconAliases[name]||name;const safe=UiIconNames.has(icon)?icon:'circle-question-mark';const classes=String(extra).split(/\\s+/).filter(token=>/^[a-z0-9_-]+$/i.test(token)).join(' ');return '<svg class="ui-icon '+classes+'" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="#ui-'+safe+'"></use></svg>';}\n</script>\n`;
fs.writeFileSync(path.join(__dirname,'../frontend-gas/ui_icons.html'),out);
