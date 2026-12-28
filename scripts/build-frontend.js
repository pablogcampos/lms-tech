const fs = require('fs');
const path = require('path');
require('./generate-lucide-icons.cjs');

const root = path.resolve(__dirname, '..');
const sourceDir = path.join(root, 'frontend-gas');
const outputDir = path.join(root, 'public');
const indexPath = path.join(sourceDir, 'index.html');
const assetsSourceDir = path.join(sourceDir, 'assets');
const assetsOutputDir = path.join(outputDir, 'assets');

const includePattern = /<\?!=\s*include\('([^']+)'\);\s*\?>/g;

const readInclude = (name) => {
  const filePath = path.join(sourceDir, `${name}.html`);
  if (!fs.existsSync(filePath)) {
    throw new Error(`No existe el include frontend-gas/${name}.html`);
  }
  return fs.readFileSync(filePath, 'utf8');
};

const build = () => {
  const template = fs.readFileSync(indexPath, 'utf8');
  const html = template
    .replace(includePattern, (_, name) => readInclude(name))
    .replace(/<base target="_top">\s*/g, '');

  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(path.join(outputDir, 'index.html'), html, 'utf8');
  fs.cpSync(path.join(sourceDir, 'quality'), path.join(outputDir, 'quality'), { recursive: true });
  fs.cpSync(path.join(sourceDir, 'rooms'), path.join(outputDir, 'rooms'), { recursive: true });
  const vendor=path.join(outputDir,'quality/vendor');
  fs.mkdirSync(path.join(vendor,'lang'),{recursive:true});
  for(const file of ['tesseract.min.js','worker.min.js'])fs.copyFileSync(path.join(root,'node_modules/tesseract.js/dist',file),path.join(vendor,file));
  fs.cpSync(fs.realpathSync(path.join(root,'node_modules/tesseract.js-core')),path.join(vendor,'core'),{recursive:true});
  fs.copyFileSync(path.join(root,'node_modules/@tesseract.js-data/spa/4.0.0_best_int/spa.traineddata.gz'),path.join(vendor,'lang/spa.traineddata.gz'));
  if (fs.existsSync(assetsSourceDir)) {
    fs.cpSync(assetsSourceDir, assetsOutputDir, { recursive: true });
  }
  fs.writeFileSync(
    path.join(outputDir, 'robots.txt'),
    'User-agent: *\nAllow: /\n',
    'utf8',
  );
};

build();
