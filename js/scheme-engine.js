/**
 * Движок интерактивных SVG-схем и реальных фотографий деталей для «МАИ《Взлет》».
 * Поддерживает:
 *  - Режимы: 'atlas', 'click_zone', 'identify_zone', 'multi_hotspot'
 *  - Поиск реальных фото деталей в images/parts/<scheme>__<part>.jpg (.png, .webp)
 *  - Поиск реальных фото вопросов в images/questions/<id>.jpg (.png, .webp)
 *  - Режим автора: подсказка имени файла, если фото ещё не добавлено
 */

const PhotoResolver = (() => {
  const cache = new Map();
  const EXTS = ['jpg', 'png', 'webp'];

  function probeBase(basePath) {
    if (cache.has(basePath)) return Promise.resolve(cache.get(basePath));
    return new Promise((resolve) => {
      let idx = 0;
      const tryNext = () => {
        if (idx >= EXTS.length) {
          cache.set(basePath, null);
          resolve(null);
          return;
        }
        const url = `${basePath}.${EXTS[idx++]}`;
        const img = new Image();
        img.onload = () => {
          cache.set(basePath, url);
          resolve(url);
        };
        img.onerror = tryNext;
        img.src = url;
      };
      tryNext();
    });
  }

  return {
    getPartPhoto(schemeId, partId) {
      return probeBase(`images/parts/${schemeId}__${partId}`);
    },
    getQuestionPhoto(qId) {
      return probeBase(`images/questions/${qId}`);
    }
  };
})();

window.PhotoResolver = PhotoResolver;

class SchemeEngine {
  constructor(containerEl) {
    this.container = containerEl;
    this.currentScheme = null;
    this.mode = 'atlas';
    this.locked = false;
    this.onZoneSelect = null;
    this.onZoneHover = null;
    this.onZoneLeave = null;
  }

  render(scheme, options = {}) {
    if (!scheme) {
      this.container.innerHTML = '<div style="padding:18px;color:#ef4444;">Схема не найдена</div>';
      return;
    }
    this.currentScheme = scheme;
    this.mode = options.mode || 'atlas';
    this.locked = Boolean(options.locked);
    this.onZoneSelect = options.onZoneSelect || null;
    this.onZoneHover = options.onZoneHover || null;
    this.onZoneLeave = options.onZoneLeave || null;

    const modeClass = this.mode === 'atlas'
      ? 'mode-atlas'
      : (this.mode === 'identify_zone' ? 'mode-quiz is-identify' : 'mode-quiz');
    this.container.innerHTML = '';

    const stage = document.createElement('div');
    stage.className = `scheme-stage ${modeClass}`;

    if (scheme.type === 'image') {
      this._renderImageScheme(stage, scheme);
    } else {
      stage.innerHTML = scheme.svg;
      this._bindSvgZones(stage);
    }

    this.container.appendChild(stage);

    if (this.mode === 'identify_zone' && options.highlightPart) {
      this.highlightPart(options.highlightPart, 'is-target');
    }
  }

  _bindSvgZones(stage) {
    const zones = stage.querySelectorAll('.scheme-zone[data-part]');
    zones.forEach((zoneEl) => {
      const partId = zoneEl.getAttribute('data-part');
      zoneEl.setAttribute('tabindex', this.mode === 'identify_zone' ? '-1' : '0');
      zoneEl.setAttribute('role', 'button');

      const activate = (e) => {
        e.stopPropagation();
        if (this.locked || this.mode === 'identify_zone') return;
        if (this.mode === 'atlas') {
          this.clearStates();
          this.highlightPart(partId, 'is-selected');
        }
        if (typeof this.onZoneSelect === 'function') {
          this.onZoneSelect(partId, this.currentScheme.zones[partId] || null);
        }
      };

      zoneEl.addEventListener('click', activate);
      zoneEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(e); }
      });
      zoneEl.addEventListener('mouseenter', (e) => {
        if (typeof this.onZoneHover === 'function') {
          this.onZoneHover(partId, this.currentScheme.zones[partId] || null, e);
        }
      });
      zoneEl.addEventListener('mousemove', (e) => {
        if (typeof this.onZoneHover === 'function') {
          this.onZoneHover(partId, this.currentScheme.zones[partId] || null, e);
        }
      });
      zoneEl.addEventListener('mouseleave', () => {
        if (typeof this.onZoneLeave === 'function') this.onZoneLeave();
      });
    });
  }

  _renderImageScheme(stage, scheme) {
    const wrapper = document.createElement('div');
    wrapper.className = 'image-hotspot-wrapper';
    const img = document.createElement('img');
    img.src = scheme.imageUrl;
    img.alt = scheme.title;
    img.className = 'scheme-bitmap';
    wrapper.appendChild(img);

    Object.entries(scheme.zones || {}).forEach(([partId, z]) => {
      if (z.x == null || z.y == null) return;
      const box = document.createElement('button');
      box.type = 'button';
      box.className = 'scheme-zone hotspot-box';
      box.dataset.part = partId;
      box.style.left = `${z.x}%`;
      box.style.top = `${z.y}%`;
      box.style.width = `${z.w || 10}%`;
      box.style.height = `${z.h || 10}%`;
      if (this.mode === 'atlas') {
        const label = document.createElement('span');
        label.className = 'hotspot-label';
        label.textContent = z.name;
        box.appendChild(label);
      }
      box.addEventListener('click', () => {
        if (this.locked || this.mode === 'identify_zone') return;
        if (this.mode === 'atlas') {
          this.clearStates();
          this.highlightPart(partId, 'is-selected');
        }
        if (typeof this.onZoneSelect === 'function') {
          this.onZoneSelect(partId, z);
        }
      });
      wrapper.appendChild(box);
    });
    stage.appendChild(wrapper);
  }

  clearStates() {
    this.container
      .querySelectorAll('.scheme-zone')
      .forEach((el) => el.classList.remove('is-selected', 'is-correct', 'is-wrong', 'is-target'));
  }

  highlightPart(partId, stateClass) {
    this.container
      .querySelectorAll(`.scheme-zone[data-part="${partId}"]`)
      .forEach((el) => el.classList.add(stateClass));
  }

  showSingleFeedback(selectedPart, correctPart) {
    this.locked = true;
    this.clearStates();
    if (selectedPart === correctPart) {
      this.highlightPart(correctPart, 'is-correct');
    } else {
      if (selectedPart) this.highlightPart(selectedPart, 'is-wrong');
      this.highlightPart(correctPart, 'is-correct');
    }
  }

  showMultiFeedback(selectedSet, correctArr) {
    this.locked = true;
    this.clearStates();
    const corrSet = new Set(correctArr);
    selectedSet.forEach((p) => {
      this.highlightPart(p, corrSet.has(p) ? 'is-correct' : 'is-wrong');
    });
    correctArr.forEach((p) => {
      if (!selectedSet.has(p)) this.highlightPart(p, 'is-target');
    });
  }
}

window.SchemeEngine = SchemeEngine;
