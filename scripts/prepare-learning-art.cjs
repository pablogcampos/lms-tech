// Optimize supplied artwork; keep original PNGs outside the public asset bundle.
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const root = path.resolve(__dirname, '..');
const sources = path.join(root, 'design-sources', 'learning');
const output = path.join(root, 'frontend-gas', 'assets', 'learning');
const names = ['coins','badge','wallet','mission','content','stage-ready','stage-preparation','stage-training','stage-accreditation'];
const stamps = ['20-1','21-2','23-3','24-4','25-5','26-6','27-7','28-8','29-9'];
(async () => {
  fs.mkdirSync(sources, { recursive: true });
  for (let i=0;i<names.length;i++) {
    const source = path.join(process.argv[2], 'Imagen de ChatGPT 17 nov 2026, 16_54_'+stamps[i]+'.png');
    fs.copyFileSync(source, path.join(sources, names[i]+'.png'));
    await sharp(source).resize(384,384,{fit:'inside',withoutEnlargement:true}).webp({quality:85,alphaQuality:100}).toFile(path.join(output,names[i]+'-3d.webp'));
  }
})().catch(error => { console.error(error); process.exitCode=1; });
