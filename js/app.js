/**
 * Основная логика приложения «МАИ《Взлет》».
 * Реализует:
 *  - Интерактивный атлас (15 SVG-схем + наведение на детали с реальными фото из images/parts/)
 *  - Тренировочный тест (40 уникальных вопросов без повторов, навигация «Назад»/«Отложить»/карта 1..40)
 *  - Экзаменационный тест (обязательная регистрация, 40 уникальных вопросов, таймер 40 мин,
 *    шкала 5/4/3/2, отправка в единый Excel-файл server.js или скачивание локального CSV)
 *  - Поддержка 5 форматов: click_zone, identify_zone, text, multi_choice, multi_hotspot
 *  - Режим автора (скрывается при ?student и на экзамене)
 */

const BUILTIN_SCHEMES = {
  ...(window.SCHEMES_PART_1 || {}),
  ...(window.SCHEMES_PART_2 || {}),
};

const ALL_QUESTIONS = [
  ...(window.QUESTIONS_PART_1 || []),
  ...(window.QUESTIONS_PART_2 || []),
  ...(window.QUESTIONS_PART_3 || []),
  ...(window.QUESTIONS_PART_4 || []),
  ...(window.QUESTIONS_PART_5 || []),
];

const TOPIC_NAMES = {
  military_layout: 'Конструкция и компоновка истребителя',
  wings_tail: 'Типы крыльев и оперение',
  mechanization: 'Механизация крыла',
  gear: 'Шасси и посадочные устройства',
  engines_systems: 'Воздухозаборники, двигатели и системы',
  military_types: 'Классификация военных самолётов',
  aero_highspeed: 'Аэродинамика больших скоростей',
  structure_strength: 'Прочность и аэроупругость',
  avionics_hud: 'ИЛС, БРЭО и вооружение',
  systems_survival: 'Системы спасения, ЭДСУ и живучесть',
  tactics_strategic: 'Тактика и стратегическая авиация',
  schools_kb: 'Отечественные КБ',
  emergencies: 'Особые случаи в полёте',
  civil: 'Гражданская авиация',
  civil_advanced: 'Гражданская авиация (углублённо)',
};

const IS_STUDENT_URL = new URLSearchParams(location.search).has('student');
let authorMode = !IS_STUDENT_URL && localStorage.getItem('mai_author_mode') === '1';

const authorCheck = document.getElementById('authorModeCheck');
const authorLabel = document.getElementById('authorModeLabel');
if (IS_STUDENT_URL) {
  authorLabel.style.display = 'none';
} else {
  authorCheck.checked = authorMode;
  authorCheck.addEventListener('change', () => {
    authorMode = authorCheck.checked;
    localStorage.setItem('mai_author_mode', authorMode ? '1' : '0');
    if (trainSession) renderTrainQuestion();
  });
}

document.getElementById('headerStats').textContent =
  `${ALL_QUESTIONS.length} вопросов • ${Object.keys(BUILTIN_SCHEMES).length} интерактивных схем • Отечественная авиация`;

function getAllSchemes() {
  const merged = { ...BUILTIN_SCHEMES };
  try {
    Object.assign(merged, JSON.parse(localStorage.getItem('mai_custom_schemes') || '{}'));
  } catch (e) {}
  return merged;
}

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Гарантированная выборка до N уникальных вопросов без повторов по id
function sampleUniqueQuestions(pool, count) {
  const seen = new Set();
  const uniquePool = pool.filter((q) => {
    if (seen.has(q.id)) return false;
    seen.add(q.id);
    return true;
  });
  return shuffle(uniquePool).slice(0, Math.min(count, uniquePool.length));
}

function prepareQuestionInstance(q) {
  if (q.type === 'click_zone' || q.type === 'multi_hotspot') {
    return { ...q };
  }
  if (q.type === 'multi_choice') {
    const cSet = new Set(q.correctIndices);
    const indexed = q.options.map((text, idx) => ({ text, isCorrect: cSet.has(idx) }));
    const sh = shuffle(indexed);
    return {
      ...q,
      shuffledOptions: sh.map((o) => o.text),
      shuffledCorrectIndices: sh.map((o, i) => (o.isCorrect ? i : -1)).filter((i) => i >= 0),
    };
  }
  const indexed = q.options.map((text, idx) => ({ text, isCorrect: idx === q.correctIndex }));
  const sh = shuffle(indexed);
  return {
    ...q,
    shuffledOptions: sh.map((o) => o.text),
    shuffledCorrectIndex: sh.findIndex((o) => o.isCorrect),
  };
}

// Подсчёт балла за один вопрос (1.0, 0.5 или 0)
function evaluateAnswer(q, userVal, schemes) {
  if (q.type === 'click_zone') {
    const ok = userVal === q.target;
    const s = schemes[q.scheme];
    return {
      score: ok ? 1 : 0,
      isCorrect: ok,
      isPartial: false,
      userLabel: userVal ? (s?.zones[userVal]?.name || userVal) : 'Нет ответа',
      correctLabel: s?.zones[q.target]?.name || q.target,
    };
  }
  if (q.type === 'multi_hotspot') {
    const sel = new Set(userVal || []);
    const corr = new Set(q.targets);
    const s = schemes[q.scheme];
    let right = 0;
    let wrong = 0;
    sel.forEach((p) => { if (corr.has(p)) right++; else wrong++; });
    let score = 0;
    if (right === corr.size && wrong === 0) score = 1;
    else if (wrong === 0 && right >= Math.ceil(corr.size / 2)) score = 0.5;
    return {
      score,
      isCorrect: score === 1,
      isPartial: score === 0.5,
      userLabel: sel.size ? [...sel].map((p) => s?.zones[p]?.name || p).join(', ') : 'Нет ответа',
      correctLabel: q.targets.map((p) => s?.zones[p]?.name || p).join(', '),
    };
  }
  if (q.type === 'multi_choice') {
    const sel = new Set(userVal || []);
    const corr = new Set(q.shuffledCorrectIndices);
    let right = 0;
    let wrong = 0;
    sel.forEach((i) => { if (corr.has(i)) right++; else wrong++; });
    let score = 0;
    if (right === corr.size && wrong === 0) score = 1;
    else if (wrong === 0 && right >= Math.ceil(corr.size / 2)) score = 0.5;
    return {
      score,
      isCorrect: score === 1,
      isPartial: score === 0.5,
      userLabel: sel.size ? [...sel].map((i) => q.shuffledOptions[i]).join('; ') : 'Нет ответа',
      correctLabel: q.shuffledCorrectIndices.map((i) => q.shuffledOptions[i]).join('; '),
    };
  }
  const ok = userVal === q.shuffledCorrectIndex;
  return {
    score: ok ? 1 : 0,
    isCorrect: ok,
    isPartial: false,
    userLabel: userVal != null ? q.shuffledOptions[userVal] : 'Нет ответа',
    correctLabel: q.shuffledOptions[q.shuffledCorrectIndex],
  };
}

// ==================== ВСПЛЫВАЮЩИЕ ФОТО И ЛАЙТБОКС ====================
const hoverPopup = document.getElementById('hoverPopup');
const lightbox = document.getElementById('photoLightbox');
const lightboxImg = document.getElementById('lightboxImg');
const lightboxCap = document.getElementById('lightboxCap');

function openLightbox(url, caption) {
  lightboxImg.src = url;
  lightboxCap.textContent = caption || '';
  lightbox.classList.add('open');
}
lightbox.addEventListener('click', () => lightbox.classList.remove('open'));
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') lightbox.classList.remove('open');
});

function positionHoverPopup(e) {
  const pad = 16;
  const w = hoverPopup.offsetWidth || 260;
  const h = hoverPopup.offsetHeight || 200;
  let x = e.clientX + pad;
  let y = e.clientY + pad;
  if (x + w > window.innerWidth - 10) x = e.clientX - w - pad;
  if (y + h > window.innerHeight - 10) y = window.innerHeight - h - 10;
  hoverPopup.style.left = `${Math.max(8, x)}px`;
  hoverPopup.style.top = `${Math.max(8, y)}px`;
}

function hideHoverPopup() {
  hoverPopup.style.display = 'none';
}

function attachPartPhotoHover(engine, schemeId, infoBarEl, allowLabel) {
  let activeKey = '';
  engine.onZoneHover = (partId, zoneInfo, ev) => {
    const key = `${schemeId}__${partId}`;
    activeKey = key;
    PhotoResolver.getPartPhoto(schemeId, partId).then((url) => {
      if (activeKey !== key) return;
      if (url) {
        hoverPopup.innerHTML = `
          <img src="${url}" alt="Реальное фото">
          ${allowLabel && zoneInfo ? `<div class="pop-cap">${escapeHtml(zoneInfo.name)}</div>` : ''}
          ${authorMode && allowLabel ? `<div class="pop-sub">${escapeHtml(url)}</div>` : ''}
        `;
        hoverPopup.style.display = 'block';
        positionHoverPopup(ev);
        if (infoBarEl) {
          infoBarEl.innerHTML = `<span>Реальное фото найдено: <code>${escapeHtml(url)}</code></span>
            <button type="button" class="btn btn-sm btn-ok" id="openPartLbBtn">Открыть крупно</button>`;
          const b = infoBarEl.querySelector('#openPartLbBtn');
          if (b) b.onclick = () => openLightbox(url, allowLabel ? zoneInfo?.name : 'Реальное фото');
        }
      } else {
        hideHoverPopup();
        if (infoBarEl) {
          if (authorMode && allowLabel) {
            infoBarEl.innerHTML = `<span>Нет фото для «${escapeHtml(zoneInfo?.name || partId)}» — положите файл <code>images/parts/${escapeHtml(key)}.jpg</code></span>`;
          } else {
            infoBarEl.innerHTML = `<span>Наведите на деталь схемы (при наличии файла в <code>images/parts/</code> покажется реальное фото).</span>`;
          }
        }
      }
    });
  };
  engine.onZoneLeave = () => {
    activeKey = '';
    hideHoverPopup();
  };
}

function renderQuestionPhotoBadge(containerEl, qId, isExam) {
  const wrap = document.createElement('span');
  wrap.className = 'photo-badge-wrap';
  containerEl.appendChild(wrap);

  PhotoResolver.getQuestionPhoto(qId).then((url) => {
    if (url) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'photo-btn has-photo';
      btn.textContent = 'Реальное фото';
      btn.addEventListener('mouseenter', (e) => {
        hoverPopup.innerHTML = `<img src="${url}" alt="Фото к вопросу #${qId}"><div class="pop-cap">Кликните для увеличения</div>`;
        hoverPopup.style.display = 'block';
        positionHoverPopup(e);
      });
      btn.addEventListener('mousemove', positionHoverPopup);
      btn.addEventListener('mouseleave', hideHoverPopup);
      btn.addEventListener('click', () => openLightbox(url, `Фото к вопросу #${qId}`));
      wrap.appendChild(btn);
    } else if (!isExam && authorMode) {
      const stub = document.createElement('span');
      stub.className = 'photo-btn no-photo';
      stub.textContent = `Нет фото (#${qId})`;
      stub.title = `#${qId} — положите images/questions/${qId}.jpg`;
      wrap.appendChild(stub);
    }
  });
}

// ==================== НАВИГАЦИЯ ПО ВКЛАДКАМ ====================
document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (examSession && !examSession.finished && btn.dataset.view !== 'exam') {
      if (!confirm('Идёт экзамен! Выйти из вкладки экзамена? (Таймер продолжит идти.)')) return;
    }
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(`view-${btn.dataset.view}`).classList.add('active');
    if (btn.dataset.view === 'atlas') populateAtlasSelect();
  });
});

// ==================== 1. ИНТЕРАКТИВНЫЙ АТЛАС ====================
const atlasEngine = new SchemeEngine(document.getElementById('atlasStage'));
const atlasSelect = document.getElementById('atlasSchemeSelect');
const atlasPhotoBar = document.getElementById('atlasPhotoBar');

function populateAtlasSelect() {
  const schemes = getAllSchemes();
  const prev = atlasSelect.value;
  atlasSelect.innerHTML = '';
  Object.values(schemes).forEach((s) => {
    const opt = document.createElement('option');
    opt.value = s.id;
    opt.textContent = s.title;
    atlasSelect.appendChild(opt);
  });
  if (prev && schemes[prev]) atlasSelect.value = prev;
  renderAtlasScheme(atlasSelect.value);
}

function renderAtlasScheme(schemeId) {
  const schemes = getAllSchemes();
  const scheme = schemes[schemeId];
  if (!scheme) return;

  const zoneEntries = Object.entries(scheme.zones || {});
  document.getElementById('atlasZoneCount').textContent = `Элементов: ${zoneEntries.length}`;
  document.getElementById('atlasSchemeTitle').textContent = scheme.title;
  document.getElementById('atlasSchemeDesc').textContent = scheme.description || '';
  document.getElementById('atlasZoneDetails').innerHTML =
    'Нажмите на любой выделенный узел на схеме или кнопку ниже, чтобы изучить его устройство и применение.';
  atlasPhotoBar.innerHTML = '<span>Наведите на деталь схемы для просмотра реального фото.</span>';

  const chipsEl = document.getElementById('atlasZoneChips');
  chipsEl.innerHTML = '';
  zoneEntries.forEach(([partId, zInfo]) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'zone-chip';
    chip.dataset.part = partId;
    chip.textContent = zInfo.name;
    chip.addEventListener('click', () => {
      atlasEngine.clearStates();
      atlasEngine.highlightPart(partId, 'is-selected');
      showAtlasZoneCard(schemeId, partId, zInfo);
    });
    chipsEl.appendChild(chip);
  });

  atlasEngine.render(scheme, {
    mode: 'atlas',
    onZoneSelect: (partId, zInfo) => showAtlasZoneCard(schemeId, partId, zInfo),
  });
  attachPartPhotoHover(atlasEngine, schemeId, atlasPhotoBar, true);
}

function showAtlasZoneCard(schemeId, partId, zInfo) {
  if (!zInfo) return;
  document.querySelectorAll('#atlasZoneChips .zone-chip').forEach((c) => {
    c.classList.toggle('active', c.dataset.part === partId);
  });
  const detailEl = document.getElementById('atlasZoneDetails');
  detailEl.innerHTML = `
    <h3 style="margin:0 0 8px;color:var(--accent);">${escapeHtml(zInfo.name)}</h3>
    <div id="atlasCardPhotoSlot" style="margin-bottom:8px;"></div>
    <div class="info-block"><b>Назначение и принцип работы</b>${escapeHtml(zInfo.role || '')}</div>
    ${zInfo.military ? `<div class="info-block mil"><b>Военная авиация</b>${escapeHtml(zInfo.military)}</div>` : ''}
    ${zInfo.civil ? `<div class="info-block civ"><b>Гражданская авиация</b>${escapeHtml(zInfo.civil)}</div>` : ''}
  `;
  PhotoResolver.getPartPhoto(schemeId, partId).then((url) => {
    const slot = document.getElementById('atlasCardPhotoSlot');
    if (!slot) return;
    if (url) {
      slot.innerHTML = `<button type="button" class="btn btn-sm btn-ok">Открыть реальное фото детали</button>`;
      slot.querySelector('button').onclick = () => openLightbox(url, zInfo.name);
    } else if (authorMode) {
      slot.innerHTML = `<span class="pill">Файл для фото: <code>images/parts/${escapeHtml(schemeId)}__${escapeHtml(partId)}.jpg</code></span>`;
    }
  });
}

atlasSelect.addEventListener('change', () => renderAtlasScheme(atlasSelect.value));

// ==================== 2. ТРЕНИРОВОЧНЫЙ ТЕСТ (40 УНИКАЛЬНЫХ ВОПРОСОВ) ====================
let trainSession = null;

function startTraining() {
  const topic = document.getElementById('trainTopicSelect').value;
  const fmt = document.getElementById('trainFormatSelect').value;
  let pool = ALL_QUESTIONS.filter((q) => topic === 'all' || q.topic === topic);
  if (fmt === 'graphic') pool = pool.filter((q) => q.type !== 'text' && q.type !== 'multi_choice');
  else if (fmt === 'multi') pool = pool.filter((q) => q.type === 'multi_choice' || q.type === 'multi_hotspot');
  else if (fmt === 'text') pool = pool.filter((q) => q.type === 'text');

  const picked = sampleUniqueQuestions(pool, 40).map(prepareQuestionInstance);
  trainSession = {
    questions: picked,
    index: 0,
    results: new Array(picked.length).fill(null), // { userVal, evalRes }
    deferred: new Set(),
  };
  updateTrainScore();
  renderTrainMap();
  renderTrainQuestion();
}

function updateTrainScore() {
  if (!trainSession) return;
  const answered = trainSession.results.filter(Boolean);
  const sum = answered.reduce((s, r) => s + r.evalRes.score, 0);
  document.getElementById('trainScorePill').textContent = `Баллы: ${sum} / ${answered.length}`;
}

function renderTrainMap() {
  const mapEl = document.getElementById('trainMap');
  mapEl.innerHTML = '';
  trainSession.questions.forEach((_, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'q-dot';
    b.textContent = String(i + 1);
    const res = trainSession.results[i];
    if (i === trainSession.index) b.classList.add('is-current');
    else if (res) b.classList.add(res.evalRes.isCorrect ? 'is-answered' : 'is-wrong-train');
    else if (trainSession.deferred.has(i)) b.classList.add('is-deferred');
    b.onclick = () => {
      trainSession.index = i;
      renderTrainMap();
      renderTrainQuestion();
    };
    mapEl.appendChild(b);
  });
}

function renderTrainQuestion() {
  const card = document.getElementById('trainCard');
  if (!trainSession || !trainSession.questions.length) {
    card.innerHTML = '<p style="color:var(--muted);">По выбранному фильтру нет вопросов.</p>';
    return;
  }
  const idx = trainSession.index;
  const q = trainSession.questions[idx];
  const saved = trainSession.results[idx];
  const schemes = getAllSchemes();

  const typeLabel = {
    click_zone: 'Найди и нажми на схеме',
    identify_zone: 'Определи по выделенной зоне',
    multi_hotspot: 'Выберите несколько зон на схеме',
    multi_choice: 'Выберите все верные варианты',
    text: 'Теоретический вопрос',
  }[q.type];

  card.innerHTML = `
    <div class="q-header">
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;" id="trainBadges">
        <span class="pill accent">Вопрос ${idx + 1} из ${trainSession.questions.length}</span>
        <span class="pill">${escapeHtml(TOPIC_NAMES[q.topic] || q.topic)}</span>
        <span class="pill warn">${typeLabel}</span>
      </div>
    </div>
    <div class="q-text">${escapeHtml(q.question)}</div>
    <div id="trainBody"></div>
    <div id="trainFeedback"></div>
    <div class="nav-controls">
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn" id="trainPrevBtn" ${idx === 0 ? 'disabled' : ''}>← Предыдущий</button>
        <button class="btn btn-warn" id="trainDeferBtn" ${saved ? 'disabled' : ''}>Отложить вопрос</button>
      </div>
      <button class="btn btn-primary" id="trainNextBtn">
        ${idx < trainSession.questions.length - 1 ? 'Следующий →' : 'К первому вопросу'}
      </button>
    </div>
  `;

  renderQuestionPhotoBadge(document.getElementById('trainBadges'), q.id, false);

  document.getElementById('trainPrevBtn').onclick = () => {
    if (trainSession.index > 0) { trainSession.index--; renderTrainMap(); renderTrainQuestion(); }
  };
  document.getElementById('trainDeferBtn').onclick = () => {
    trainSession.deferred.add(idx);
    trainSession.index = (idx + 1) % trainSession.questions.length;
    renderTrainMap();
    renderTrainQuestion();
  };
  document.getElementById('trainNextBtn').onclick = () => {
    trainSession.index = (idx + 1) % trainSession.questions.length;
    renderTrainMap();
    renderTrainQuestion();
  };

  const body = document.getElementById('trainBody');
  const fb = document.getElementById('trainFeedback');

  const showFb = (evalRes) => {
    const cls = evalRes.isCorrect ? '' : (evalRes.isPartial ? 'is-partial' : 'is-wrong');
    const title = evalRes.isCorrect
      ? 'Верно! (+1 балл)'
      : (evalRes.isPartial ? 'Частично верно (+0,5 балла).' : 'Ошибка (0 баллов).');
    fb.innerHTML = `
      <div class="explanation-box ${cls}">
        <strong>${title}</strong>
        <div style="margin-top:4px;font-size:13px;">Верный ответ: <strong>${escapeHtml(evalRes.correctLabel)}</strong></div>
        <div style="margin-top:6px;">${escapeHtml(q.explanation)}</div>
      </div>
    `;
  };

  const commit = (userVal) => {
    const evalRes = evaluateAnswer(q, userVal, schemes);
    trainSession.results[idx] = { userVal, evalRes };
    trainSession.deferred.delete(idx);
    updateTrainScore();
    renderTrainMap();
    showFb(evalRes);
  };

  renderQuestionWidget(body, q, schemes, {
    mode: 'train',
    savedValue: saved ? saved.userVal : null,
    isLocked: Boolean(saved),
    onSubmit: commit,
  });
  if (saved) showFb(saved.evalRes);
}

// Универсальный рендер виджета вопроса для тренировки и экзамена
function renderQuestionWidget(container, q, schemes, opts) {
  const isExam = opts.mode === 'exam';
  const letters = ['А', 'Б', 'В', 'Г'];

  if (q.type === 'click_zone') {
    const stageDiv = document.createElement('div');
    const barDiv = document.createElement('div');
    barDiv.className = 'part-photo-bar';
    container.appendChild(stageDiv);
    if (!isExam) container.appendChild(barDiv);

    const engine = new SchemeEngine(stageDiv);
    const scheme = schemes[q.scheme];
    engine.render(scheme, {
      mode: 'click_zone',
      locked: opts.isLocked,
      onZoneSelect: (partId) => {
        if (opts.isLocked) return;
        if (isExam) {
          engine.clearStates();
          engine.highlightPart(partId, 'is-selected');
          opts.onSubmit(partId);
        } else {
          engine.showSingleFeedback(partId, q.target);
          opts.onSubmit(partId);
        }
      },
    });
    if (!isExam) attachPartPhotoHover(engine, q.scheme, barDiv, false);
    if (opts.savedValue) {
      if (isExam) engine.highlightPart(opts.savedValue, 'is-selected');
      else engine.showSingleFeedback(opts.savedValue, q.target);
    }
    return;
  }

  if (q.type === 'multi_hotspot') {
    const stageDiv = document.createElement('div');
    const barDiv = document.createElement('div');
    barDiv.className = 'part-photo-bar';
    const actionsDiv = document.createElement('div');
    actionsDiv.style.cssText = 'margin-top:10px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;';
    container.appendChild(stageDiv);
    if (!isExam) container.appendChild(barDiv);
    container.appendChild(actionsDiv);

    const selected = new Set(opts.savedValue || []);
    const scheme = schemes[q.scheme];
    const engine = new SchemeEngine(stageDiv);
    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'btn btn-primary btn-sm';
    confirmBtn.textContent = isExam ? 'Сохранить выбранные зоны' : 'Подтвердить выбор';
    const countSpan = document.createElement('span');
    countSpan.className = 'pill accent';

    const syncUI = () => {
      countSpan.textContent = `Выбрано зон: ${selected.size} (нужно: ${q.targets.length})`;
      confirmBtn.disabled = opts.isLocked || selected.size === 0;
    };

    engine.render(scheme, {
      mode: 'multi_hotspot',
      locked: opts.isLocked,
      onZoneSelect: (partId) => {
        if (opts.isLocked) return;
        if (selected.has(partId)) selected.delete(partId);
        else selected.add(partId);
        engine.clearStates();
        selected.forEach((p) => engine.highlightPart(p, 'is-selected'));
        syncUI();
        if (isExam) opts.onSubmit([...selected]);
      },
    });
    if (!isExam) attachPartPhotoHover(engine, q.scheme, barDiv, false);

    if (opts.savedValue && opts.savedValue.length) {
      if (isExam) selected.forEach((p) => engine.highlightPart(p, 'is-selected'));
      else engine.showMultiFeedback(selected, q.targets);
    }
    if (!isExam) {
      confirmBtn.onclick = () => {
        if (opts.isLocked) return;
        opts.isLocked = true;
        engine.showMultiFeedback(selected, q.targets);
        syncUI();
        opts.onSubmit([...selected]);
      };
      actionsDiv.appendChild(confirmBtn);
    }
    actionsDiv.appendChild(countSpan);
    syncUI();
    return;
  }

  if (q.type === 'identify_zone') {
    const wrap = document.createElement('div');
    wrap.className = 'grid-2';
    const leftDiv = document.createElement('div');
    const stageDiv = document.createElement('div');
    const barDiv = document.createElement('div');
    barDiv.className = 'part-photo-bar';
    leftDiv.appendChild(stageDiv);
    if (!isExam) leftDiv.appendChild(barDiv);

    const optsDiv = document.createElement('div');
    optsDiv.className = 'options-list';
    wrap.appendChild(leftDiv);
    wrap.appendChild(optsDiv);
    container.appendChild(wrap);

    const engine = new SchemeEngine(stageDiv);
    engine.render(schemes[q.scheme], { mode: 'identify_zone', highlightPart: q.target });
    if (!isExam) attachPartPhotoHover(engine, q.scheme, barDiv, false);

    const btns = [];
    q.shuffledOptions.forEach((text, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'opt-btn';
      btn.innerHTML = `<span class="opt-letter">${letters[idx]}</span><span>${escapeHtml(text)}</span>`;
      btn.disabled = opts.isLocked;
      btn.onclick = () => {
        if (opts.isLocked) return;
        if (isExam) {
          btns.forEach((b, i) => b.classList.toggle('selected', i === idx));
          opts.onSubmit(idx);
        } else {
          opts.isLocked = true;
          btns.forEach((b, i) => {
            b.disabled = true;
            if (i === q.shuffledCorrectIndex) b.classList.add('correct');
            else if (i === idx) b.classList.add('wrong');
          });
          engine.highlightPart(q.target, idx === q.shuffledCorrectIndex ? 'is-correct' : 'is-wrong');
          opts.onSubmit(idx);
        }
      };
      btns.push(btn);
      optsDiv.appendChild(btn);
    });

    if (opts.savedValue != null) {
      if (isExam) btns[opts.savedValue]?.classList.add('selected');
      else {
        btns.forEach((b, i) => {
          b.disabled = true;
          if (i === q.shuffledCorrectIndex) b.classList.add('correct');
          else if (i === opts.savedValue) b.classList.add('wrong');
        });
      }
    }
    return;
  }

  if (q.type === 'multi_choice') {
    const optsDiv = document.createElement('div');
    optsDiv.className = 'options-list';
    container.appendChild(optsDiv);

    const selected = new Set(opts.savedValue || []);
    const corrSet = new Set(q.shuffledCorrectIndices);
    const btns = [];

    q.shuffledOptions.forEach((text, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'opt-btn';
      btn.innerHTML = `<span class="opt-letter">${selected.has(idx) ? '✓' : letters[idx]}</span><span>${escapeHtml(text)}</span>`;
      btn.disabled = opts.isLocked;
      btn.onclick = () => {
        if (opts.isLocked) return;
        if (selected.has(idx)) selected.delete(idx);
        else selected.add(idx);
        btn.classList.toggle('selected', selected.has(idx));
        btn.querySelector('.opt-letter').textContent = selected.has(idx) ? '✓' : letters[idx];
        if (confirmBtn) confirmBtn.disabled = selected.size === 0;
        if (isExam) opts.onSubmit([...selected]);
      };
      btns.push(btn);
      optsDiv.appendChild(btn);
    });

    let confirmBtn = null;
    if (!isExam) {
      confirmBtn = document.createElement('button');
      confirmBtn.type = 'button';
      confirmBtn.className = 'btn btn-primary btn-sm';
      confirmBtn.style.marginTop = '10px';
      confirmBtn.textContent = 'Подтвердить выбор';
      confirmBtn.disabled = opts.isLocked || selected.size === 0;
      confirmBtn.onclick = () => {
        if (opts.isLocked) return;
        opts.isLocked = true;
        confirmBtn.disabled = true;
        btns.forEach((b, i) => {
          b.disabled = true;
          if (corrSet.has(i)) b.classList.add('correct');
          else if (selected.has(i)) b.classList.add('wrong');
        });
        opts.onSubmit([...selected]);
      };
      container.appendChild(confirmBtn);
    }

    if (opts.savedValue && opts.savedValue.length) {
      if (isExam) {
        selected.forEach((i) => btns[i]?.classList.add('selected'));
      } else {
        btns.forEach((b, i) => {
          b.disabled = true;
          if (corrSet.has(i)) b.classList.add('correct');
          else if (selected.has(i)) b.classList.add('wrong');
        });
      }
    }
    return;
  }

  // Обычный текстовый вопрос (text)
  const optsDiv = document.createElement('div');
  optsDiv.className = 'options-list';
  container.appendChild(optsDiv);
  const btns = [];
  q.shuffledOptions.forEach((text, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'opt-btn';
    btn.innerHTML = `<span class="opt-letter">${letters[idx]}</span><span>${escapeHtml(text)}</span>`;
    btn.disabled = opts.isLocked;
    btn.onclick = () => {
      if (opts.isLocked) return;
      if (isExam) {
        btns.forEach((b, i) => b.classList.toggle('selected', i === idx));
        opts.onSubmit(idx);
      } else {
        opts.isLocked = true;
        btns.forEach((b, i) => {
          b.disabled = true;
          if (i === q.shuffledCorrectIndex) b.classList.add('correct');
          else if (i === idx) b.classList.add('wrong');
        });
        opts.onSubmit(idx);
      }
    };
    btns.push(btn);
    optsDiv.appendChild(btn);
  });
  if (opts.savedValue != null) {
    if (isExam) btns[opts.savedValue]?.classList.add('selected');
    else {
      btns.forEach((b, i) => {
        b.disabled = true;
        if (i === q.shuffledCorrectIndex) b.classList.add('correct');
        else if (i === opts.savedValue) b.classList.add('wrong');
      });
    }
  }
}

document.getElementById('trainRestartBtn').addEventListener('click', startTraining);
document.getElementById('trainTopicSelect').addEventListener('change', startTraining);
document.getElementById('trainFormatSelect').addEventListener('change', startTraining);

// ==================== 3. ЭКЗАМЕНАЦИОННЫЙ ТЕСТ (40 ВОПРОСОВ • 40 МИНУТ) ====================
let examSession = null;
let examTimerHandle = null;

function buildBalancedExam40() {
  // Сбалансированная выборка 40 уникальных вопросов: ~24 со схемами + ~16 текстовых (в т.ч. множественный выбор)
  const graphic = ALL_QUESTIONS.filter((q) => q.type === 'click_zone' || q.type === 'identify_zone' || q.type === 'multi_hotspot');
  const textual = ALL_QUESTIONS.filter((q) => q.type === 'text' || q.type === 'multi_choice');
  const pickG = sampleUniqueQuestions(graphic, 24);
  const pickT = sampleUniqueQuestions(textual, 16);
  return shuffle([...pickG, ...pickT]).map(prepareQuestionInstance);
}

document.getElementById('examStartBtn').addEventListener('click', () => {
  const last = document.getElementById('regLastName').value.trim();
  const first = document.getElementById('regFirstName').value.trim();
  const middle = document.getElementById('regMiddleName').value.trim();
  const course = document.getElementById('regCourse').value;
  const spec = document.getElementById('regSpecialty').value.trim();
  const errEl = document.getElementById('regError');

  if (!last || !first || !middle || !course || !spec) {
    errEl.textContent = 'Для начала экзамена заполните все обязательные поля: Фамилия, Имя, Отчество, Курс и Специальность.';
    errEl.style.display = 'block';
    return;
  }
  errEl.style.display = 'none';

  const questions = buildBalancedExam40();
  examSession = {
    fio: `${last} ${first} ${middle}`,
    course: `${course} курс`,
    specialty: spec,
    startedMs: Date.now(),
    remainingSec: 40 * 60, // строго 40 минут
    questions,
    index: 0,
    answers: new Array(questions.length).fill(null),
    deferred: new Set(),
    finished: false,
  };

  document.getElementById('examSetup').style.display = 'none';
  document.getElementById('examResults').style.display = 'none';
  document.getElementById('examActive').style.display = 'block';
  document.getElementById('examStudentBadge').textContent = `${examSession.fio} • ${examSession.course}`;

  clearInterval(examTimerHandle);
  updateExamTimerUI();
  examTimerHandle = setInterval(() => {
    if (!examSession || examSession.finished) return;
    examSession.remainingSec--;
    updateExamTimerUI();
    if (examSession.remainingSec <= 0) {
      finishExam(true);
    }
  }, 1000);

  renderExamMap();
  renderExamQuestion();
});

function updateExamTimerUI() {
  const s = Math.max(0, examSession.remainingSec);
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  const pill = document.getElementById('examTimerPill');
  pill.textContent = `${mm}:${ss}`;
  pill.classList.toggle('err', s <= 300);
}

function renderExamMap() {
  const mapEl = document.getElementById('examMap');
  mapEl.innerHTML = '';
  examSession.questions.forEach((_, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'q-dot';
    b.textContent = String(i + 1);
    const hasAns = examSession.answers[i] != null && (!Array.isArray(examSession.answers[i]) || examSession.answers[i].length > 0);
    if (i === examSession.index) b.classList.add('is-current');
    else if (examSession.deferred.has(i)) b.classList.add('is-deferred');
    else if (hasAns) b.classList.add('is-answered');
    b.onclick = () => {
      examSession.index = i;
      renderExamMap();
      renderExamQuestion();
    };
    mapEl.appendChild(b);
  });
}

function renderExamQuestion() {
  const st = examSession;
  const idx = st.index;
  const q = st.questions[idx];
  const schemes = getAllSchemes();

  document.getElementById('examProgressLabel').textContent = `Вопрос ${idx + 1} из ${st.questions.length}`;
  const area = document.getElementById('examQuestionArea');

  const typeLabel = {
    click_zone: 'Найди и нажми на схеме',
    identify_zone: 'Определи по выделенной зоне',
    multi_hotspot: 'Выберите несколько зон на схеме',
    multi_choice: 'Выберите все верные варианты',
    text: 'Теоретический вопрос',
  }[q.type];

  area.innerHTML = `
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px;" id="examBadges">
      <span class="pill">${escapeHtml(TOPIC_NAMES[q.topic] || q.topic)}</span>
      <span class="pill warn">${typeLabel}</span>
    </div>
    <div class="q-text">${escapeHtml(q.question)}</div>
    <div id="examBody"></div>
    <div class="nav-controls">
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn" id="examPrevBtn" ${idx === 0 ? 'disabled' : ''}>← Предыдущий вопрос</button>
        <button class="btn btn-warn" id="examDeferBtn">Отложить вопрос</button>
      </div>
      <button class="btn btn-primary" id="examNextBtn">
        ${idx < st.questions.length - 1 ? 'Следующий вопрос →' : 'Перейти к завершению'}
      </button>
    </div>
  `;

  renderQuestionPhotoBadge(document.getElementById('examBadges'), q.id, true);

  document.getElementById('examPrevBtn').onclick = () => {
    if (st.index > 0) { st.index--; renderExamMap(); renderExamQuestion(); }
  };
  document.getElementById('examDeferBtn').onclick = () => {
    st.deferred.add(idx);
    st.index = (idx + 1) % st.questions.length;
    renderExamMap();
    renderExamQuestion();
  };
  document.getElementById('examNextBtn').onclick = () => {
    if (idx < st.questions.length - 1) {
      st.index++;
      renderExamMap();
      renderExamQuestion();
    } else {
      promptFinishExam();
    }
  };

  renderQuestionWidget(document.getElementById('examBody'), q, schemes, {
    mode: 'exam',
    savedValue: st.answers[idx],
    isLocked: false,
    onSubmit: (val) => {
      st.answers[idx] = val;
      st.deferred.delete(idx);
      renderExamMap();
    },
  });
}

function promptFinishExam() {
  const unanswered = examSession.answers.filter((a) => a == null || (Array.isArray(a) && a.length === 0)).length;
  const deferredCount = examSession.deferred.size;
  let msg = 'Завершить экзамен и подсчитать оценку?';
  if (unanswered > 0 || deferredCount > 0) {
    msg = `Осталось без ответа: ${unanswered}, отложено: ${deferredCount}. Вы уверены, что хотите завершить экзамен сейчас?`;
  }
  if (confirm(msg)) finishExam(false);
}

document.getElementById('examFinishNowBtn').addEventListener('click', promptFinishExam);

function calcGradeMAI(pct) {
  if (pct >= 85) return { num: 5, text: 'Отлично (5)' };
  if (pct >= 70) return { num: 4, text: 'Хорошо (4)' };
  if (pct >= 55) return { num: 3, text: 'Удовлетворительно (3)' };
  return { num: 2, text: 'Неудовлетворительно (2)' };
}

function finishExam(byTimeout) {
  if (!examSession || examSession.finished) return;
  examSession.finished = true;
  clearInterval(examTimerHandle);

  const st = examSession;
  const schemes = getAllSchemes();
  const total = st.questions.length;
  const evaluated = st.questions.map((q, i) => ({
    num: i + 1,
    q,
    res: evaluateAnswer(q, st.answers[i], schemes),
  }));

  const scoreSum = Math.round(evaluated.reduce((s, e) => s + e.res.score, 0) * 10) / 10;
  const pct = Math.round((scoreSum / total) * 100);
  const grade = calcGradeMAI(pct);
  const mistakes = evaluated.filter((e) => !e.res.isCorrect);
  const elapsedSec = Math.min(40 * 60, Math.round((Date.now() - st.startedMs) / 1000));
  const elapsedStr = `${Math.floor(elapsedSec / 60)} мин ${elapsedSec % 60} с`;
  const mistakeIds = mistakes.map((m) => `#${m.q.id}`).join(', ') || 'Нет';

  document.getElementById('examActive').style.display = 'none';
  const resEl = document.getElementById('examResults');
  resEl.style.display = 'block';

  const payload = {
    fio: st.fio,
    course: st.course,
    specialty: st.specialty,
    score: scoreSum,
    total,
    percent: pct,
    grade: grade.num,
    elapsed: elapsedStr,
    mistakeIds,
  };

  try {
    const hist = JSON.parse(localStorage.getItem('mai_vzlet_exam_history') || '[]');
    hist.unshift({ ...payload, date: new Date().toLocaleString('ru-RU') });
    localStorage.setItem('mai_vzlet_exam_history', JSON.stringify(hist.slice(0, 100)));
  } catch (e) {}

  let serverMsg = 'Результат сохранён локально (вы можете скачать CSV-отчёт).';
  if (location.protocol.startsWith('http')) {
    fetch('/api/exam-result', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
      .then((r) => {
        if (r.ok) {
          const el = document.getElementById('examServerSyncMsg');
          if (el) {
            el.textContent = 'Результат автоматически записан в главный Excel-файл преподавателя (results/exam_results_main.csv).';
            el.className = 'pill ok';
          }
        }
      })
      .catch(() => {});
  }

  resEl.innerHTML = `
    <h2 style="margin-top:0;">Итоги экзамена — МАИ《Взлет》 ${byTimeout ? '(время истекло)' : ''}</h2>
    <p style="color:var(--muted);margin-top:0;">
      <strong>${escapeHtml(st.fio)}</strong> • ${escapeHtml(st.course)} • ${escapeHtml(st.specialty)} • Время: ${elapsedStr}
    </p>
    <div style="margin-bottom:12px;"><span class="pill accent" id="examServerSyncMsg">${serverMsg}</span></div>
    <div class="stat-grid">
      <div class="stat-card"><div class="val">${grade.num}</div><div class="lbl">${grade.text}</div></div>
      <div class="stat-card"><div class="val">${pct}%</div><div class="lbl">Результат</div></div>
      <div class="stat-card"><div class="val">${scoreSum} / ${total}</div><div class="lbl">Набрано баллов</div></div>
      <div class="stat-card"><div class="val">${mistakes.length}</div><div class="lbl">Вопросов с ошибками</div></div>
    </div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:16px;">
      <button class="btn btn-primary" id="examRestartBtn">Новый экзамен</button>
      <button class="btn btn-ok" id="examDownloadCsvBtn">Скачать мой отчёт (CSV для Excel)</button>
      <label class="author-toggle">
        <input type="checkbox" id="onlyMistakesCheck" checked>
        <span>Показать только ошибки (${mistakes.length})</span>
      </label>
    </div>
    <div id="examReviewList"></div>
  `;

  const renderReview = (onlyErr) => {
    const listEl = document.getElementById('examReviewList');
    const items = onlyErr ? mistakes : evaluated;
    if (!items.length) {
      listEl.innerHTML = '<div class="explanation-box">Ошибок нет — отличный результат!</div>';
      return;
    }
    listEl.innerHTML = items.map((item) => {
      const cls = item.res.isCorrect ? '' : (item.res.isPartial ? 'is-part' : 'is-err');
      return `
        <div class="review-item ${cls}">
          <div><strong>Вопрос ${item.num} (ID #${item.q.id}):</strong> ${escapeHtml(item.q.question)}</div>
          <div style="margin-top:5px;color:${item.res.isCorrect ? '#6ee7b7' : '#fca5a5'};">Ваш ответ: ${escapeHtml(item.res.userLabel)}</div>
          ${!item.res.isCorrect ? `<div style="margin-top:2px;color:#6ee7b7;">Верный ответ: ${escapeHtml(item.res.correctLabel)}</div>` : ''}
          <div style="margin-top:6px;color:var(--muted);">${escapeHtml(item.q.explanation)}</div>
        </div>
      `;
    }).join('');
  };

  renderReview(true);
  document.getElementById('onlyMistakesCheck').onchange = (e) => renderReview(e.target.checked);

  document.getElementById('examRestartBtn').onclick = () => {
    resEl.style.display = 'none';
    document.getElementById('examSetup').style.display = 'block';
  };

  document.getElementById('examDownloadCsvBtn').onclick = () => {
    const header = '\uFEFFДата и время;Фамилия Имя Отчество;Курс;Специальность;Верных ответов;Всего вопросов;Процент;Оценка;Затраченное время;Номера вопросов с ошибками\n';
    const row = [
      new Date().toLocaleString('ru-RU'),
      st.fio, st.course, st.specialty, scoreSum, total, `${pct}%`, grade.num, elapsedStr, mistakeIds
    ].map((v) => String(v).replace(/;/g, ',')).join(';');
    const blob = new Blob([header + row + '\n'], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `MAI_Vzlet_${st.fio.replace(/\s+/g, '_')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
}

// Проверка подключения к server.js
if (location.protocol.startsWith('http')) {
  fetch('/api/health').then((r) => {
    if (r.ok) {
      const pill = document.getElementById('serverStatusPill');
      pill.textContent = 'Подключён сервер «МАИ《Взлет》» (единый Excel-файл активен)';
      pill.classList.add('ok');
    }
  }).catch(() => {});
}

// ==================== 4. РЕДАКТОР ЗОН ====================
let edImageDataUrl = '';
let edZones = [];
let edDrawing = null;
const edWrap = document.getElementById('edCanvasWrap');
const edImg = document.getElementById('edPreviewImg');
const edLayer = document.getElementById('edBoxesLayer');

document.getElementById('edFileInput').addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    edImageDataUrl = reader.result;
    edImg.src = edImageDataUrl;
    document.getElementById('edCanvasPlaceholder').style.display = 'none';
    edWrap.style.display = 'inline-block';
    edZones = [];
    renderEditorZones();
  };
  reader.readAsDataURL(file);
});

edWrap.addEventListener('mousedown', (e) => {
  if (!edImageDataUrl) return;
  const rect = edWrap.getBoundingClientRect();
  const x = ((e.clientX - rect.left) / rect.width) * 100;
  const y = ((e.clientY - rect.top) / rect.height) * 100;
  const box = document.createElement('div');
  box.className = 'editor-rect drawing';
  edLayer.appendChild(box);
  edDrawing = { startX: x, startY: y, box };
});

window.addEventListener('mousemove', (e) => {
  if (!edDrawing) return;
  const rect = edWrap.getBoundingClientRect();
  const curX = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
  const curY = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
  const left = Math.min(edDrawing.startX, curX);
  const top = Math.min(edDrawing.startY, curY);
  const w = Math.abs(curX - edDrawing.startX);
  const h = Math.abs(curY - edDrawing.startY);
  edDrawing.box.style.left = `${left}%`;
  edDrawing.box.style.top = `${top}%`;
  edDrawing.box.style.width = `${w}%`;
  edDrawing.box.style.height = `${h}%`;
  edDrawing.coords = { x: +left.toFixed(2), y: +top.toFixed(2), w: +w.toFixed(2), h: +h.toFixed(2) };
});

window.addEventListener('mouseup', () => {
  if (!edDrawing) return;
  const coords = edDrawing.coords;
  edDrawing.box.remove();
  edDrawing = null;
  if (!coords || coords.w < 1.5 || coords.h < 1.5) return;

  const name = prompt('Название детали (например: Флаперон):');
  if (!name) return;
  const id = prompt('Идентификатор зоны (латиницей):', `part_${edZones.length + 1}`) || `part_${edZones.length + 1}`;
  const role = prompt('Краткое назначение:', '') || '';
  edZones.push({ id: id.trim(), name: name.trim(), role: role.trim(), ...coords });
  renderEditorZones();
});

function renderEditorZones() {
  edLayer.innerHTML = '';
  const listEl = document.getElementById('edZoneList');
  listEl.innerHTML = '';
  document.getElementById('edCount').textContent = edZones.length;

  edZones.forEach((z, idx) => {
    const r = document.createElement('div');
    r.className = 'editor-rect';
    r.style.left = `${z.x}%`; r.style.top = `${z.y}%`; r.style.width = `${z.w}%`; r.style.height = `${z.h}%`;
    r.innerHTML = `<span>${escapeHtml(z.name)}</span>`;
    edLayer.appendChild(r);

    const row = document.createElement('div');
    row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;padding:5px 8px;background:var(--bg-elev);border:1px solid var(--border);border-radius:6px;margin-bottom:5px;font-size:12.5px;';
    row.innerHTML = `<span><strong>${escapeHtml(z.name)}</strong> <small style="color:var(--muted);">(${z.id})</small></span>`;
    const del = document.createElement('button');
    del.className = 'btn btn-sm btn-danger';
    del.textContent = '×';
    del.onclick = () => { edZones.splice(idx, 1); renderEditorZones(); };
    row.appendChild(del);
    listEl.appendChild(row);
  });

  const schemeId = document.getElementById('edSchemeId').value.trim() || 'custom_scheme';
  const schemeTitle = document.getElementById('edSchemeTitle').value.trim() || 'Пользовательский чертёж';
  const zonesObj = {};
  edZones.forEach((z) => { zonesObj[z.id] = { name: z.name, role: z.role, x: z.x, y: z.y, w: z.w, h: z.h }; });
  document.getElementById('edJsonOutput').value = JSON.stringify({
    id: schemeId, title: schemeTitle, type: 'image', imageUrl: 'images/custom.png', zones: zonesObj
  }, null, 2);
}

document.getElementById('edClearBtn').onclick = () => { edZones = []; renderEditorZones(); };
document.getElementById('edSchemeId').oninput = renderEditorZones;
document.getElementById('edSchemeTitle').oninput = renderEditorZones;
document.getElementById('edCopyBtn').onclick = () => {
  const ta = document.getElementById('edJsonOutput');
  ta.select();
  navigator.clipboard?.writeText(ta.value).catch(() => document.execCommand('copy'));
  alert('JSON скопирован в буфер обмена.');
};
document.getElementById('edAddToAtlasBtn').onclick = () => {
  if (!edImageDataUrl || !edZones.length) {
    alert('Загрузите изображение и выделите хотя бы одну зону.');
    return;
  }
  const schemeId = document.getElementById('edSchemeId').value.trim() || 'custom_scheme';
  const schemeTitle = document.getElementById('edSchemeTitle').value.trim() || 'Пользовательский чертёж';
  const zonesObj = {};
  edZones.forEach((z) => { zonesObj[z.id] = { name: z.name, role: z.role, x: z.x, y: z.y, w: z.w, h: z.h }; });
  try {
    const saved = JSON.parse(localStorage.getItem('mai_custom_schemes') || '{}');
    saved[schemeId] = { id: schemeId, title: `[Своя] ${schemeTitle}`, type: 'image', imageUrl: edImageDataUrl, zones: zonesObj };
    localStorage.setItem('mai_custom_schemes', JSON.stringify(saved));
    populateAtlasSelect();
    alert('Схема добавлена в локальный Атлас.');
  } catch (e) {
    alert('Изображение слишком велико для сохранения в браузере. Скопируйте JSON.');
  }
};

// Инициализация
populateAtlasSelect();
startTraining();
