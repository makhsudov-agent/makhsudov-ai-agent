'use strict';
/* Scrcpy H.264 konfiguratsiyalarini WebCodecs uchun normalizatsiya qilish. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.AndroidH264 = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  function hex(value) { return Number(value).toString(16).padStart(2, '0'); }
  function bytes(value) {
    if (value instanceof Uint8Array) return value;
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    if (Array.isArray(value)) return Uint8Array.from(value);
    return new Uint8Array(0);
  }
  function codecFromSps(sps) {
    return sps && sps.length >= 4 ? `avc1.${hex(sps[1])}${hex(sps[2])}${hex(sps[3])}` : 'avc1.42001f';
  }
  function codecFromAvcC(data) {
    return data && data.length >= 4 && data[0] === 1 ? `avc1.${hex(data[1])}${hex(data[2])}${hex(data[3])}` : codecFromSps(data);
  }
  function codec(value) {
    const data = bytes(value);
    if (data[0] === 1 && data.length >= 4) return codecFromAvcC(data);
    const sps = annexBNalu(data).find((unit) => (unit[0] & 0x1f) === 7);
    return codecFromSps(sps);
  }
  /** Annex-B start code’lari bo‘yicha NAL bloklarini ajratadi. */
  function annexBNalu(data) {
    const b = bytes(data), starts = [];
    for (let i = 0; i + 3 < b.length;) {
      if (b[i] === 0 && b[i + 1] === 0 && b[i + 2] === 0 && b[i + 3] === 1) { starts.push({ at: i, prefix: 4 }); i += 4; }
      else if (b[i] === 0 && b[i + 1] === 0 && b[i + 2] === 1) { starts.push({ at: i, prefix: 3 }); i += 3; }
      else i++;
    }
    return starts.map((start, index) => {
      const from = start.at + start.prefix, to = index + 1 < starts.length ? starts[index + 1].at : b.length;
      return b.slice(from, to);
    }).filter((unit) => unit.length > 0);
  }
  function write16(target, at, value) { target[at] = (value >>> 8) & 0xff; target[at + 1] = value & 0xff; }
  function write32(target, at, value) {
    target[at] = (value >>> 24) & 0xff; target[at + 1] = (value >>> 16) & 0xff;
    target[at + 2] = (value >>> 8) & 0xff; target[at + 3] = value & 0xff;
  }
  /** Annex-B paketini avcC description bilan ishlatish uchun AVCC formatga aylantiradi. */
  function annexBToAvcc(value) {
    const data = bytes(value), units = annexBNalu(data);
    if (!units.length) return data;
    const output = new Uint8Array(units.reduce((sum, unit) => sum + 4 + unit.length, 0));
    let at = 0;
    for (const unit of units) { write32(output, at, unit.length); at += 4; output.set(unit, at); at += unit.length; }
    return output;
  }
  /**
   * avcC kirsa o‘zgarishsiz qaytaradi. Scrcpy’ning Annex-B SPS/PPS konfiguratsiyasidan
   * to‘g‘ri avcC description va avc1 codec_string yasaydi.
   */
  function normalizeConfig(value) {
    const data = bytes(value);
    if (data[0] === 1 && data.length >= 7) return { description: data, codec: codecFromAvcC(data) };
    const units = annexBNalu(data);
    const spsList = units.filter((unit) => (unit[0] & 0x1f) === 7 && unit.length >= 4);
    const ppsList = units.filter((unit) => (unit[0] & 0x1f) === 8);
    const sps = spsList[0];
    if (!sps) return { description: undefined, codec: codecFromSps(sps) };
    const spsBytes = spsList.reduce((sum, unit) => sum + 2 + unit.length, 0);
    const ppsBytes = ppsList.reduce((sum, unit) => sum + 2 + unit.length, 0);
    const description = new Uint8Array(6 + spsBytes + 1 + ppsBytes);
    let at = 0;
    description[at++] = 1; description[at++] = sps[1]; description[at++] = sps[2]; description[at++] = sps[3];
    description[at++] = 0xff; // 4-byte NAL uzunligi
    description[at++] = 0xe0 | spsList.length;
    for (const unit of spsList) { write16(description, at, unit.length); at += 2; description.set(unit, at); at += unit.length; }
    description[at++] = ppsList.length;
    for (const unit of ppsList) { write16(description, at, unit.length); at += 2; description.set(unit, at); at += unit.length; }
    return { description, codec: codecFromSps(sps) };
  }
  return { normalizeConfig, codec, annexBNalu, annexBToAvcc };
});
