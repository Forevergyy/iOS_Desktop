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
  const ctxEl = document.getElementById('ctx');
  const modal = document.getElementById('modal');
  const modalTitle = document.getElementById('modal-title');
  const modalInput = document.getElementById('modal-input');
  const modalOk = document.getElementById('modal-ok');
  const modalCancel = document.getElementById('modal-cancel');
  const picker = document.getElementById('picker');
  const pickerTitle = document.getElementById('picker-title');
  const pickerList = document.getElementById('picker-list');
  const pickerCancel = document.getElementById('picker-cancel');

  let dragState = null;
  let suppressClickUntil = 0;

  const BUILTIN = ['网盘', '游戏', '数学', '学业', '项目', '工具', '文档', '杂物'];
  const COL_WIDTH = 128;
  const MAX_COLS = 8;

  const state = {
    wallpaper: null,
    snapshot: { version: 0, categories: [] },
    config: { overrides: {}, customGroups: [] },
    cards: new Map(),
    expanded: null,
    fromRect: null,
    panelRect: null,
    anim: null,
    modalResolve: null,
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

  function allGroupNames() {
    return [...BUILTIN, ...(state.config.customGroups || []).map(group => group.name)];
  }

  function displayName(name) {
    return (state.config.labels && state.config.labels[name]) || name;
  }

  function isBuiltin(name) {
    return BUILTIN.includes(name);
  }

  function customizeBase() {
    return {
      customGroups: (state.config.customGroups || []).map(group => ({
        name: group.name,
        items: [...group.items],
      })),
      overrides: { ...(state.config.overrides || {}) },
      orders: Object.fromEntries(
        Object.entries(state.config.orders || {}).map(([name, files]) => [name, [...files]]),
      ),
      groupOrder: [...(state.config.groupOrder || [])],
      labels: { ...(state.config.labels || {}) },
    };
  }

  async function commitConfig(next) {
    try {
      const result = await window.organizer.updateConfig({
        customGroups: next.customGroups,
        overrides: next.overrides,
        orders: next.orders || {},
        groupOrder: next.groupOrder || [],
        labels: next.labels || {},
      });
      if (result && result.ok) state.config = result.config;
    } catch (error) {
      console.error('[config]', error);
    }
  }

  // ---------- 右键菜单 ----------

  function within(target, selector) {
    return target instanceof Element && Boolean(target.closest(selector));
  }

  function clearDropTargets() {
    for (const node of document.querySelectorAll('.drop-target')) {
      node.classList.remove('drop-target');
    }
  }

  function closeContextMenu() {
    ctxEl.hidden = true;
  }

  function openContextMenu(x, y, entries) {
    ctxEl.replaceChildren();
    for (const entry of entries) {
      if (entry === '-') {
        const sep = document.createElement('div');
        sep.className = 'ctx-sep';
        ctxEl.appendChild(sep);
        continue;
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'ctx-item';
      if (entry.danger) button.classList.add('danger');
      button.textContent = entry.label;
      button.addEventListener('click', () => {
        closeContextMenu();
        entry.action();
      });
      ctxEl.appendChild(button);
    }
    ctxEl.hidden = false;
    const width = ctxEl.offsetWidth;
    const height = ctxEl.offsetHeight;
    ctxEl.style.left = `${Math.max(8, Math.min(x, window.innerWidth - width - 8))}px`;
    ctxEl.style.top = `${Math.max(8, Math.min(y, window.innerHeight - height - 8))}px`;
  }

  function showBackgroundMenu(x, y) {
    openContextMenu(x, y, [
      { label: '新建分组…', action: () => createGroup(null) },
      { label: '重新扫描桌面', action: () => window.organizer.refresh() },
      '-',
      { label: '退出', action: () => window.organizer.quit() },
    ]);
  }

  function showCardMenu(name, x, y) {
    const entries = [
      { label: '重命名分组…', action: () => renameGroup(name) },
    ];
    if (!isBuiltin(name)) {
      entries.push({ label: '删除分组', danger: true, action: () => deleteGroup(name) });
    }
    entries.push('-');
    entries.push({ label: '新建分组…', action: () => createGroup(null) });
    entries.push({ label: '重新扫描桌面', action: () => window.organizer.refresh() });
    openContextMenu(x, y, entries);
  }

  function showItemMenu(item, groupName, x, y) {
    openContextMenu(x, y, [
      { label: '打开', action: () => window.organizer.openItem(item.path) },
      { label: '打开所在位置', action: () => window.organizer.showInFolder(item.path) },
      '-',
      { label: '移动到…', action: () => openMovePicker(item, groupName) },
      { label: '新建分组并移入…', action: () => createGroup(item) },
    ]);
  }

  function closePicker() {
    picker.hidden = true;
  }

  function openMovePicker(item, currentGroup) {
    pickerTitle.textContent = `移动「${item.name}」到`;
    pickerList.replaceChildren();
    const targets = allGroupNames().filter(name => name !== currentGroup);
    if (targets.length === 0) {
      const hint = document.createElement('div');
      hint.className = 'empty-hint';
      hint.textContent = '还没有其他分组，可先新建一个。';
      pickerList.appendChild(hint);
    }
    for (const name of targets) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'picker-item';
      button.textContent = displayName(name);
      button.addEventListener('click', () => {
        closePicker();
        moveItemTo(item, name);
      });
      pickerList.appendChild(button);
    }
    picker.hidden = false;
  }

  // ---------- 分组操作 ----------

  function promptText(title, initial = '') {
    modalTitle.textContent = title;
    modalInput.value = initial;
    modal.hidden = false;
    modalInput.focus();
    modalInput.select();
    return new Promise(resolve => {
      state.modalResolve = resolve;
    });
  }

  function closeModal(value) {
    modal.hidden = true;
    const resolve = state.modalResolve;
    state.modalResolve = null;
    if (resolve) resolve(value);
  }

  async function askGroupName(title, initial = '') {
    let name = await promptText(title, initial);
    if (!name) return null;
    while (allGroupNames().includes(name)) {
      name = await promptText('名称已存在，请换一个', name);
      if (!name) return null;
    }
    return name;
  }

  async function createGroup(withItem) {
    const name = await askGroupName(withItem ? `新建分组并移入「${withItem.name}」` : '新建分组名称');
    if (!name) return;
    const next = customizeBase();
    next.customGroups = next.customGroups.map(group => ({
      name: group.name,
      items: withItem ? group.items.filter(fileName => fileName !== withItem.fileName) : group.items,
    }));
    next.customGroups.push({ name, items: withItem ? [withItem.fileName] : [] });
    if (withItem) delete next.overrides[withItem.fileName];
    await commitConfig(next);
  }

  async function renameGroup(oldName) {
    const current = displayName(oldName);
    let name = await promptText(`重命名分组「${current}」`, current);
    if (name === null) return;
    name = name.trim();
    if (!name) return;
    const others = allGroupNames()
      .filter(groupName => groupName !== oldName)
      .map(displayName);
    while (others.includes(name)) {
      name = await promptText('名称已存在，请换一个', name);
      if (name === null) return;
      name = name.trim();
      if (!name) return;
    }
    const next = customizeBase();
    if (isBuiltin(oldName)) {
      if (name === oldName) delete next.labels[oldName];
      else next.labels[oldName] = name;
    } else {
      if (name === oldName) return;
      const group = next.customGroups.find(item => item.name === oldName);
      if (!group) return;
      group.name = name;
      if (next.orders[oldName]) {
        next.orders[name] = next.orders[oldName];
        delete next.orders[oldName];
      }
      next.groupOrder = next.groupOrder.map(entry => (entry === oldName ? name : entry));
      if (next.labels[oldName]) {
        next.labels[name] = next.labels[oldName];
        delete next.labels[oldName];
      }
    }
    await commitConfig(next);
  }

  async function deleteGroup(name) {
    const next = customizeBase();
    next.customGroups = next.customGroups.filter(group => group.name !== name);
    await commitConfig(next);
  }

  async function moveItemTo(item, targetName) {
    const next = customizeBase();
    next.customGroups = next.customGroups.map(group => ({
      name: group.name,
      items: group.items.filter(fileName => fileName !== item.fileName),
    }));
    delete next.overrides[item.fileName];
    if (isBuiltin(targetName)) {
      next.overrides[item.fileName] = targetName;
    } else {
      const group = next.customGroups.find(entry => entry.name === targetName);
      if (group && !group.items.includes(item.fileName)) group.items.push(item.fileName);
    }
    await commitConfig(next);
  }

  // ---------- 主屏渲染 ----------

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
    card.draggable = true;
    card.addEventListener('click', () => {
      if (Date.now() < suppressClickUntil) return;
      expandCard(name);
    });
    card.addEventListener('contextmenu', event => {
      event.preventDefault();
      event.stopPropagation();
      showCardMenu(name, event.clientX, event.clientY);
    });
    card.addEventListener('dragstart', event => {
      dragState = { type: 'group', groupName: name };
      suppressClickUntil = Date.now() + 500;
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', name);
      card.classList.add('dragging');
    });
    card.addEventListener('dragend', () => {
      card.classList.remove('dragging');
      clearDropTargets();
      dragState = null;
    });
    card.addEventListener('dragover', event => {
      if (!dragState || dragState.type !== 'group' || dragState.groupName === name) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      card.classList.add('drop-target');
    });
    card.addEventListener('dragleave', () => card.classList.remove('drop-target'));
    card.addEventListener('drop', event => {
      event.preventDefault();
      card.classList.remove('drop-target');
      if (!dragState || dragState.type !== 'group' || dragState.groupName === name) return;
      const names = state.snapshot.categories
        .map(group => group.name)
        .filter(groupName => groupName !== dragState.groupName);
      const index = names.indexOf(name);
      names.splice(index < 0 ? names.length : index, 0, dragState.groupName);
      const next = customizeBase();
      next.groupOrder = names;
      commitConfig(next);
    });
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
    for (const item of limited) {
      const cell = document.createElement('div');
      cell.className = 'mini-item';
      const name = document.createElement('span');
      name.className = 'mini-name';
      name.textContent = item.name;
      cell.append(makeIcon(item, 'mini'), name);
      frag.appendChild(cell);
    }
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
      ref.nameEl.textContent = displayName(group.name);
      ref.countEl.textContent = String(group.items.length);
      renderPreview(ref, group.items);
      gridEl.appendChild(ref.card);
    }
  }

  // ---------- 展开视图 ----------

  function renderExpanded(group) {
    overlayTitle.textContent = displayName(group.name);
    overlayCount.textContent = `${group.items.length} 项`;
    const count = group.items.length;
    let cols = Math.min(count || 1, MAX_COLS);
    if (count > cols && count % cols === 1 && cols > 1) cols -= 1;
    overlayGrid.style.gridTemplateColumns = `repeat(${cols}, ${COL_WIDTH}px)`;

    const frag = document.createDocumentFragment();
    if (count === 0) {
      const hint = document.createElement('div');
      hint.className = 'empty-hint';
      hint.textContent = '这个分组还没有项目。右键任意项目，选择“移到”这里。';
      frag.appendChild(hint);
    }
    for (const item of group.items) {
      const app = document.createElement('button');
      app.type = 'button';
      app.className = 'app';
      app.title = item.fileName;
      app.draggable = true;
      const name = document.createElement('span');
      name.className = 'app-name';
      name.textContent = item.name;
      app.append(makeIcon(item, 'app-icon'), name);
      app.addEventListener('click', () => {
        if (Date.now() < suppressClickUntil) return;
        Promise.resolve(window.organizer.openItem(item.path)).catch(() => {});
      });
      app.addEventListener('contextmenu', event => {
        event.preventDefault();
        event.stopPropagation();
        showItemMenu(item, group.name, event.clientX, event.clientY);
      });
      app.addEventListener('dragstart', event => {
        dragState = { type: 'item', fileName: item.fileName, groupName: group.name };
        suppressClickUntil = Date.now() + 500;
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', item.fileName);
        app.classList.add('dragging');
      });
      app.addEventListener('dragend', () => {
        app.classList.remove('dragging');
        clearDropTargets();
        dragState = null;
      });
      app.addEventListener('dragover', event => {
        if (!dragState || dragState.type !== 'item' || dragState.groupName !== group.name) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        app.classList.add('drop-target');
      });
      app.addEventListener('dragleave', () => app.classList.remove('drop-target'));
      app.addEventListener('drop', event => {
        event.preventDefault();
        app.classList.remove('drop-target');
        if (!dragState || dragState.type !== 'item' || dragState.groupName !== group.name || dragState.fileName === item.fileName) return;
        const names = group.items
          .map(entry => entry.fileName)
          .filter(fileName => fileName !== dragState.fileName);
        const index = names.indexOf(item.fileName);
        names.splice(index < 0 ? names.length : index, 0, dragState.fileName);
        const next = customizeBase();
        next.orders[group.name] = names;
        commitConfig(next);
      });
      frag.appendChild(app);
    }
    overlayGrid.replaceChildren(frag);
  }

  function expandCard(name) {
    const group = state.snapshot.categories.find(entry => entry.name === name);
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

  // ---------- 数据与事件 ----------

  function applyData(data) {
    if (!data) return;
    const wallpaper = data.wallpaperDataUrl || null;
    if (wallpaper !== state.wallpaper) {
      state.wallpaper = wallpaper;
      applyWallpaper(wallpaper);
    }
    if (data.config) state.config = data.config;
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
    if (!modal.hidden) return;
    if (!picker.hidden) {
      event.preventDefault();
      closePicker();
      return;
    }
    if (!ctxEl.hidden) {
      event.preventDefault();
      closeContextMenu();
      return;
    }
    if (state.expanded) {
      event.preventDefault();
      collapse();
    } else {
      window.organizer.hide();
    }
  });

  modalOk.addEventListener('click', () => closeModal(modalInput.value.trim()));
  modalCancel.addEventListener('click', () => closeModal(null));
  modalInput.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      closeModal(modalInput.value.trim());
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeModal(null);
    }
  });
  modal.addEventListener('click', event => {
    if (event.target === modal) closeModal(null);
  });
  pickerCancel.addEventListener('click', closePicker);
  picker.addEventListener('click', event => {
    if (event.target === picker) closePicker();
  });

  document.addEventListener('click', event => {
    if (!ctxEl.hidden && !within(event.target, '#ctx')) closeContextMenu();
  });
  document.addEventListener('scroll', closeContextMenu, true);

  document.addEventListener('contextmenu', event => {
    if (within(event.target, '#ctx') || within(event.target, '#modal')) return;
    if (within(event.target, '.card') || within(event.target, '.app')) return;
    if (within(event.target, '#overlay-panel')) return;
    event.preventDefault();
    showBackgroundMenu(event.clientX, event.clientY);
  });

  overlay.addEventListener('click', event => {
    if (event.target === overlay) collapse();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      resetToHome();
      closeContextMenu();
      closePicker();
      if (!modal.hidden) closeModal(null);
    } else {
      tick();
    }
  });

  window.organizer.onUpdate(payload => applyData(payload));
  window.organizer.onShow(() => {
    tick();
    collapse();
    closeContextMenu();
    load();
  });

  setInterval(() => {
    if (!document.hidden) tick();
  }, 60000);

  tick();
  load();
})();
