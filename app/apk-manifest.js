'use strict';

const MAX_MANIFEST_BYTES = 8 * 1024 * 1024;
const MAX_XML_NODES = 10000;
const NO_INDEX = 0xffffffff;

class ManifestError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ManifestError';
    this.code = code;
  }
}

function fail(code, message) { throw new ManifestError(code, message); }
function need(buffer, offset, length, label = 'XML') {
  if (!Number.isInteger(offset) || !Number.isInteger(length) || offset < 0 || length < 0 || offset + length > buffer.length) fail('DAMAGED_MANIFEST', `${label} tuzilmasi buzilgan.`);
}
function u16(buffer, offset) { need(buffer, offset, 2); return buffer.readUInt16LE(offset); }
function u32(buffer, offset) { need(buffer, offset, 4); return buffer.readUInt32LE(offset); }
function i32(buffer, offset) { need(buffer, offset, 4); return buffer.readInt32LE(offset); }
function str(buffer, index, strings, label = 'string') {
  if (index === NO_INDEX) return null;
  if (!Number.isInteger(index) || index < 0 || index >= strings.length) fail('DAMAGED_MANIFEST', `${label} indeksi noto‘g‘ri.`);
  return strings[index];
}

function length8(buffer, offset, end) {
  need(buffer, offset, 1, 'UTF-8 uzunligi');
  const first = buffer[offset];
  if (first & 0x80) {
    need(buffer, offset, 2, 'UTF-8 uzunligi');
    if (offset + 2 > end) fail('DAMAGED_MANIFEST', 'UTF-8 uzunligi kesilgan.');
    return { value: ((first & 0x7f) << 8) | buffer[offset + 1], next: offset + 2 };
  }
  return { value: first, next: offset + 1 };
}

function length16(buffer, offset, end) {
  need(buffer, offset, 2, 'UTF-16 uzunligi');
  if (offset + 2 > end) fail('DAMAGED_MANIFEST', 'UTF-16 uzunligi kesilgan.');
  const first = buffer.readUInt16LE(offset);
  if (first & 0x8000) {
    need(buffer, offset + 2, 2, 'UTF-16 uzunligi');
    if (offset + 4 > end) fail('DAMAGED_MANIFEST', 'UTF-16 uzunligi kesilgan.');
    return { value: ((first & 0x7fff) << 16) | buffer.readUInt16LE(offset + 2), next: offset + 4 };
  }
  return { value: first, next: offset + 2 };
}

function parseStringPool(buffer, start, headerSize, chunkSize) {
  const end = start + chunkSize;
  need(buffer, start, chunkSize, 'String pool');
  if (headerSize < 28 || chunkSize < headerSize) fail('DAMAGED_MANIFEST', 'String pool boshi noto‘g‘ri.');
  const count = u32(buffer, start + 8);
  const flags = u32(buffer, start + 16);
  const stringsStart = u32(buffer, start + 20);
  if (count > 1000000 || count > Math.floor((chunkSize - headerSize) / 4)) fail('DAMAGED_MANIFEST', 'String pool soni juda katta.');
  const offsetsStart = start + headerSize;
  need(buffer, offsetsStart, count * 4, 'String pool indekslari');
  if (offsetsStart + count * 4 > end) fail('DAMAGED_MANIFEST', 'String pool indekslari kesilgan.');
  const utf8 = (flags & 0x00000100) !== 0;
  const strings = [];
  for (let i = 0; i < count; i += 1) {
    const relative = u32(buffer, offsetsStart + i * 4);
    let cursor = start + stringsStart + relative;
    if (cursor < start + stringsStart || cursor >= end) fail('DAMAGED_MANIFEST', 'String pool offseti noto‘g‘ri.');
    if (utf8) {
      const utf16Length = length8(buffer, cursor, end); cursor = utf16Length.next;
      const byteLength = length8(buffer, cursor, end); cursor = byteLength.next;
      need(buffer, cursor, byteLength.value, 'UTF-8 matni');
      if (cursor + byteLength.value > end) fail('DAMAGED_MANIFEST', 'UTF-8 matni kesilgan.');
      strings.push(buffer.subarray(cursor, cursor + byteLength.value).toString('utf8'));
      if (cursor + byteLength.value >= end || buffer[cursor + byteLength.value] !== 0) fail('DAMAGED_MANIFEST', 'UTF-8 matni tugallanmagan.');
      if (utf16Length.value < 0) fail('DAMAGED_MANIFEST', 'Matn uzunligi noto‘g‘ri.');
    } else {
      const length = length16(buffer, cursor, end); cursor = length.next;
      const bytes = length.value * 2;
      need(buffer, cursor, bytes, 'UTF-16 matni');
      if (cursor + bytes + 2 > end) fail('DAMAGED_MANIFEST', 'UTF-16 matni kesilgan.');
      strings.push(buffer.subarray(cursor, cursor + bytes).toString('utf16le'));
      if (buffer.readUInt16LE(cursor + bytes) !== 0) fail('DAMAGED_MANIFEST', 'UTF-16 matni tugallanmagan.');
    }
  }
  return strings;
}

function typedValue(buffer, offset, strings) {
  need(buffer, offset, 8, 'Typed value');
  const dataType = buffer[offset + 3];
  const data = u32(buffer, offset + 4);
  let value;
  switch (dataType) {
    case 0x03: value = str(buffer, data, strings, 'matn qiymati'); break;
    case 0x10: value = i32(buffer, offset + 4); break;
    case 0x11: value = `0x${data.toString(16)}`; break;
    case 0x12: value = data ? 'true' : 'false'; break;
    case 0x01: value = `@0x${data.toString(16).padStart(8, '0')}`; break;
    case 0x02: value = `?0x${data.toString(16).padStart(8, '0')}`; break;
    case 0x00: value = ''; break;
    default: value = String(data);
  }
  return { dataType, data, value };
}

function parseBinaryXml(buffer) {
  need(buffer, 0, 8, 'Binary XML');
  if (u16(buffer, 0) !== 0x0003) fail('DAMAGED_MANIFEST', 'Binary XML boshi noto‘g‘ri.');
  const headerSize = u16(buffer, 2);
  const totalSize = u32(buffer, 4);
  if (headerSize < 8 || totalSize > buffer.length || totalSize < headerSize) fail('DAMAGED_MANIFEST', 'Binary XML hajmi noto‘g‘ri.');
  let strings = [];
  let cursor = headerSize;
  let root = null;
  const stack = [];
  let nodes = 0;
  while (cursor < totalSize) {
    need(buffer, cursor, 8, 'XML chunk');
    const type = u16(buffer, cursor);
    const chunkHeader = u16(buffer, cursor + 2);
    const chunkSize = u32(buffer, cursor + 4);
    if (chunkHeader < 8 || chunkSize < chunkHeader || cursor + chunkSize > totalSize) fail('DAMAGED_MANIFEST', 'XML chunk hajmi noto‘g‘ri.');
    if (type === 0x0001) {
      strings = parseStringPool(buffer, cursor, chunkHeader, chunkSize);
    } else if (type === 0x0102) {
      need(buffer, cursor, 36, 'Start element');
      const name = str(buffer, u32(buffer, cursor + 20), strings, 'element nomi');
      const attributeStart = u16(buffer, cursor + 24);
      const attributeSize = u16(buffer, cursor + 26);
      const attributeCount = u16(buffer, cursor + 28);
      if (!name || attributeSize < 20 || attributeCount > 10000) fail('DAMAGED_MANIFEST', 'Element atributlari noto‘g‘ri.');
      const attributesStart = cursor + 16 + attributeStart;
      need(buffer, attributesStart, attributeCount * attributeSize, 'Atributlar');
      if (attributesStart + attributeCount * attributeSize > cursor + chunkSize) fail('DAMAGED_MANIFEST', 'Atributlar chunkdan tashqarida.');
      const attributes = [];
      for (let i = 0; i < attributeCount; i += 1) {
        const at = attributesStart + i * attributeSize;
        const attrName = str(buffer, u32(buffer, at + 4), strings, 'atribut nomi');
        const rawIndex = u32(buffer, at + 8);
        const rawValue = rawIndex === NO_INDEX ? null : str(buffer, rawIndex, strings, 'atribut matni');
        const typed = typedValue(buffer, at + 12, strings);
        attributes.push({
          name: attrName || '',
          namespace: str(buffer, u32(buffer, at), strings, 'namespace') || '',
          rawValue,
          value: rawValue !== null ? rawValue : typed.value,
          dataType: typed.dataType,
          data: typed.data,
        });
      }
      nodes += 1;
      if (nodes > MAX_XML_NODES) fail('TOO_MANY_XML_NODES', 'Manifest juda katta.');
      const node = { name, attributes, children: [] };
      if (stack.length) stack[stack.length - 1].children.push(node);
      else if (!root) root = node;
      stack.push(node);
    } else if (type === 0x0103) {
      if (!stack.length) fail('DAMAGED_MANIFEST', 'End element mos kelmadi.');
      stack.pop();
    }
    cursor += chunkSize;
  }
  if (cursor !== totalSize || stack.length || !root) fail('DAMAGED_MANIFEST', 'Binary XML tugallanmagan.');
  return root;
}

function decodeEntities(value) {
  return String(value || '').replace(/&(#x[0-9a-f]+|#[0-9]+|amp|lt|gt|quot|apos);/gi, (_, entity) => {
    const e = entity.toLowerCase();
    if (e === 'amp') return '&'; if (e === 'lt') return '<'; if (e === 'gt') return '>'; if (e === 'quot') return '"'; if (e === 'apos') return "'";
    const code = e.startsWith('#x') ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '_';
  });
}

/** A small, non-validating XML reader for APKs that contain plain-text manifests. */
function parsePlainXml(text) {
  if (text.length > MAX_MANIFEST_BYTES || /<!DOCTYPE|<!ENTITY/i.test(text)) fail('UNSAFE_MANIFEST', 'XML DOCTYPE/ENTITY qo‘llab-quvvatlanmaydi.');
  const root = { name: '', attributes: [], children: [] };
  const stack = [root];
  let cursor = 0;
  let nodes = 0;
  while (cursor < text.length) {
    const lt = text.indexOf('<', cursor);
    if (lt < 0) break;
    if (text.startsWith('<!--', lt)) { const end = text.indexOf('-->', lt + 4); if (end < 0) fail('DAMAGED_MANIFEST', 'XML izohi tugallanmagan.'); cursor = end + 3; continue; }
    if (text.startsWith('<?', lt)) { const end = text.indexOf('?>', lt + 2); if (end < 0) fail('DAMAGED_MANIFEST', 'XML deklaratsiyasi tugallanmagan.'); cursor = end + 2; continue; }
    if (text.startsWith('<![CDATA[', lt)) { const end = text.indexOf(']]>', lt + 9); if (end < 0) fail('DAMAGED_MANIFEST', 'CDATA tugallanmagan.'); cursor = end + 3; continue; }
    let quote = null; let end = lt + 1;
    for (; end < text.length; end += 1) {
      const c = text[end];
      if (quote) { if (c === quote) quote = null; }
      else if (c === '"' || c === "'") quote = c;
      else if (c === '>') break;
    }
    if (end >= text.length || quote) fail('DAMAGED_MANIFEST', 'XML tegi tugallanmagan.');
    let tag = text.slice(lt + 1, end).trim(); cursor = end + 1;
    if (!tag || tag.startsWith('!')) continue;
    if (tag.startsWith('/')) {
      const name = tag.slice(1).trim().split(/\s+/)[0];
      if (stack.length < 2 || stack[stack.length - 1].name !== name) fail('DAMAGED_MANIFEST', 'XML yopilish tegi mos kelmadi.');
      stack.pop(); continue;
    }
    const selfClosing = /\/\s*$/.test(tag); if (selfClosing) tag = tag.replace(/\/\s*$/, '').trim();
    const nameMatch = /^([^\s]+)/.exec(tag); if (!nameMatch) fail('DAMAGED_MANIFEST', 'XML teg nomi bo‘sh.');
    const name = nameMatch[1]; const rest = tag.slice(name.length);
    const attributes = []; const attrRe = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g; let match;
    while ((match = attrRe.exec(rest))) attributes.push({ name: match[1], rawValue: decodeEntities(match[2] ?? match[3] ?? ''), value: decodeEntities(match[2] ?? match[3] ?? ''), dataType: 0x03, data: 0 });
    nodes += 1; if (nodes > MAX_XML_NODES) fail('TOO_MANY_XML_NODES', 'Manifest juda katta.');
    const node = { name, attributes, children: [] };
    stack[stack.length - 1].children.push(node);
    if (!selfClosing) stack.push(node);
  }
  if (stack.length !== 1 || root.children.length !== 1) fail('DAMAGED_MANIFEST', 'XML ildiz elementi topilmadi.');
  return root.children[0];
}

function attr(node, name) {
  if (!node) return null;
  return node.attributes.find((a) => a.name === name || a.name.endsWith(`:${name}`)) || null;
}
function attrValue(node, name) { const a = attr(node, name); return a ? a.value : null; }
function child(node, name) { return (node?.children || []).find((n) => n.name === name || n.name.endsWith(`:${name}`)); }
function children(node, name) { return (node?.children || []).filter((n) => n.name === name || n.name.endsWith(`:${name}`)); }
function component(node) {
  return {
    name: attrValue(node, 'name'),
    exported: attrValue(node, 'exported'),
    enabled: attrValue(node, 'enabled'),
    permission: attrValue(node, 'permission'),
    label: attrValue(node, 'label'),
  };
}

function escapeXml(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function treeToXml(node) {
  if (!node) return '';
  const attrs = node.attributes.filter((a) => a.name).map((a) => {
    const namespace = String(a.namespace || '');
    const name = !a.name.includes(':') && namespace.includes('schemas.android.com/apk/res/android') ? `android:${a.name}` : a.name;
    return ` ${name}="${escapeXml(a.value ?? a.rawValue ?? '')}"`;
  }).join('');
  if (!node.children.length) return `<${node.name}${attrs} />`;
  return `<${node.name}${attrs}>${node.children.map(treeToXml).join('')}</${node.name}>`;
}

function manifestFromTree(root, sourceFormat, plainText = '') {
  if (!root || (root.name !== 'manifest' && !root.name.endsWith(':manifest'))) fail('INVALID_MANIFEST', 'AndroidManifest.xml ildiz elementi manifest emas.');
  const packageName = attrValue(root, 'package');
  if (!packageName || !/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)*$/.test(packageName) || packageName.length > 255) fail('INVALID_PACKAGE', 'APK paket nomi noto‘g‘ri yoki bo‘sh.');
  const sdk = child(root, 'uses-sdk');
  const application = child(root, 'application');
  const permissions = [...children(root, 'uses-permission'), ...children(root, 'uses-permission-sdk-23')]
    .map((n) => attrValue(n, 'name')).filter(Boolean);
  const componentGroups = {
    activities: children(application, 'activity').map(component),
    activityAliases: children(application, 'activity-alias').map(component),
    services: children(application, 'service').map(component),
    receivers: children(application, 'receiver').map(component),
    providers: children(application, 'provider').map(component),
  };
  return {
    format: sourceFormat,
    packageName,
    versionCode: attrValue(root, 'versionCode'),
    versionName: attrValue(root, 'versionName'),
    minSdkVersion: attrValue(sdk, 'minSdkVersion'),
    targetSdkVersion: attrValue(sdk, 'targetSdkVersion'),
    permissions: [...new Set(permissions)],
    application: application ? {
      name: attrValue(application, 'name'),
      label: attrValue(application, 'label'),
      icon: attrValue(application, 'icon'),
      roundIcon: attrValue(application, 'roundIcon'),
      theme: attrValue(application, 'theme'),
      debuggable: attrValue(application, 'debuggable'),
      allowBackup: attrValue(application, 'allowBackup'),
    } : null,
    components: componentGroups,
    features: children(root, 'uses-feature').map((n) => ({ name: attrValue(n, 'name'), required: attrValue(n, 'required') })),
    xml: sourceFormat === 'text' ? plainText : treeToXml(root),
  };
}

function parseManifest(buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) fail('DAMAGED_MANIFEST', 'AndroidManifest.xml bo‘sh.');
  if (buffer.length > MAX_MANIFEST_BYTES) fail('MANIFEST_TOO_LARGE', 'AndroidManifest.xml hajmi juda katta.');
  if (buffer.length >= 8 && buffer.readUInt16LE(0) === 0x0003) return manifestFromTree(parseBinaryXml(buffer), 'binary');
  const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
  if (!/^\s*</.test(text)) fail('DAMAGED_MANIFEST', 'AndroidManifest.xml formatini tanishib bo‘lmadi.');
  return manifestFromTree(parsePlainXml(text), 'text', text);
}

module.exports = {
  ManifestError,
  MAX_MANIFEST_BYTES,
  parseManifest,
  parseBinaryXml,
  parsePlainXml,
  manifestFromTree,
  treeToXml,
};
