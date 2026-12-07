#!/usr/bin/env node
/**
 * Сборщик единого автономного файла preview.html из модульной структуры «МАИ《Взлет》».
 * Сохраняет поддержку относительных путей images/parts/* и images/questions/*.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

const css = read('css/styles.css');
const scripts = [
  'data/schemes_1.js',
  'data/schemes_2.js',
  'data/questions_1.js',
  'data/questions_2.js',
  'data/questions_3.js',
  'data/questions_4.js',
  'data/questions_5.js',
  'js/scheme-engine.js',
  'js/app.js',
].map((p) => `// === ${p} ===\n${read(p).replace(/<\/script>/gi, '<\\/script>')}`).join('\n\n');

let html = read('index.html');
html = html.replace(/<link\s+rel="stylesheet"\s+href="css\/styles\.css"\s*\/?>/i, `<style>\n${css}\n</style>`);
html = html.replace(/<!--\s*SCRIPTS_START\s*-->[\s\S]*?<!--\s*SCRIPTS_END\s*-->/i, `<script>\n${scripts}\n</script>`);

const outPath = path.join(ROOT, 'preview.html');
fs.writeFileSync(outPath, html, 'utf8');
console.log(`Собран единый файл preview.html (${fs.statSync(outPath).size.toLocaleString('ru-RU')} байт)`);
