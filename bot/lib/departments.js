'use strict';
/**
 * AI bo'limlar tizimi — agentlarning texnik kaliti va ularning mas'uliyat sohalari
 * bir joyda saqlanadi. Bu modul pure: AI dvigatel, fayllar yoki Telegramga tegmaydi.
 *
 * `department` — ishning asosiy bo'limi; `departments` — ishda qatnashgan bo'limlar.
 * Agent kaliti o'zgarmaydi, shuning uchun eski sozlamalar va zanjir ishdan chiqmaydi.
 */

const DEPARTMENTS = {
  core: {
    id: 'core', name: 'AI yadrosi', icon: '🧠', agents: ['jarvis'],
    description: 'Jamoa strategiyasi, xotira va avtonom nazorat.',
    acceptance: 'Maqsad, cheklovlar va verification gate aniq; xotira va xavfsizlik qoidalariga amal qilingan.',
  },
  management: {
    id: 'management', name: 'Boshqaruv bo’limi', icon: '👔', agents: ['kibriddin'],
    description: 'Vazifani rejalashtirish, bo’limlar o’rtasida muvofiqlashtirish va yakuniy hisobot.',
    acceptance: 'Har bir bo’limning natijasini tekshirilgan; bajarilmagan yoki tekshirilmagan qism ochiq aytilgan.',
  },
  reception: {
    id: 'reception', name: 'Qabulxona bo’limi', icon: '💁‍♀️', agents: ['reception'],
    description: 'Tezkor aloqa, so’rovni klassifikatsiya qilish va kerakli bo’limga yo’naltirish.',
    acceptance: 'So’rov qisqa va aniq yo’naltirilgan; kerak bo’lmasa ortiqcha agent chaqirilmagan.',
  },
  architecture: {
    id: 'architecture', name: 'Arxitektura bo’limi', icon: '📝', agents: ['peter'],
    description: 'Texnik talablar, SPEC, API dizayni va qabul mezonlari.',
    acceptance: 'SPEC da maqsad, funksiyalar, edge cases va acceptance criteria Jackson uchun yetarli.',
  },
  design: {
    id: 'design', name: 'Dizayn bo’limi', icon: '🎨', agents: ['mark'],
    description: 'UI/UX, vizual tizim, dizayn tokenlari va interfeys maketi.',
    acceptance: 'Dizayn tokenlari va responsive holatlar aniq; generic yoki buzilgan interfeys yo’q.',
  },
  engineering: {
    id: 'engineering', name: 'Muhendislik bo’limi', icon: '💻', agents: ['jackson'],
    description: 'Frontend, backend, skriptlar, fayllar va integratsiyalarni bajarish.',
    acceptance: 'Kod ishga tushirilgan; so’ralgan amal bajarilgan; TODO/placeholder va soxta natija yo’q.',
  },
  quality: {
    id: 'quality', name: 'Sifat va xavfsizlik bo’limi', icon: '🧪', agents: ['tester'],
    description: 'Mustaqil test, edge-case, OWASP va VERDICT nazorati.',
    acceptance: 'Test natijasi real ko’rilgan; FAIL bo’lsa aniq sabab va tuzatish taklif qilingan.',
  },
  media: {
    id: 'media', name: 'Media va taqdimot bo’limi', icon: '📊', agents: ['abbos-marketing'],
    description: 'Taqdimot, pitch-deck, media materiallari va kommunikatsiya strategiyasi.',
    acceptance: 'Fayl ochiladi va to’g’ri ko’rinsin; matn, raqam va call-to-action aniq.',
  },
  cognitive: {
    id: 'cognitive', name: 'Kognitiv tahlil bo’limi', icon: '⚡', agents: ['gemini'],
    description: 'Chuqur tahlil, arxitektura audit, optimizatsiya va ikkinchi ekspert fikri.',
    acceptance: 'Xulosa birinchi qatorda; fakt va taxmin ajralgan; manba bo’lmagan raqam o’ylab topilmagan.',
  },
  account: {
    id: 'account', name: 'Hisob va avtomatika bo’limi', icon: '📱', agents: ['akkaunt'], external: true,
    description: 'Agent Telegram hisobi, xabarlar, qo’ng’iroqlar va xavfsiz avtomatika.',
    acceptance: 'Faqat ruxsat berilgan hisob amali bajarilgan; yubormasdan oldin zarur tasdiq qilingan.',
  },
};

const ORDER = ['core', 'management', 'reception', 'architecture', 'design', 'engineering', 'quality', 'media', 'cognitive', 'account'];
const BY_AGENT = Object.fromEntries(ORDER.flatMap((id) => DEPARTMENTS[id].agents.map((agent) => [agent, id])));

// Ish turi bo'yicha standart asosiy bo'lim. Explicit target bu tartibni bekor qiladi.
const KIND_LEAD = {
  kod: 'engineering',
  media: 'engineering',
  hujjat: 'engineering',
  tahlil: 'cognitive',
  kompyuter: 'engineering',
  hisob: 'account',
  umumiy: 'management',
};

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

function getDepartment(id) {
  const key = String(id || '');
  return hasOwn(DEPARTMENTS, key) ? DEPARTMENTS[key] : null;
}

function departmentForAgent(agentKey) {
  const key = String(agentKey || '');
  const id = hasOwn(BY_AGENT, key) ? BY_AGENT[key] : null;
  return id ? getDepartment(id) : null;
}

function listDepartments({ includeExternal = true } = {}) {
  return ORDER.map((id) => DEPARTMENTS[id])
    .filter((d) => includeExternal || !d.external)
    .map((d) => ({ ...d, agents: d.agents.slice() }));
}

/** Agent kaliti yoki bo'lim IDsi bo'yicha whitelisted targetni aniqlaydi. */
function resolveDepartmentTarget(target) {
  const value = String(target || '').trim();
  if (!value || value === 'all') return null;
  const department = getDepartment(value);
  if (department) {
    return { department: department.id, agent: department.agents[0] || null };
  }
  const d = departmentForAgent(value);
  return d ? { department: d.id, agent: value } : null;
}

/**
 * Vazifa rejasi va explicit target alapján bo'lim marshrutini hisoblaydi.
 * `team` o'zgartirilmaydi: existing workflowning token/quality qarorlari saqlanadi.
 */
function routeForTask({ kind = 'umumiy', team = [], presentation = false, target = '' } = {}) {
  const requested = resolveDepartmentTarget(target);
  let leadId = requested?.department;
  if (!leadId && presentation) leadId = 'media';
  if (!leadId && kind === 'hisob') leadId = 'account';
  if (!leadId) leadId = hasOwn(KIND_LEAD, kind) ? KIND_LEAD[kind] : 'management';
  const lead = getDepartment(leadId) || getDepartment('management');
  const ids = new Set([lead.id]);
  for (const agentKey of Array.isArray(team) ? team : []) {
    const d = departmentForAgent(agentKey);
    if (d) ids.add(d.id);
  }
  const departments = [...ids];
  return {
    department: lead.id,
    departmentName: lead.name,
    departments,
    departmentAgents: Object.fromEntries(departments.map((id) => [id, getDepartment(id).agents.slice()])),
  };
}

/** Faqat bir nechta bo'lim qatnashgan ishlarga qo'shiladigan ixcham prompt. */
function departmentPrompt(route) {
  if (!route || !Array.isArray(route.departments) || route.departments.length < 2) return '';
  const names = route.departments.map((id) => getDepartment(id)?.name).filter(Boolean);
  const lead = getDepartment(route.department);
  return [
    `AI BO'LIMLARI: ${names.join(' → ')}.`,
    `Asosiy bo'lim: ${lead?.name || route.departmentName || 'Boshqaruv bo’limi'}. ${lead?.acceptance || ''}`,
    'Bo\'limlar o\'z natijalari va qabul mezonlari bilan qaytadi; keyingisi oldingi contextni saqlaydi, xatoni takrorlamaydi.',
  ].join('\n');
}

module.exports = {
  DEPARTMENTS,
  ORDER,
  getDepartment,
  departmentForAgent,
  listDepartments,
  resolveDepartmentTarget,
  routeForTask,
  departmentPrompt,
};
