const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const fontkit = require('@pdf-lib/fontkit');
const AppError = require('../utils/AppError');

const DEFAULT_LAYOUT = require('../config/certificate-layout.json');
const INSTITUTIONAL_IMAGE = '/assets/certificates/techcenter-institutional.png';
const IMAGE_FILE = path.resolve(__dirname, '../../frontend-gas', INSTITUTIONAL_IMAGE.slice(1));
const FONT_DIR = path.resolve(__dirname, '../../frontend-gas/assets/fonts');
const PAGE_WIDTH = 841.89;
const PAGE_HEIGHT = 595.28;
const FIELD_KEYS = Object.keys(DEFAULT_LAYOUT);
const FONT_FAMILIES = new Set(['Montserrat', 'Helvetica', 'TimesRoman', 'Courier']);

function normalizeLayout(value) {
  const supplied = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const result = {};
  for (const key of FIELD_KEYS) {
    const fallback = DEFAULT_LAYOUT[key];
    const input = supplied[key] && typeof supplied[key] === 'object' ? supplied[key] : {};
    const item = { ...fallback };
    for (const dimension of ['x', 'y', 'w', 'h']) {
      if (input[dimension] !== undefined) item[dimension] = Number(input[dimension]);
      if (!Number.isFinite(item[dimension]) || item[dimension] < 0 || item[dimension] > 1) throw new AppError(`Posición inválida: ${key}`, 400);
    }
    if (item.w < .02 || item.h < .015 || item.x + item.w > 1.0001 || item.y + item.h > 1.0001) throw new AppError(`El campo ${key} sale del certificado`, 400);
    if (key !== 'signature') {
      for (const property of ['size', 'minSize']) {
        if (input[property] !== undefined) item[property] = Number(input[property]);
      }
      if (!Number.isFinite(item.size) || !Number.isFinite(item.minSize) || item.minSize < 10 || item.size > 90 || item.size < item.minSize) throw new AppError(`Tamaño de fuente inválido: ${key}`, 400);
      if (input.font !== undefined) item.font = String(input.font);
      if (!FONT_FAMILIES.has(item.font)) throw new AppError(`Tipografía no permitida: ${key}`, 400);
      if (input.weight !== undefined) item.weight = Number(input.weight);
      if (![400, 500, 600, 700].includes(item.weight)) throw new AppError(`Grosor de fuente inválido: ${key}`, 400);
      if (input.align !== undefined) item.align = String(input.align);
      if (!['left', 'center', 'right'].includes(item.align)) throw new AppError(`Alineación inválida: ${key}`, 400);
      if (input.color !== undefined) item.color = String(input.color);
      if (!/^#[0-9a-f]{6}$/i.test(item.color)) throw new AppError(`Color inválido: ${key}`, 400);
      if (input.lineHeight !== undefined) item.lineHeight = Number(input.lineHeight);
      if (!Number.isFinite(item.lineHeight) || item.lineHeight < 1 || item.lineHeight > 1.8) throw new AppError(`Interlineado inválido: ${key}`, 400);
    }
    result[key] = item;
  }
  return result;
}

function layoutLines(font, text, width, height, preferredSize, minimumSize, lineHeight) {
  const words = String(text || '').trim().split(/\s+/u).filter(Boolean);
  if (!words.length) return { lines: [], size: preferredSize };
  for (let size = preferredSize; size >= minimumSize - .01; size -= .5) {
    const lines = [];
    for (const word of words) {
      const last = lines.length - 1;
      const candidate = last >= 0 ? lines[last] + ' ' + word : word;
      if (font.widthOfTextAtSize(candidate, size) <= width) {
        if (last < 0) lines.push(word); else lines[last] = candidate;
      } else {
        lines.push(word);
      }
    }
    if (lines.length <= 2 && lines.every(line => font.widthOfTextAtSize(line, size) <= width) && lines.length * size * lineHeight <= height * 1.12) return { lines, size };
  }
  throw new AppError('El texto no cabe en el área asignada; amplía el campo o reduce su tamaño mínimo.', 422);
}

async function embedFont(pdf, family, weight) {
  if (family === 'Montserrat') {
    const file = weight >= 600 ? 'Montserrat-SemiBold.ttf' : weight >= 500 ? 'Montserrat-Medium.ttf' : 'Montserrat-Regular.ttf';
    return pdf.embedFont(fs.readFileSync(path.join(FONT_DIR, file)), { subset: true });
  }
  const bold = weight >= 600;
  const names = {
    Helvetica: bold ? StandardFonts.HelveticaBold : StandardFonts.Helvetica,
    TimesRoman: bold ? StandardFonts.TimesRomanBold : StandardFonts.TimesRoman,
    Courier: bold ? StandardFonts.CourierBold : StandardFonts.Courier,
  };
  return pdf.embedFont(names[family]);
}

function drawField(page, font, box, text) {
  if (!text) return;
  const x = box.x * PAGE_WIDTH;
  const width = box.w * PAGE_WIDTH;
  const height = box.h * PAGE_HEIGHT;
  const scale = PAGE_WIDTH / 1491;
  const { lines, size } = layoutLines(font, text, width, height, box.size * scale, box.minSize * scale, box.lineHeight);
  const color = rgb(...[1, 3, 5].map(start => parseInt(box.color.slice(start, start + 2), 16) / 255));
  const totalHeight = lines.length * size * box.lineHeight;
  const top = PAGE_HEIGHT * (1 - box.y) - (height - totalHeight) / 2;
  lines.forEach((line, index) => {
    const lineWidth = font.widthOfTextAtSize(line, size);
    const lineX = box.align === 'left' ? x : box.align === 'right' ? x + width - lineWidth : x + (width - lineWidth) / 2;
    page.drawText(line, { x: lineX, y: top - size * (index + .88) * box.lineHeight, size, font, color });
  });
}

async function renderCertificatePdf({ imageBytes, imageMime = 'image/png', signatureBytes, fields, layout, sample = false }) {
  const normalized = normalizeLayout(layout);
  const metadata = await sharp(imageBytes).metadata();
  if (!metadata.width || !metadata.height || Math.abs(metadata.width / metadata.height - PAGE_WIDTH / PAGE_HEIGHT) > .025) {
    throw new AppError('La plantilla debe tener proporción A4 horizontal para evitar recortes o deformación.', 422);
  }
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  const background = imageMime === 'image/jpeg' ? await pdf.embedJpg(imageBytes) : await pdf.embedPng(imageBytes);
  const fitted = background.scale(Math.max(PAGE_WIDTH / background.width, PAGE_HEIGHT / background.height));
  page.drawImage(background, { x: (PAGE_WIDTH - fitted.width) / 2, y: (PAGE_HEIGHT - fitted.height) / 2, width: fitted.width, height: fitted.height });
  const fonts = new Map();
  for (const key of FIELD_KEYS) {
    const value = fields[key];
    if (!value || key === 'signature') continue;
    const box = normalized[key];
    const fontKey = box.font + ':' + box.weight;
    if (!fonts.has(fontKey)) fonts.set(fontKey, await embedFont(pdf, box.font, box.weight));
    drawField(page, fonts.get(fontKey), box, String(value));
  }
  if (signatureBytes) {
    const signature = await pdf.embedPng(signatureBytes);
    const box = normalized.signature;
    const area = { x: box.x * PAGE_WIDTH, y: (1 - box.y - box.h) * PAGE_HEIGHT, w: box.w * PAGE_WIDTH, h: box.h * PAGE_HEIGHT };
    const fittedSignature = signature.scaleToFit(area.w, area.h);
    page.drawImage(signature, { x: area.x + (area.w - fittedSignature.width) / 2, y: area.y + (area.h - fittedSignature.height) / 2, width: fittedSignature.width, height: fittedSignature.height });
  }
  if (sample) {
    const font = await embedFont(pdf, 'Montserrat', 600);
    page.drawText('MUESTRA · SIN VALIDEZ ACADÉMICA', { x: 500, y: 75, size: 10, font, color: rgb(.65, .18, .05), opacity: .85 });
  }
  pdf.setTitle(sample ? 'Muestra de certificado Techcenter+' : 'Certificado de finalización Techcenter+');
  return Buffer.from(await pdf.save());
}

module.exports = { DEFAULT_LAYOUT, INSTITUTIONAL_IMAGE, IMAGE_FILE, normalizeLayout, layoutLines, renderCertificatePdf };
