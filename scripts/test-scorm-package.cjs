const assert = require('node:assert/strict');
const { parseManifest, safePath } = require('../src/scorm/package');

const manifest = (resources = '<resource identifier="sco" adlcp:scormtype="sco" href="genially.html"><file href="genially.html" /></resource>') => `<?xml version="1.0"?><manifest xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2"><metadata><schema>ADL SCORM</schema><schemaversion>1.2</schemaversion></metadata><organizations default="org"><organization identifier="org"><title>Scape room Movistar Portabilidad</title><item identifier="item" identifierref="sco" /></organization></organizations><resources>${resources}</resources></manifest>`;
const files = new Set(['genially.html']);
assert.deepEqual(parseManifest(manifest(), files), { title: 'Scape room Movistar Portabilidad', version: '1.2', launch: 'genially.html', scoId: 'sco', organizationId: 'org' });
for (const name of ['../escape.html', '/absolute.html', 'a/../../escape', 'C:/drive.html', 'x\\y.html', 'x%2fy.html']) assert.equal(safePath(name), false);
assert.equal(safePath('images/asset.png'), true);
assert.throws(() => parseManifest('<!DOCTYPE manifest [<!ENTITY x SYSTEM "file:///etc/passwd">]>' + manifest(), files), /entidades XML/);
assert.throws(() => parseManifest(manifest().replace('<schemaversion>1.2</schemaversion>', '<schemaversion>2004</schemaversion>'), files), /SCORM 1.2/);
assert.throws(() => parseManifest(manifest(), new Set()), /archivo de inicio/);
assert.throws(() => parseManifest(manifest() .replace('<resources>', '<resources><resource identifier="other" adlcp:scormtype="sco" href="other.html" />'), files), /varios SCO/);
console.log('PASS SCORM manifest validation, single-SCO guard and unsafe ZIP paths');
