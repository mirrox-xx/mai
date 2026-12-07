#!/usr/bin/env node
/**
 * Лёгкий локальный сервер для аудитории 30–60 ПК — «МАИ《Взлет》».
 * Работает на встроенных модулях Node.js (http, fs, path) БЕЗ npm install.
 *
 * Запуск:
 *   node server.js
 *   PORT=80 node server.js
 *
 * Страница преподавателя:
 *   http://<IP>:3000/admin  (ПИН-код по умолчанию: mai2026)
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';
const ADMIN_PIN = process.env.ADMIN_PIN || 'mai2026';

const RESULTS_DIR = path.join(ROOT, 'results');
const CSV_PATH = path.join(RESULTS_DIR, 'exam_results_main.csv');
const CSV_HEADER = '\uFEFFДата и время;Фамилия Имя Отчество;Курс;Специальность;Верных ответов;Всего вопросов;Процент;Оценка;Затраченное время;Номера вопросов с ошибками\n';

fs.mkdirSync(RESULTS_DIR, { recursive: true });
if (!fs.existsSync(CSV_PATH)) {
  fs.writeFileSync(CSV_PATH, CSV_HEADER, 'utf8');
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
};

// Последовательная очередь записи в главный Excel-файл (исключает гонки при 30–60 ПК)
let writeQueue = Promise.resolve();
function appendCsvRow(line) {
  writeQueue = writeQueue.then(
    () => fs.promises.appendFile(CSV_PATH, line + '\n', 'utf8')
  ).catch((e) => console.error('Ошибка записи CSV:', e));
  return writeQueue;
}

function sanitizeCell(val) {
  return String(val ?? '').replace(/[;\r\n]+/g, ' ').trim();
}

function escapeHtml(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function parseCsvRows() {
  if (!fs.existsSync(CSV_PATH)) return [];
  const raw = fs.readFileSync(CSV_PATH, 'utf8').replace(/^\uFEFF/, '');
  const lines = raw.split(/\r?\n/).filter(Boolean);
  return lines.slice(1).map((line) => line.split(';'));
}

const server = http.createServer((req, res) => {
  const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(parsedUrl.pathname);

  // Проверка доступности сервера
  if (req.method === 'GET' && pathname === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ status: 'ok', app: 'МАИ《Взлет》' }));
    return;
  }

  // Приём результата экзаменационного теста
  if (req.method === 'POST' && pathname === '/api/exam-result') {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 64 * 1024) req.destroy();
    });
    req.on('end', async () => {
      try {
        const d = JSON.parse(body);
        const nowStr = new Date().toLocaleString('ru-RU', { hour12: false });
        const row = [
          nowStr,
          sanitizeCell(d.fio),
          sanitizeCell(d.course),
          sanitizeCell(d.specialty),
          sanitizeCell(d.score),
          sanitizeCell(d.total),
          sanitizeCell(d.percent) + '%',
          sanitizeCell(d.grade),
          sanitizeCell(d.elapsed),
          sanitizeCell(d.mistakeIds || 'Нет'),
        ].join(';');
        await appendCsvRow(row);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ saved: true }));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Некорректные данные' }));
      }
    });
    return;
  }

  // Страница преподавателя /admin (защищена ПИН-кодом)
  if (req.method === 'GET' && pathname === '/admin') {
    const pin = parsedUrl.searchParams.get('pin') || '';
    if (pin !== ADMIN_PIN) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!DOCTYPE html><html lang="ru"><head><meta charset="UTF-8"><title>Вход преподавателя — МАИ《Взлет》</title>
<style>body{font-family:Segoe UI,Arial,sans-serif;background:#0a101d;color:#e6eef8;display:grid;place-items:center;min-height:100vh;margin:0}
form{background:#121b2e;border:1px solid #253451;padding:24px;border-radius:12px;width:320px}
input,button{width:100%;padding:10px;border-radius:8px;margin-top:10px;box-sizing:border-box;font-size:14px}
input{background:#0a101d;color:#fff;border:1px solid #253451}button{background:#0284c7;color:#fff;border:0;font-weight:700;cursor:pointer}</style>
</head><body><form method="GET" action="/admin"><h3 style="margin:0 0 8px">МАИ《Взлет》 — Журнал</h3>
<div style="font-size:13px;color:#93a6c4">Введите ПИН-код преподавателя:</div>
<input type="password" name="pin" placeholder="ПИН-код" autofocus required>
<button type="submit">Открыть журнал</button></form></body></html>`);
      return;
    }
    const rows = parseCsvRows().reverse();
    const trs = rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!DOCTYPE html><html lang="ru"><head><meta charset="UTF-8"><title>Журнал экзаменов — МАИ《Взлет》</title>
<style>body{font-family:Segoe UI,Arial,sans-serif;background:#0a101d;color:#e6eef8;margin:24px}
a.btn{display:inline-block;padding:10px 16px;background:#059669;color:#fff;text-decoration:none;border-radius:8px;font-weight:700;margin-bottom:14px}
table{border-collapse:collapse;width:100%;background:#121b2e}th,td{border:1px solid #253451;padding:8px 10px;text-align:left;font-size:13px}
th{background:#18233a;color:#38bdf8}</style></head><body>
<h2>МАИ《Взлет》 — Главный журнал экзаменов (записей: ${rows.length})</h2>
<a class="btn" href="/admin/download?pin=${encodeURIComponent(pin)}">Скачать главный Excel-файл (exam_results_main.csv)</a>
<table><tr><th>Дата и время</th><th>ФИО</th><th>Курс</th><th>Специальность</th><th>Баллы</th><th>Всего</th><th>%</th><th>Оценка</th><th>Время</th><th>Ошибки (ID)</th></tr>
${trs || '<tr><td colspan="10" style="color:#93a6c4">Пока нет сданных экзаменов.</td></tr>'}</table></body></html>`);
    return;
  }

  // Скачивание главного Excel-файла
  if (req.method === 'GET' && pathname === '/admin/download') {
    const pin = parsedUrl.searchParams.get('pin') || '';
    if (pin !== ADMIN_PIN) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Доступ запрещён');
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="exam_results_main.csv"',
    });
    fs.createReadStream(CSV_PATH).pipe(res);
    return;
  }

  // Раздача статических файлов (index.html, css, js, data, images/*)
  let relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const safePath = path.normalize(path.join(ROOT, relPath));
  if (!safePath.startsWith(ROOT)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.stat(safePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Файл не найден');
      return;
    }
    const ext = path.extname(safePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    fs.createReadStream(safePath).pipe(res);
  });
});

server.listen(PORT, HOST, () => {
  console.log('======================================================');
  console.log(`Сервер «МАИ《Взлет》» запущен: http://0.0.0.0:${PORT}`);
  console.log(`Журнал преподавателя: http://localhost:${PORT}/admin (ПИН: ${ADMIN_PIN})`);
  console.log(`Главный Excel-файл:   ${CSV_PATH}`);
  console.log('======================================================');
});
