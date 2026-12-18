const fs = require('fs');
const path = require('path');
const yauzl = require('yauzl');
const { XMLParser, XMLValidator } = require('fast-xml-parser');

const MAX_ZIP_BYTES = Math.min(500, Math.max(1, Number(process.env.SCORM_MAX_ZIP_MB) || 500)) * 1024 * 1024;
const MAX_UNPACKED_BYTES = Math.max(MAX_ZIP_BYTES, Number(process.env.SCORM_MAX_UNPACKED_MB || 2000) * 1024 * 1024);
const MAX_ENTRIES = 10000;

function safePath(name) {
  if (!name || /[\\\0:%?#]/.test(name) || name.startsWith('/') || /^[a-z]:/i.test(name)) return false;
  const parts = name.split('/');
  return parts.every((part, index) => part !== '..' && part !== '.' && (part !== '' || index === parts.length - 1));
}

function asArray(value) { return value == null ? [] : Array.isArray(value) ? value : [value]; }
function text(value) { return typeof value === 'string' || typeof value === 'number' ? String(value) : String(value?.['#text'] || ''); }
function cleanHref(value) {
  const raw = decodeURIComponent(String(value || '').split(/[?#]/)[0]);
  if (raw.split('/').includes('..')) throw new Error('Ruta de lanzamiento insegura');
  const href = path.posix.normalize(raw);
  if (!safePath(href) || !href || href.endsWith('/')) throw new Error('Ruta de lanzamiento insegura');
  return href;
}

function parseManifest(xml, files) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('El manifiesto no permite entidades XML');
  if (XMLValidator.validate(xml) !== true) throw new Error('imsmanifest.xml no es XML válido');
  const root = new XMLParser({ ignoreAttributes: false, processEntities: false, removeNSPrefix: true }).parse(xml).manifest;
  if (!root) throw new Error('Falta el elemento manifest');
  const metadata = root.metadata || {};
  if (text(metadata.schema).trim() !== 'ADL SCORM' || text(metadata.schemaversion).trim() !== '1.2') throw new Error('Solo se admite SCORM 1.2');
  const organizations = root.organizations || {};
  const defaultOrg = asArray(organizations.organization).find((o) => o['@_identifier'] === organizations['@_default']);
  if (!defaultOrg) throw new Error('La organización predeterminada no existe');
  const resources = asArray(root.resources?.resource);
  const scoResources = resources.filter((r) => r['@_scormtype'] === 'sco');
  if (scoResources.length > 1) throw new Error('El paquete contiene varios SCO; este reproductor admite uno por paso');
  const resource = scoResources.find((r) => asArray(defaultOrg.item).some((i) => i['@_identifierref'] === r['@_identifier']));
  if (!resource) throw new Error('No se encontró un recurso SCO en la organización');
  const launch = cleanHref((resource['@_base'] || '') + (resource['@_href'] || ''));
  if (!files.has(launch)) throw new Error(`No se encontró el archivo de inicio: ${launch}`);
  for (const file of asArray(resource.file)) {
    const referenced = cleanHref((resource['@_base'] || '') + (file['@_href'] || ''));
    if (!files.has(referenced)) throw new Error(`Falta un archivo declarado en el manifiesto: ${referenced}`);
  }
  return { title: text(defaultOrg.title || defaultOrg.item?.title).trim() || 'Paquete SCORM', version: '1.2', launch, scoId: resource['@_identifier'], organizationId: defaultOrg['@_identifier'] };
}

function openZip(file) {
  return new Promise((resolve, reject) => yauzl.open(file, { lazyEntries: true, autoClose: false, validateEntrySizes: true, strictFileNames: true }, (error, zip) => error ? reject(error) : resolve(zip)));
}
function entryStream(zip, entry) {
  return new Promise((resolve, reject) => zip.openReadStream(entry, (error, stream) => error ? reject(error) : resolve(stream)));
}
async function readEntry(zip, entry, limit) {
  const stream = await entryStream(zip, entry);
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) { size += chunk.length; if (size > limit) throw new Error('Archivo interno demasiado grande'); chunks.push(chunk); }
  return Buffer.concat(chunks);
}

async function inspect(file) {
  if (fs.statSync(file).size > MAX_ZIP_BYTES) throw new Error('El ZIP supera el límite configurado');
  const zip = await openZip(file);
  const entries = new Map();
  let total = 0;
  let entryCount = 0;
  try {
    await new Promise((resolve, reject) => {
      zip.on('error', reject);
      zip.on('end', resolve);
      zip.on('entry', (entry) => {
        const name = entry.fileName;
        if (!safePath(name)) return reject(new Error(`Ruta insegura en ZIP: ${name}`));
        if (entry.generalPurposeBitFlag & 1) return reject(new Error('ZIP cifrado no admitido'));
        if (entries.has(name.toLowerCase())) return reject(new Error('El ZIP contiene rutas duplicadas'));
        entryCount += 1;
        if (entryCount > MAX_ENTRIES) return reject(new Error('El ZIP contiene demasiados archivos'));
        total += entry.uncompressedSize;
        if (total > MAX_UNPACKED_BYTES) return reject(new Error('El ZIP descomprimido supera el límite'));
        if (entry.uncompressedSize > MAX_ZIP_BYTES) return reject(new Error(`Archivo interno demasiado grande: ${name}`));
        if (!name.endsWith('/')) entries.set(name.toLowerCase(), entry);
        zip.readEntry();
      });
      zip.readEntry();
    });
    const manifestEntry = entries.get('imsmanifest.xml');
    if (!manifestEntry) throw new Error('Falta imsmanifest.xml en la raíz del ZIP');
    const xml = (await readEntry(zip, manifestEntry, 2 * 1024 * 1024)).toString('utf8');
    const files = new Set([...entries.values()].map((entry) => entry.fileName));
    return { ...parseManifest(xml, files), entries: [...entries.values()].map((entry) => ({ path: entry.fileName, bytes: entry.uncompressedSize })), uncompressedBytes: total, compressedBytes: fs.statSync(file).size };
  } finally { zip.close(); }
}

module.exports = { inspect, parseManifest, openZip, entryStream, safePath, MAX_ZIP_BYTES, MAX_UNPACKED_BYTES };
