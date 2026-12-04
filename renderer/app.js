(function () {
  'use strict';

  const gridEl = document.getElementById('grid');
  const clockEl = document.getElementById('clock');
  const dateEl = document.getElementById('date');
  const overlay = document.getElementById('overlay');
  const overlayPanel = document.getElementById('overlay-panel');
  const overlayGrid = document.getElementById('overlay-grid');
  const overlayTitle = document.getElementById('overlay-title');
  const overlayCount = document.getElementById('overlay-count');
  const wallBg = document.getElementById('wall-bg');

  const state = {
    wallpaper: null,
    snapshot: { version: 0, categories: [] },
    cards: new Map(),
    expanded: null,
    fromRect: null,
    panelRect: null,
    anim: null,
  };

  function applyWallpaper(url) {
    if (url) {
      wallBg.src = url;
      wallBg.style.display = 'block';
      document.body.classList.add('has-wall');
    } else {
      wallBg.removeAttribute('src');
      wallBg.style.display = 'none';
      document.body.classList.remove('has-wall');
    }
  }

  function tick() {
    const now = new Date();
    clockEl.textContent = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const week = '日一二三四五六'[now.getDay()];
    dateEl.textContent = `${now.getMonth() + 1}月${now.getDate()}日 星期${week}`;
  }

  function makeIcon(item, className) {
    let node;
    if (item.icon) {
      node = document.createElement('img');
      node.src = item.icon;
      node.alt = '';
      node.draggable = false;
    } else {
      node = document.createElement('div');
      node.textContent = String(item.name || '?').charAt(0);
      node.classList.add('ph');
    }
    node.classList.add(className);
    return node;
  }

  function buildCard(name) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'card';
    card.dataset.name = name;

    const tile = document.createElement('div');
    tile.className = 'tile';
    const preview = document.createElement('div');
    preview.className = 'preview';
    tile.appendChild(preview);

    const label = document.createElement('div');
    label.className = 'label';
    const nameEl = document.createElement('span');
    nameEl.className = 'name';
    const countEl = document.createElement('span');
    countEl.className = 'count';
    label.append(nameEl, countEl);

    card.append(tile, label);
    card.addEventListener('click', () => expandCard(name));
    return { card, preview, nameEl, countEl, signature: '' };
  }

  function iconSignature(items) {
    return items.map(item => `${item.path}|${item.mtimeMs}|${item.icon ? 1 : 0}`).join('\n');
  }

  function renderPreview(ref, items) {
    const limited = items.slice(0, 9);
    const signature = iconSignature(limited);
    if (signature === ref.signature) return;
    ref.signature = signature;
    const frag = document.createDocumentFragment();
    for (const item of limited) frag.appendChild(makeIcon(item, 'mini'));
    ref.preview.replaceChildren(frag);
  }

  function renderHome(categories) {
    const names = new Set(categories.map(group => group.name));
    for (const [name, ref] of state.cards) {
      if (!names.has(name)) {
        ref.card.remove();
        state.cards.delete(name);
      }
    }
    for (const group of categories) {
      let ref = state.cards.get(group.name);
      if (!ref) {
        ref = buildCard(group.name);
        state.cards.set(group.name, ref);
      }
      ref.nameEl.textContent = group.name;
      ref.countEl.textContent = String(group.items.length);
      renderPreview(ref, group.items);
      gridEl.appendChild(ref.card);
    }
  }

  function renderExpanded(group) {
    overlayTitle.textContent = group.name;
    overlayCount.textContent = `${group.items.length} 项`;
    const count = group.items.length;
    const maxCols = 8;
    let cols = Math.min(count, maxCols);
    // 避免最后一排只剩一项
    if (count > cols && count % cols === 1 && cols > 1) cols -= 1;
    overlayGrid.style.gridTemplateColumns = `repeat(${cols}, 104px)`;
    const frag = document.createDocumentFragment();
    for (const item of group.items) {
      const app = document.createElement('button');
      app.type = 'button';
      app.className = 'app';
      app.title = item.fileName;
      const name = document.createElement('span');
      name.className = 'app-name';
      name.textContent = item.name;
      app.append(makeIcon(item, 'app-icon'), name);
      app.addEventListener('click', () => {
        Promise.resolve(window.organizer.openItem(item.path)).catch(() => {});
      });
      frag.appendChild(app);
    }
    overlayGrid.replaceChildren(frag);
  }

  function expandCard(name) {
    const group = state.snapshot.categories.find(groupItem => groupItem.name === name);
    if (!group || state.expanded) return;
    state.expanded = name;
    renderExpanded(group);

    const ref = state.cards.get(name);
    const card = ref ? ref.card : null;
    overlay.hidden = false;
    const to = overlayPanel.getBoundingClientRect();
    state.panelRect = to;
    state.fromRect = card ? card.getBoundingClientRect() : null;

    if (state.fromRect) {
      const from = state.fromRect;
      const dx = from.left + from.width / 2 - (to.left + to.width / 2);
      const dy = from.top + from.height / 2 - (to.top + to.height / 2);
      const sx = from.width / to.width;
      const sy = from.height / to.height;
      document.body.classList.add('animating');
      gridEl.classList.add('dimmed');
      state.anim = overlayPanel.animate([
        { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, opacity: 0.35 },
        { transform: 'translate(0, 0) scale(1, 1)', opacity: 1 },
      ], {
        duration: 240,
        easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
      });
      state.anim.onfinish = () => document.body.classList.remove('animating');
    }
  }

  function finishCollapse() {
    document.body.classList.remove('animating');
    gridEl.classList.remove('dimmed');
    overlay.hidden = true;
    overlayGrid.replaceChildren();
    state.expanded = null;
    state.anim = null;
    state.fromRect = null;
  }

  function collapse() {
    if (!state.expanded) return;
    const from = state.fromRect;
    const to = state.panelRect;
    if (!from || !to) {
      finishCollapse();
      return;
    }
    const dx = from.left + from.width / 2 - (to.left + to.width / 2);
    const dy = from.top + from.height / 2 - (to.top + to.height / 2);
    const sx = from.width / to.width;
    const sy = from.height / to.height;
    document.body.classList.add('animating');
    if (state.anim) state.anim.cancel();
    const anim = overlayPanel.animate([
      { transform: 'translate(0, 0) scale(1, 1)', opacity: 1 },
      { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, opacity: 0 },
    ], {
      duration: 200,
      easing: 'cubic-bezier(0.4, 0, 1, 1)',
    });
    anim.onfinish = finishCollapse;
  }

  function resetToHome() {
    if (state.anim) state.anim.cancel();
    state.anim = null;
    document.body.classList.remove('animating');
    gridEl.classList.remove('dimmed');
    overlay.hidden = true;
    overlayGrid.replaceChildren();
    state.expanded = null;
    state.fromRect = null;
  }

  function applyData(data) {
    if (!data) return;
    const wallpaper = data.wallpaperDataUrl || null;
    if (wallpaper !== state.wallpaper) {
      state.wallpaper = wallpaper;
      applyWallpaper(wallpaper);
    }
    const snapshot = data.snapshot || { version: 0, categories: [] };
    state.snapshot = snapshot;
    renderHome(snapshot.categories || []);
    if (state.expanded) {
      const group = snapshot.categories.find(item => item.name === state.expanded);
      if (group) renderExpanded(group);
      else resetToHome();
    }
  }

  async function load() {
    try {
      applyData(await window.organizer.getData());
    } catch (error) {
      console.error('[data]', error);
    }
  }

  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    if (state.expanded) {
      event.preventDefault();
      collapse();
    } else {
      window.organizer.hide();
    }
  });

  overlay.addEventListener('click', event => {
    if (event.target === overlay) collapse();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) resetToHome();
    else tick();
  });

  window.organizer.onUpdate(payload => applyData(payload));
  window.organizer.onShow(() => {
    tick();
    collapse();
    load();
  });

  setInterval(() => {
    if (!document.hidden) tick();
  }, 60000);

  tick();
  load();
})();
