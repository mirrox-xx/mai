#!/usr/bin/env node
/**
 * Автоматический валидатор проекта «МАИ《Взлет》».
 * Проверяет:
 *  1. Последовательные уникальные ID (1..N) и отсутствие дубликатов текстов.
 *  2. 100% совпадение scheme / target / targets с data-part="..." в SVG-схемах.
 *  3. Отсутствие запрещённых иностранных моделей самолётов.
 *  4. Отсутствие «перекоса длины» (верный ответ не более чем на 40% длиннее среднего неверного).
 *  5. Наличие папок и памяток images/parts/README.txt и images/questions/README.txt.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');

function loadWindowScript(relPath, sandbox) {
  const full = path.join(ROOT, relPath);
  const code = fs.readFileSync(full, 'utf8');
  vm.runInContext(code, sandbox, { filename: relPath });
}

const sandbox = vm.createContext({ window: {} });
loadWindowScript('data/schemes_1.js', sandbox);
loadWindowScript('data/schemes_2.js', sandbox);
for (let i = 1; i <= 5; i++) {
  loadWindowScript(`data/questions_${i}.js`, sandbox);
}

const schemes = { ...sandbox.window.SCHEMES_PART_1, ...sandbox.window.SCHEMES_PART_2 };
const questions = [
  ...sandbox.window.QUESTIONS_PART_1,
  ...sandbox.window.QUESTIONS_PART_2,
  ...sandbox.window.QUESTIONS_PART_3,
  ...sandbox.window.QUESTIONS_PART_4,
  ...sandbox.window.QUESTIONS_PART_5,
];

let errors = 0;
let warnings = 0;

function err(msg) {
  console.error('[ОШИБКА]', msg);
  errors++;
}
function warn(msg) {
  console.warn('[ПРЕДУПРЕЖДЕНИЕ]', msg);
  warnings++;
}

// 1. Проверка запрещённых иностранных моделей
const FORBIDDEN_PATTERNS = [
  /\bF-?14\b/i, /\bF-?15\b/i, /\bF-?16\b/i, /\bF-?18\b/i, /\bF\/A-18\b/i,
  /\bF-?22\b/i, /\bF-?35\b/i, /\bF-?104\b/i, /\bF-?117\b/i, /\bA-?10\b/i,
  /\bB-?2\b/i, /\bB-?52\b/i, /\bSR-?71\b/i, /\bU-?2\b/i, /\bRQ-?4\b/i, /\bMQ-?9\b/i,
  /\bP-?8\b/i, /\bC-?17\b/i, /\bC-?130\b/i, /\bE-?2\b/i, /\bE-?3\b/i, /\bKC-?135\b/i,
  /\bMirage\b/i, /\bRafale\b/i, /\bGripen\b/i, /\bEurofighter\b/i, /\bTornado\b/i,
  /\bHarrier\b/i, /\bBoeing\b/i, /\bAirbus\b/i, /\bConcorde\b/i, /\bComet\b/i,
  /\bA320\b/i, /\bA350\b/i, /\bA380\b/i, /\bB737\b/i, /\bB747\b/i, /\bB777\b/i, /\bB787\b/i,
  /\bATR-?72\b/i, /\bDash\s?8\b/i, /\bBonanza\b/i, /\bPiaggio\b/i, /\bGrowler\b/i,
  /\bMartin-Baker\b/i
];

function checkForbidden(text, label) {
  for (const rx of FORBIDDEN_PATTERNS) {
    if (rx.test(text)) {
      err(`Обнаружено упоминание иностранного самолёта (${rx}) в ${label}`);
    }
  }
}

// 2. Проверка схем
for (const [sid, s] of Object.entries(schemes)) {
  checkForbidden(JSON.stringify(s), `схеме ${sid}`);
  for (const partId of Object.keys(s.zones || {})) {
    if (!s.svg.includes(`data-part="${partId}"`)) {
      err(`В схеме ${sid} зона "${partId}" отсутствует в SVG (data-part="${partId}")`);
    }
  }
}

// 3. Проверка вопросов
const seenTexts = new Set();
let graphicCount = 0;
let civilCount = 0;
let multiCount = 0;

questions.forEach((q, idx) => {
  const expectedId = idx + 1;
  if (q.id !== expectedId) {
    err(`Нарушена последовательность ID: ожидалось ${expectedId}, получено ${q.id}`);
  }
  const normText = q.question.trim().toLowerCase();
  if (seenTexts.has(normText)) {
    err(`Дубликат текста вопроса ID #${q.id}: "${q.question}"`);
  }
  seenTexts.add(normText);

  if (!q.explanation || q.explanation.trim().length < 15) {
    err(`Отсутствует или слишком короткое пояснение у вопроса #${q.id}`);
  }

  checkForbidden(JSON.stringify(q), `вопросе #${q.id}`);

  if (q.topic === 'civil' || q.topic === 'civil_advanced') civilCount++;
  if (q.type === 'multi_choice' || q.type === 'multi_hotspot') multiCount++;

  if (q.type === 'click_zone' || q.type === 'identify_zone') {
    graphicCount++;
    const s = schemes[q.scheme];
    if (!s) {
      err(`Вопрос #${q.id}: неизвестная схема "${q.scheme}"`);
    } else if (!s.zones[q.target] || !s.svg.includes(`data-part="${q.target}"`)) {
      err(`Вопрос #${q.id}: зона "${q.target}" отсутствует в схеме "${q.scheme}"`);
    }
  }

  if (q.type === 'multi_hotspot') {
    graphicCount++;
    const s = schemes[q.scheme];
    if (!s) {
      err(`Вопрос #${q.id}: неизвестная схема "${q.scheme}"`);
    } else if (!Array.isArray(q.targets) || q.targets.length < 2) {
      err(`Вопрос #${q.id}: multi_hotspot должен содержать минимум 2 зоны`);
    } else {
      for (const t of q.targets) {
        if (!s.zones[t] || !s.svg.includes(`data-part="${t}"`)) {
          err(`Вопрос #${q.id}: зона "${t}" отсутствует в схеме "${q.scheme}"`);
        }
      }
    }
  }

  if (q.type === 'text' || q.type === 'identify_zone') {
    if (!Array.isArray(q.options) || q.options.length !== 4) {
      err(`Вопрос #${q.id}: должно быть ровно 4 варианта ответа`);
    } else {
      const correctLen = q.options[q.correctIndex].length;
      const wrongLens = q.options.filter((_, i) => i !== q.correctIndex).map((o) => o.length);
      const avgWrong = wrongLens.reduce((a, b) => a + b, 0) / wrongLens.length;
      if (correctLen > avgWrong * 1.40) {
        warn(`Перекос длины в #${q.id}: верный (${correctLen} симв.) длиннее среднего неверного (${avgWrong.toFixed(1)} симв.) на ${Math.round((correctLen / avgWrong - 1) * 100)}%`);
      }
    }
  }

  if (q.type === 'multi_choice') {
    if (!Array.isArray(q.options) || q.options.length !== 4 || !Array.isArray(q.correctIndices) || q.correctIndices.length < 2) {
      err(`Вопрос #${q.id}: некорректный multi_choice`);
    } else {
      const cSet = new Set(q.correctIndices);
      const corrAvg = q.options.filter((_, i) => cSet.has(i)).reduce((s, o) => s + o.length, 0) / cSet.size;
      const wrongOpts = q.options.filter((_, i) => !cSet.has(i));
      const wrongAvg = wrongOpts.reduce((s, o) => s + o.length, 0) / wrongOpts.length;
      if (corrAvg > wrongAvg * 1.40) {
        warn(`Перекос длины в multi_choice #${q.id}: верные (${corrAvg.toFixed(1)}) длиннее неверных (${wrongAvg.toFixed(1)})`);
      }
    }
  }
});

// 4. Проверка папок фото
for (const rel of ['images/parts/README.txt', 'images/questions/README.txt']) {
  if (!fs.existsSync(path.join(ROOT, rel))) {
    err(`Отсутствует обязательный файл: ${rel}`);
  }
}

const total = questions.length;
console.log('====================================================');
console.log(`Проект: МАИ《Взлет》`);
console.log(`Схем SVG: ${Object.keys(schemes).length} (всего зон: ${Object.values(schemes).reduce((a, s) => a + Object.keys(s.zones).length, 0)})`);
console.log(`Всего вопросов: ${total} (ID 1..${total})`);
console.log(`Интерактивных со схемами: ${graphicCount}/${total} (${(graphicCount / total * 100).toFixed(1)}%)`);
console.log(`С множественным выбором: ${multiCount}`);
console.log(`Военная авиация и общие основы: ${total - civilCount}/${total} (${((total - civilCount) / total * 100).toFixed(1)}%)`);
console.log(`Гражданская авиация: ${civilCount}/${total} (${(civilCount / total * 100).toFixed(1)}%)`);
console.log(`Ошибок: ${errors} | Предупреждений: ${warnings}`);
console.log('====================================================');

if (errors > 0 || warnings > 0) {
  process.exit(1);
}
