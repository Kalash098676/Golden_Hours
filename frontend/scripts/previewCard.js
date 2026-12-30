// Writes the page behind public/preview.png, the picture shown when someone
// shares the link. After a new placement experiment, run in frontend:
//   node scripts/previewCard.js card.html
//   chrome --headless --window-size=1200,630 --screenshot=public/preview.png <full path>/card.html

import { readFileSync, writeFileSync } from 'node:fs';

const { cases, testPatients } = JSON.parse(readFileSync(new URL('../src/data/placement.json', import.meta.url), 'utf8'));
const font = (name) => new URL(`../node_modules/@fontsource/${name}`, import.meta.url).href;
const ROWS = [['current', 'Starting spots, normal signals'], ['corridorOnly', 'Green lights only'], ['placementOnly', 'Better waiting spots only'], ['both', 'Both together']];
const bars = ROWS.map(([key, label]) => {
  const seconds = Math.round(cases[key].total.mean);
  return `<div class="row"><span>${label}</span><i style="width:${seconds}px"${key === 'both' ? ' class="best"' : ''}></i><b>${seconds} s</b></div>`;
});

writeFileSync(process.argv[2], `<!doctype html><meta charset="utf-8"><style>
@font-face { font-family: C; font-weight: 600; src: url('${font('barlow-condensed/files/barlow-condensed-latin-600-normal.woff2')}'); }
@font-face { font-family: B; src: url('${font('barlow/files/barlow-latin-500-normal.woff2')}'); }
* { box-sizing: border-box; margin: 0; }
body { width: 1200px; height: 630px; padding: 56px 64px; background: #081227; color: #f3f6fc; font: 26px/1.3 B; overflow: hidden; }
.name { color: #4cc9f0; font: 600 34px C; }
h1 { margin: 14px 0 34px; font: 600 76px/1 C; }
.row { display: grid; grid-template-columns: 370px max-content auto; align-items: center; gap: 18px; height: 56px; }
i { height: 30px; border-radius: 0 6px 6px 0; background: #5f7bb8; } .best { background: #4cc9f0; }
b { font: 600 34px C; }
p { margin-top: 26px; color: #a9b5cc; font-size: 23px; }
</style><div class="name">GoldenHour</div><h1>Where ambulances wait matters more than green lights</h1>
${bars.join('\n')}
<p>Average trip from the call to the hospital. ${testPatients} simulated patients, Indiranagar, Bengaluru.</p>`);
