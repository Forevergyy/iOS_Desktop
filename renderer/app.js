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
  const overlayPager = document.getElementById('overlay-pager');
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
  const appearanceEl = document.getElementById('appearance');
  const appearanceTitle = document.getElementById('appearance-title');
  const appearanceColors = document.getElementById('appearance-colors');
  const appearanceEmoji = document.getElementById('appearance-emoji');
  const appearanceCancel = document.getElementById('appearance-cancel');
  const settingsEl = document.getElementById('settings');
  const setEmoji = document.getElementById('set-emoji');
  const setLarge = document.getElementById('set-large');
  const setMono = document.getElementById('set-mono');
  const setAnim = document.getElementById('set-anim');
  const setAutostart = document.getElementById('set-autostart');
  const setHotkey = document.getElementById('set-hotkey');
  const setHotkeyApply = document.getElementById('set-hotkey-apply');
  const settingsClose = document.getElementById('settings-close');
  const libraryEl = document.getElementById('library');
  const librarySearch = document.getElementById('library-search');
  const libraryList = document.getElementById('library-list');
  const libraryIndex = document.getElementById('library-index');
  const libraryClose = document.getElementById('library-close');
  const openLibraryBtn = document.getElementById('open-library');
  const openSettingsBtn = document.getElementById('open-settings');
  const infoEl = document.getElementById('info');

  const BUILTIN = ['网盘', '游戏', '数学', '学业', '项目', '工具', '文档', '杂物'];
  const COL_WIDTH = 128;
  const PAGE_SIZE = 9;
  const PAGE_COOLDOWN_MS = 160;
  const WHEEL_THRESHOLD = 40;
  const COLORS = ['#f87171', '#fbbf24', '#34d399', '#60a5fa', '#a78bfa', '#f472b6', '#94a3b8', '#2dd4bf'];
  const EMOJIS = ['', '📚', '🧮', '🎮', '🧰', '💻', '☁️', '📄', '📦', '🎵', '🎨', '⭐'];

  const state = {
    wallpaper: null,
    snapshot: { version: 0, items: [], categories: [] },
    config: {
      hotkey: 'Control+Alt+Space',
      overrides: {},
      customGroups: [],
      orders: {},
      groupOrder: [],
      labels: {},
      hidden: [],
      settings: {},
      groupColors: {},
      groupEmoji: {},
    },
    cards: new Map(),
    expanded: null,
    fromRect: null,
    panelRect: null,
    anim: null,
    modalResolve: null,
    undoStack: [],
    library: { query: '', items: [], activeIndex: 0 },
    page: 0,
    expandedGroup: null,
  };

  let dragState = null;
  let suppressClickUntil = 0;
  let infoTimer = null;
  let itemDropHandled = false;

  // ---------- 基础 ----------

  function within(target, selector) {
    return target instanceof Element && Boolean(target.closest(selector));
  }

  function isTyping(target) {
    return target instanceof Element && Boolean(target.closest('input, textarea, [contenteditable]'));
  }

  function clearDropTargets() {
    for (const node of document.querySelectorAll('.drop-target')) node.classList.remove('drop-target');
  }

  function displayName(name) {
    return (state.config.labels && state.config.labels[name]) || name;
  }

  function allGroupNames() {
    return [...BUILTIN, ...(state.config.customGroups || []).map(group => group.name)];
  }

  function isBuiltin(name) {
    return BUILTIN.includes(name);
  }

  function settings() {
    return state.config.settings || {};
  }

  function applySettings() {
    const s = settings();
    document.body.classList.toggle('large-icons', Boolean(s.largeIcons));
    document.body.classList.toggle('monochrome-icons', Boolean(s.monochromeIcons));
    document.body.classList.toggle('hide-emoji', s.showEmoji === false);
    document.body.classList.toggle('no-animations', s.animations === false);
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
      hidden: [...(state.config.hidden || [])],
      settings: { ...settings() },
      groupColors: { ...(state.config.groupColors || {}) },
      groupEmoji: { ...(state.config.groupEmoji || {}) },
      hotkey: state.config.hotkey,
    };
  }

  async function commitConfig(next, options = {}) {
    if (options.pushUndo !== false) {
      state.undoStack.push(customizeBase());
      if (state.undoStack.length > 20) state.undoStack.shift();
    }
    try {
      const result = await window.organizer.updateConfig({
        customGroups: next.customGroups,
        overrides: next.overrides,
        orders: next.orders || {},
        groupOrder: next.groupOrder || [],
        labels: next.labels || {},
        hidden: next.hidden || [],
        settings: next.settings || {},
        groupColors: next.groupColors || {},
        groupEmoji: next.groupEmoji || {},
        hotkey: next.hotkey,
      });
      if (result && result.ok) {
        state.config = result.config;
        applySettings();
      }
    } catch (error) {
      console.error('[config]', error);
    }
  }

  // ---------- 壁纸与时钟 ----------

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

  function typeName(item) {
    if (item.kind === 'directory') return '文件夹';
    if (item.kind === 'shortcut') return '快捷方式';
    if (item.kind === 'exe') return '程序';
    if (item.kind === 'document') {
      const ext = String(item.ext || '').replace('.', '').toUpperCase();
      return ext ? `${ext} 文档` : '文档';
    }
    return '文件';
  }

  function formatSize(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    let value = bytes;
    let index = 0;
    while (value >= 1024 && index < units.length - 1) {
      value /= 1024;
      index += 1;
    }
    return `${value.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
  }

  // ---------- 悬停信息卡 ----------

  function hideInfo() {
    clearTimeout(infoTimer);
    infoEl.hidden = true;
  }

  function showInfo(item, x, y) {
    const rows = [
      ['类型', typeName(item)],
      ['大小', item.kind === 'directory' ? '—' : formatSize(item.size)],
      ['修改', new Date(item.mtimeMs).toLocaleString('zh-CN', { hour12: false })],
      ['位置', item.path],
      ['分组', item.groupName ? displayName(item.groupName) : (item.hidden ? '已隐藏' : '—')],
    ];
    infoEl.replaceChildren();
    const title = document.createElement('div');
    title.className = 'info-title';
    title.textContent = item.fileName || item.name;
    infoEl.appendChild(title);
    for (const [key, value] of rows) {
      const row = document.createElement('div');
      row.className = 'info-row';
      const keyEl = document.createElement('span');
      keyEl.className = 'info-key';
      keyEl.textContent = key;
      const valueEl = document.createElement('span');
      valueEl.className = 'info-value';
      valueEl.textContent = value;
      row.append(keyEl, valueEl);
      infoEl.appendChild(row);
    }
    infoEl.hidden = false;
    const width = infoEl.offsetWidth;
    const height = infoEl.offsetHeight;
    infoEl.style.left = `${Math.max(8, Math.min(x + 16, window.innerWidth - width - 8))}px`;
    infoEl.style.top = `${Math.max(8, Math.min(y + 16, window.innerHeight - height - 8))}px`;
  }

  function attachInfo(node, item) {
    node.addEventListener('mouseenter', event => {
      clearTimeout(infoTimer);
      infoTimer = setTimeout(() => showInfo(item, event.clientX, event.clientY), 420);
    });
    node.addEventListener('mouseleave', hideInfo);
    node.addEventListener('mousedown', hideInfo);
  }

  // ---------- 右键菜单 ----------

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
      { label: '全部项目', action: () => openLibrary('') },
      { label: settings().showEmoji === false ? '显示分组 emoji' : '隐藏分组 emoji', action: toggleEmoji },
      { label: '重新扫描桌面', action: () => window.organizer.refresh() },
      '-',
      { label: '退出', action: () => window.organizer.quit() },
    ]);
  }

  function showCardMenu(name, x, y) {
    const entries = [
      { label: '重命名分组…', action: () => renameGroup(name) },
      { label: '颜色与 emoji…', action: () => openAppearance(name) },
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
      { label: '复制路径', action: () => window.organizer.copyPath(item.path) },
      '-',
      { label: '移动到…', action: () => openMovePicker(item, groupName) },
      { label: '新建分组并移入…', action: () => createGroup(item) },
      item.hidden
        ? { label: '取消隐藏', action: () => setHidden(item, false) }
        : { label: '隐藏', action: () => setHidden(item, true) },
    ]);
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
    if (withItem) {
      delete next.overrides[withItem.fileName];
      next.hidden = next.hidden.filter(fileName => fileName !== withItem.fileName);
    }
    await commitConfig(next);
  }

  async function renameGroup(oldName) {
    const current = displayName(oldName);
    let name = await promptText(`重命名分组「${current}」`, current);
    if (name === null) return;
    name = name.trim();
    if (!name) return;
    const others = allGroupNames().filter(groupName => groupName !== oldName).map(displayName);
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
      const group = next.customGroups.find(entry => entry.name === oldName);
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
    next.hidden = next.hidden.filter(fileName => fileName !== item.fileName);
    if (isBuiltin(targetName)) {
      next.overrides[item.fileName] = targetName;
    } else {
      const group = next.customGroups.find(entry => entry.name === targetName);
      if (group && !group.items.includes(item.fileName)) group.items.push(item.fileName);
    }
    await commitConfig(next);
  }

  async function setHidden(item, hidden) {
    const next = customizeBase();
    const set = new Set(next.hidden);
    if (hidden) set.add(item.fileName);
    else set.delete(item.fileName);
    next.hidden = [...set];
    await commitConfig(next);
  }

  async function toggleEmoji() {
    const next = customizeBase();
    next.settings.showEmoji = settings().showEmoji === false;
    await commitConfig(next);
  }

  // ---------- 移动选择器 / 外观 ----------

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

  function openAppearance(groupName) {
    appearanceTitle.textContent = `「${displayName(groupName)}」外观`;
    appearanceColors.replaceChildren();
    const defaultBtn = document.createElement('button');
    defaultBtn.type = 'button';
    defaultBtn.className = 'swatch default';
    defaultBtn.textContent = '默认';
    defaultBtn.addEventListener('click', async () => {
      const next = customizeBase();
      delete next.groupColors[groupName];
      await commitConfig(next);
    });
    appearanceColors.appendChild(defaultBtn);
    for (const color of COLORS) {
      const swatch = document.createElement('button');
      swatch.type = 'button';
      swatch.className = 'swatch';
      swatch.style.background = color;
      swatch.addEventListener('click', async () => {
        const next = customizeBase();
        next.groupColors[groupName] = color;
        await commitConfig(next);
      });
      appearanceColors.appendChild(swatch);
    }
    appearanceEmoji.replaceChildren();
    for (const emoji of EMOJIS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'emoji-choice';
      button.textContent = emoji || '无';
      button.addEventListener('click', async () => {
        const next = customizeBase();
        if (emoji) next.groupEmoji[groupName] = emoji;
        else delete next.groupEmoji[groupName];
        await commitConfig(next);
      });
      appearanceEmoji.appendChild(button);
    }
    appearanceEl.hidden = false;
  }

  // ---------- 设置 ----------

  function openSettings() {
    const s = settings();
    setEmoji.checked = s.showEmoji !== false;
    setLarge.checked = Boolean(s.largeIcons);
    setMono.checked = Boolean(s.monochromeIcons);
    setAnim.checked = s.animations !== false;
    setAutostart.checked = Boolean(s.autostart);
    setHotkey.value = state.config.hotkey || '';
    settingsEl.hidden = false;
  }

  async function saveSettings() {
    const next = customizeBase();
    next.settings = {
      ...next.settings,
      showEmoji: setEmoji.checked,
      largeIcons: setLarge.checked,
      monochromeIcons: setMono.checked,
      animations: setAnim.checked,
      autostart: setAutostart.checked,
    };
    await commitConfig(next);
    applySettings();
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
    const emojiBadge = document.createElement('span');
    emojiBadge.className = 'emoji-badge';
    tile.append(preview, emojiBadge);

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
      if (!dragState) return;
      if (dragState.type !== 'group' && dragState.type !== 'mini') return;
      if (dragState.type === 'group' && dragState.groupName === name) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      card.classList.add('drop-target');
    });
    card.addEventListener('dragleave', () => card.classList.remove('drop-target'));
    card.addEventListener('drop', event => {
      event.preventDefault();
      card.classList.remove('drop-target');
      if (!dragState) return;
      if (dragState.type === 'group') {
        if (dragState.groupName === name) return;
        const names = state.snapshot.categories
          .map(group => group.name)
          .filter(groupName => groupName !== dragState.groupName);
        const index = names.indexOf(name);
        names.splice(index < 0 ? names.length : index, 0, dragState.groupName);
        const next = customizeBase();
        next.groupOrder = names;
        commitConfig(next);
      } else if (dragState.type === 'mini') {
        const item = (state.snapshot.items || []).find(entry => entry.fileName === dragState.fileName);
        if (!item || item.groupName === name) return;
        moveItemTo(item, name);
      }
    });
    return { card, preview, nameEl, countEl, emojiBadge, signature: '' };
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
      cell.draggable = true;
      const name = document.createElement('span');
      name.className = 'mini-name';
      name.textContent = item.name;
      cell.append(makeIcon(item, 'mini'), name);
      cell.addEventListener('dragstart', event => {
        event.stopPropagation();
        dragState = { type: 'mini', fileName: item.fileName };
        suppressClickUntil = Date.now() + 500;
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', item.fileName);
      });
      cell.addEventListener('dragend', () => {
        clearDropTargets();
        dragState = null;
      });
      attachInfo(cell, item);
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
      ref.emojiBadge.textContent = (state.config.groupEmoji || {})[group.name] || '';
      const color = (state.config.groupColors || {})[group.name];
      if (color) ref.card.style.setProperty('--group-color', color);
      else ref.card.style.removeProperty('--group-color');
      renderPreview(ref, group.items);
      gridEl.appendChild(ref.card);
    }
  }

  // ---------- 展开视图 ----------

  function animationDuration(fallback) {
    return settings().animations === false ? 0 : fallback;
  }

  function pageCount() {
    const total = state.expandedGroup ? state.expandedGroup.items.length : 0;
    return Math.max(1, Math.ceil(total / PAGE_SIZE));
  }

  function changePage(delta) {
    if (!state.expanded) return false;
    const next = state.page + delta;
    if (next < 0 || next >= pageCount()) return false;
    state.page = next;
    renderExpandedPage();
    return true;
  }

  function renderExpandedPage() {
    const group = state.expandedGroup;
    if (!group) return;
    const total = group.items.length;
    const pages = pageCount();
    state.page = Math.max(0, Math.min(state.page, pages - 1));
    const start = state.page * PAGE_SIZE;
    const items = group.items.slice(start, start + PAGE_SIZE);
    const cols = Math.max(1, Math.min(items.length, 3));
    overlayGrid.style.gridTemplateColumns = `repeat(${cols}, ${COL_WIDTH}px)`;
    overlayCount.textContent = `${total} 项 · 第 ${state.page + 1}/${pages} 页`;

    const frag = document.createDocumentFragment();
    if (total === 0) {
      const hint = document.createElement('div');
      hint.className = 'empty-hint';
      hint.textContent = '这个分组还没有项目。右键任意项目，选择“移动到…”这里。';
      frag.appendChild(hint);
    }
    for (const item of items) {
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
        itemDropHandled = false;
        suppressClickUntil = Date.now() + 500;
        document.body.classList.add('item-dragging');
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', item.fileName);
        app.classList.add('dragging');
      });
      app.addEventListener('dragend', event => {
        app.classList.remove('dragging');
        clearDropTargets();
        document.body.classList.remove('item-dragging');
        const wasItem = Boolean(dragState && dragState.type === 'item');
        const panel = overlayPanel.getBoundingClientRect();
        const outside = event.clientX < panel.left || event.clientX > panel.right
          || event.clientY < panel.top || event.clientY > panel.bottom;
        const handled = itemDropHandled;
        itemDropHandled = false;
        dragState = null;
        if (wasItem && !handled && outside) collapse();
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
        if (!dragState || dragState.type !== 'item' || dragState.groupName !== group.name) return;
        if (dragState.fileName === item.fileName) return;
        const names = group.items
          .map(entry => entry.fileName)
          .filter(fileName => fileName !== dragState.fileName);
        const index = names.indexOf(item.fileName);
        names.splice(index < 0 ? names.length : index, 0, dragState.fileName);
        const next = customizeBase();
        next.orders[group.name] = names;
        itemDropHandled = true;
        commitConfig(next);
      });
      attachInfo(app, item);
      frag.appendChild(app);
    }
    overlayGrid.replaceChildren(frag);

    overlayPager.replaceChildren();
    if (pages > 1) {
      for (let index = 0; index < pages; index += 1) {
        const dot = document.createElement('button');
        dot.type = 'button';
        dot.className = 'pager-dot';
        if (index === state.page) dot.classList.add('active');
        dot.setAttribute('aria-label', `第 ${index + 1} 页`);
        dot.addEventListener('click', () => {
          state.page = index;
          renderExpandedPage();
        });
        overlayPager.appendChild(dot);
      }
    }
  }

  function renderExpanded(group) {
    state.expandedGroup = group;
    state.page = 0;
    overlayTitle.textContent = displayName(group.name);
    renderExpandedPage();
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
        duration: animationDuration(240),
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
    overlayPager.replaceChildren();
    state.expanded = null;
    state.expandedGroup = null;
    state.page = 0;
    state.anim = null;
    state.fromRect = null;
  }

  function collapse() {
    if (!state.expanded) return;
    const from = state.fromRect;
    const to = state.panelRect;
    if (!from || !to || settings().animations === false) {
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
    overlayPager.replaceChildren();
    state.expanded = null;
    state.expandedGroup = null;
    state.page = 0;
    state.fromRect = null;
  }

  // ---------- 全部项目 / 搜索 ----------

  function initialOf(item) {
    if (item.initial) return item.initial;
    const first = String(item.name || '').charAt(0).toUpperCase();
    return /^[A-Z]$/.test(first) ? first : '#';
  }

  function pinyinOf(item) {
    return item.pinyin || String(item.name || '').toLowerCase();
  }

  function itemMatches(item, query) {
    if (!query) return true;
    const needle = query.toLowerCase();
    return String(item.name || '').toLowerCase().includes(needle)
      || String(item.fileName || '').toLowerCase().includes(needle)
      || pinyinOf(item).includes(needle);
  }

  function buildLibraryItem(item, index) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'library-item';
    button.dataset.index = String(index);
    const name = document.createElement('span');
    name.className = 'lib-name';
    name.textContent = item.name;
    button.append(makeIcon(item, 'lib-icon'), name);
    if (item.hidden) {
      const tag = document.createElement('span');
      tag.className = 'lib-tag';
      tag.textContent = '已隐藏';
      button.appendChild(tag);
    }
    button.addEventListener('click', () => window.organizer.openItem(item.path));
    button.addEventListener('contextmenu', event => {
      event.preventDefault();
      event.stopPropagation();
      showItemMenu(item, item.groupName || '', event.clientX, event.clientY);
    });
    attachInfo(button, item);
    return button;
  }

  function renderLibrary() {
    const query = state.library.query.trim();
    const all = (state.snapshot.items || []).filter(item => itemMatches(item, query));
    const byName = (a, b) => String(a.name).localeCompare(String(b.name), 'zh-CN');
    const ordered = [];
    libraryList.replaceChildren();
    libraryIndex.replaceChildren();

    if (!query) {
      const groups = new Map();
      for (const item of all) {
        const key = initialOf(item);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(item);
      }
      const letters = [...groups.keys()].sort((a, b) => (a === '#' ? 1 : b === '#' ? -1 : a.localeCompare(b)));
      for (const letter of letters) {
        const items = groups.get(letter).sort(byName);
        const section = document.createElement('div');
        section.className = 'library-section';
        const head = document.createElement('div');
        head.className = 'library-letter';
        head.textContent = letter;
        const grid = document.createElement('div');
        grid.className = 'library-grid';
        for (const item of items) {
          grid.appendChild(buildLibraryItem(item, ordered.length));
          ordered.push(item);
        }
        section.append(head, grid);
        libraryList.appendChild(section);
        const indexButton = document.createElement('button');
        indexButton.type = 'button';
        indexButton.className = 'library-index-letter';
        indexButton.textContent = letter;
        indexButton.addEventListener('click', () => section.scrollIntoView({ block: 'start', behavior: 'smooth' }));
        libraryIndex.appendChild(indexButton);
      }
    } else {
      const grid = document.createElement('div');
      grid.className = 'library-grid';
      for (const item of all.sort(byName)) {
        grid.appendChild(buildLibraryItem(item, ordered.length));
        ordered.push(item);
      }
      libraryList.appendChild(grid);
    }

    state.library.items = ordered;
    state.library.activeIndex = Math.min(state.library.activeIndex, Math.max(ordered.length - 1, 0));
    highlightLibraryActive();
  }

  function highlightLibraryActive() {
    const nodes = libraryList.querySelectorAll('.library-item');
    nodes.forEach((node, index) => {
      node.classList.toggle('active', index === state.library.activeIndex);
    });
    const active = nodes[state.library.activeIndex];
    if (active) active.scrollIntoView({ block: 'nearest' });
  }

  function openLibrary(query = '') {
    libraryEl.hidden = false;
    librarySearch.value = query;
    state.library.query = query;
    state.library.activeIndex = 0;
    renderLibrary();
    librarySearch.focus();
  }

  function closeLibrary() {
    libraryEl.hidden = true;
  }

  // ---------- 键盘 ----------

  function nearestNode(nodes, current, direction) {
    const rect = current.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let best = null;
    let bestScore = Infinity;
    for (const node of nodes) {
      if (node === current) continue;
      const r = node.getBoundingClientRect();
      const dx = r.left + r.width / 2 - cx;
      const dy = r.top + r.height / 2 - cy;
      const horizontal = direction === 'left' || direction === 'right';
      if (direction === 'right' && dx <= 4) continue;
      if (direction === 'left' && dx >= -4) continue;
      if (direction === 'down' && dy <= 4) continue;
      if (direction === 'up' && dy >= -4) continue;
      const primary = horizontal ? Math.abs(dx) : Math.abs(dy);
      const secondary = horizontal ? Math.abs(dy) : Math.abs(dx);
      const score = primary + secondary * 2;
      if (score < bestScore) {
        bestScore = score;
        best = node;
      }
    }
    return best;
  }

  function moveFocus(selector, direction) {
    const nodes = [...document.querySelectorAll(selector)];
    if (nodes.length === 0) return;
    const current = nodes.includes(document.activeElement) ? document.activeElement : null;
    if (!current) {
      nodes[0].focus();
      return;
    }
    const next = nearestNode(nodes, current, direction);
    if (next) next.focus();
  }

  function anyPanelOpen() {
    return !modal.hidden || !picker.hidden || !appearanceEl.hidden
      || !settingsEl.hidden || !libraryEl.hidden;
  }

  // ---------- 数据 ----------

  function applyData(data) {
    if (!data) return;
    const wallpaper = data.wallpaperDataUrl || null;
    if (wallpaper !== state.wallpaper) {
      state.wallpaper = wallpaper;
      applyWallpaper(wallpaper);
    }
    if (data.config) state.config = data.config;
    applySettings();
    const snapshot = data.snapshot || { version: 0, categories: [] };
    state.snapshot = snapshot;
    renderHome(snapshot.categories || []);
    if (!libraryEl.hidden) renderLibrary();
    if (state.expanded) {
      const group = snapshot.categories.find(item => item.name === state.expanded);
      if (group) {
        state.expandedGroup = group;
        state.page = Math.min(state.page, pageCount() - 1);
        renderExpandedPage();
      } else {
        resetToHome();
      }
    }
  }

  async function load() {
    try {
      applyData(await window.organizer.getData());
    } catch (error) {
      console.error('[data]', error);
    }
  }

  // ---------- 事件 ----------

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      if (!modal.hidden) return;
      if (!picker.hidden) { event.preventDefault(); closePicker(); return; }
      if (!appearanceEl.hidden) { event.preventDefault(); appearanceEl.hidden = true; return; }
      if (!settingsEl.hidden) { event.preventDefault(); settingsEl.hidden = true; return; }
      if (!libraryEl.hidden) { event.preventDefault(); closeLibrary(); return; }
      if (!ctxEl.hidden) { event.preventDefault(); closeContextMenu(); return; }
      if (state.expanded) {
        event.preventDefault();
        collapse();
      } else {
        window.organizer.hide();
      }
      return;
    }

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      if (isTyping(event.target) || anyPanelOpen() || state.expanded) return;
      const previous = state.undoStack.pop();
      if (previous) {
        event.preventDefault();
        commitConfig(previous, { pushUndo: false });
      }
      return;
    }

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
      if (isTyping(event.target) || anyPanelOpen()) return;
      event.preventDefault();
      openLibrary('');
      return;
    }

    if (anyPanelOpen() || isTyping(event.target)) return;

    if (state.expanded && (event.key === 'PageDown' || event.key === 'PageUp')) {
      event.preventDefault();
      changePage(event.key === 'PageDown' ? 1 : -1);
      return;
    }

    if (event.key.startsWith('Arrow')) {
      const direction = event.key.slice(5).toLowerCase();
      if (state.expanded) {
        event.preventDefault();
        moveFocus('#overlay-grid .app', direction);
      } else if (!ctxEl.hidden) {
        return;
      } else {
        event.preventDefault();
        moveFocus('#grid .card', direction);
      }
      return;
    }

    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      openLibrary(event.key);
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

  appearanceCancel.addEventListener('click', () => { appearanceEl.hidden = true; });
  appearanceEl.addEventListener('click', event => {
    if (event.target === appearanceEl) appearanceEl.hidden = true;
  });

  settingsClose.addEventListener('click', () => { settingsEl.hidden = true; });
  settingsEl.addEventListener('click', event => {
    if (event.target === settingsEl) settingsEl.hidden = true;
  });
  for (const checkbox of [setEmoji, setLarge, setMono, setAnim, setAutostart]) {
    checkbox.addEventListener('change', saveSettings);
  }
  setHotkeyApply.addEventListener('click', async () => {
    const value = setHotkey.value.trim();
    if (!value) return;
    const next = customizeBase();
    next.hotkey = value;
    await commitConfig(next);
  });

  openLibraryBtn.addEventListener('click', () => openLibrary(''));
  openSettingsBtn.addEventListener('click', openSettings);

  libraryClose.addEventListener('click', closeLibrary);
  libraryEl.addEventListener('click', event => {
    if (event.target === libraryEl) closeLibrary();
  });
  librarySearch.addEventListener('input', () => {
    state.library.query = librarySearch.value;
    state.library.activeIndex = 0;
    renderLibrary();
  });
  librarySearch.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeLibrary();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
      event.preventDefault();
      state.library.activeIndex = Math.min(state.library.activeIndex + 1, Math.max(state.library.items.length - 1, 0));
      highlightLibraryActive();
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
      event.preventDefault();
      state.library.activeIndex = Math.max(state.library.activeIndex - 1, 0);
      highlightLibraryActive();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const item = state.library.items[state.library.activeIndex];
      if (item) window.organizer.openItem(item.path);
    }
  });

  document.addEventListener('click', event => {
    if (!ctxEl.hidden && !within(event.target, '#ctx')) closeContextMenu();
  });
  document.addEventListener('scroll', closeContextMenu, true);

  document.addEventListener('contextmenu', event => {
    if (within(event.target, '#ctx') || within(event.target, '#modal')) return;
    if (within(event.target, '.card') || within(event.target, '.app') || within(event.target, '.library-item')) return;
    if (within(event.target, '#overlay-panel')) return;
    event.preventDefault();
    showBackgroundMenu(event.clientX, event.clientY);
  });

  overlay.addEventListener('click', event => {
    if (event.target === overlay) collapse();
  });

  function cardUnderPoint(x, y) {
    overlay.classList.add('overlay-pe-none');
    const element = document.elementFromPoint(x, y);
    overlay.classList.remove('overlay-pe-none');
    return element instanceof Element ? element.closest('.card') : null;
  }

  overlay.addEventListener('dragover', event => {
    if (!state.expanded || !dragState || dragState.type !== 'item') return;
    const panel = overlayPanel.getBoundingClientRect();
    const inside = event.clientX >= panel.left && event.clientX <= panel.right
      && event.clientY >= panel.top && event.clientY <= panel.bottom;
    if (inside) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const card = cardUnderPoint(event.clientX, event.clientY);
    clearDropTargets();
    if (card) card.classList.add('drop-target');
  });

  overlay.addEventListener('drop', event => {
    if (!state.expanded || !dragState || dragState.type !== 'item') return;
    const panel = overlayPanel.getBoundingClientRect();
    const inside = event.clientX >= panel.left && event.clientX <= panel.right
      && event.clientY >= panel.top && event.clientY <= panel.bottom;
    if (inside) return;
    event.preventDefault();
    itemDropHandled = true;
    const card = cardUnderPoint(event.clientX, event.clientY);
    const item = (state.snapshot.items || []).find(entry => entry.fileName === dragState.fileName);
    if (card && item && card.dataset.name && item.groupName !== card.dataset.name) {
      moveItemTo(item, card.dataset.name);
    }
    collapse();
  });

  let wheelAccum = 0;
  let wheelLockUntil = 0;
  overlay.addEventListener('wheel', event => {
    if (!state.expanded) return;
    event.preventDefault();
    const now = Date.now();
    if (now < wheelLockUntil) {
      wheelAccum = 0;
      return;
    }
    wheelAccum += event.deltaY;
    if (Math.abs(wheelAccum) < WHEEL_THRESHOLD) return;
    const direction = wheelAccum > 0 ? 1 : -1;
    wheelAccum = 0;
    if (changePage(direction)) wheelLockUntil = now + PAGE_COOLDOWN_MS;
  }, { passive: false });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      resetToHome();
      hideInfo();
      closeContextMenu();
      closePicker();
      closeLibrary();
      appearanceEl.hidden = true;
      settingsEl.hidden = true;
      if (!modal.hidden) closeModal(null);
    } else {
      tick();
    }
  });

  window.organizer.onUpdate(payload => applyData(payload));
  window.organizer.onShow(() => {
    tick();
    collapse();
    hideInfo();
    closeContextMenu();
    closePicker();
    closeLibrary();
    appearanceEl.hidden = true;
    settingsEl.hidden = true;
    load();
  });

  setInterval(() => {
    if (!document.hidden) tick();
  }, 60000);

  tick();
  load();
})();
