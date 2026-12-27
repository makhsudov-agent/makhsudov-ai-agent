/* Global, navigation-independent Telegram audio player. */
(() => {
  'use strict';
  const Core = window.AccountPlayerCore;
  if (!Core || typeof document === 'undefined') return;
  const byId = (id) => document.getElementById(id);
  const audio = byId('accountPlayerAudio');
  const root = byId('accountPlayer');
  if (!audio || !root) return;

  const refs = {
    toggle: byId('accountPlayerToggle'), toggleFull: byId('accountPlayerToggleFull'),
    previous: byId('accountPlayerPrevious'), next: byId('accountPlayerNext'),
    expand: byId('accountPlayerExpand'), close: byId('accountPlayerClose'),
    title: byId('accountPlayerTitle'), subtitle: byId('accountPlayerSubtitle'),
    fullTitle: byId('accountPlayerFullTitle'), fullSubtitle: byId('accountPlayerFullSubtitle'),
    full: byId('accountPlayerFull'), progress: byId('accountPlayerProgress'),
    time: byId('accountPlayerTime'), volume: byId('accountPlayerVolume'),
    rate: byId('accountPlayerRate'), shuffle: byId('accountPlayerShuffle'),
    repeat: byId('accountPlayerRepeat'), queue: byId('accountPlayerQueue'),
  };
  const queue = new Core.PlayerQueue();
  const PREFS_KEY = 'telegram.accountPlayer.preferences.v1';
  let loadGeneration = 0;
  let queueSignature = '';
  let expanded = false;

  function readPreferences() {
    try { return JSON.parse(window.localStorage?.getItem(PREFS_KEY) || '{}') || {}; }
    catch { return {}; }
  }
  function savePreferences() {
    try {
      window.localStorage?.setItem(PREFS_KEY, JSON.stringify({
        volume: audio.volume, rate: audio.playbackRate,
        shuffle: queue.shuffle, repeat: queue.repeat,
      }));
    } catch { /* private mode / storage unavailable */ }
  }
  function toast(message, type = 'error') {
    if (typeof window.showToast === 'function') window.showToast(message, type);
  }
  function setText(node, value) { if (node) node.textContent = String(value ?? ''); }
  function setHidden(node, hidden) { if (node) node.hidden = !!hidden; }
  function duration() {
    const value = Number(audio.duration);
    return Number.isFinite(value) && value > 0 ? value : Number(queue.current()?.duration) || 0;
  }
  function renderProgress() {
    const total = duration();
    const at = Math.max(0, Number(audio.currentTime) || 0);
    if (refs.progress) {
      refs.progress.max = String(total || 0);
      refs.progress.value = String(Math.min(at, total || at));
      refs.progress.disabled = !total;
    }
    setText(refs.time, `${Core.formatTime(at)} / ${Core.formatTime(total)}`);
  }
  function renderQueue() {
    if (!refs.queue) return;
    const signature = `${queue.index}:${queue.items.map((item) => item.id).join('|')}`;
    if (signature === queueSignature) return;
    queueSignature = signature;
    refs.queue.textContent = '';
    if (!queue.items.length) {
      const empty = document.createElement('p');
      empty.className = 'account-player-empty';
      empty.textContent = 'Queue bo‘sh. Telegram audio xabarini bosing.';
      refs.queue.appendChild(empty);
      return;
    }
    queue.items.forEach((item, index) => {
      const row = document.createElement('div');
      row.className = `account-player-queue-row${index === queue.index ? ' active' : ''}`;
      const open = document.createElement('button');
      open.type = 'button';
      open.dataset.playerIndex = String(index);
      open.title = item.title;
      const label = document.createElement('span');
      label.textContent = item.title;
      open.appendChild(label);
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.dataset.playerRemove = item.id;
      remove.title = 'Queue-dan olib tashlash';
      remove.setAttribute('aria-label', `Queue-dan olib tashlash: ${item.title}`);
      remove.textContent = '×';
      row.append(open, remove);
      refs.queue.appendChild(row);
    });
  }
  function render() {
    const item = queue.current();
    setHidden(root, !item);
    if (!item) { queueSignature = ''; renderQueue(); return; }
    setText(refs.title, item.title);
    setText(refs.subtitle, item.subtitle || item.kind);
    setText(refs.fullTitle, item.title);
    setText(refs.fullSubtitle, item.subtitle || item.kind);
    const playing = !audio.paused && !audio.ended;
    if (refs.toggle) refs.toggle.textContent = playing ? '⏸' : '▶';
    if (refs.toggleFull) refs.toggleFull.textContent = playing ? '⏸' : '▶';
    if (refs.shuffle) {
      refs.shuffle.classList.toggle('active', queue.shuffle);
      refs.shuffle.setAttribute('aria-pressed', String(queue.shuffle));
    }
    if (refs.repeat) {
      refs.repeat.dataset.repeat = queue.repeat;
      refs.repeat.textContent = queue.repeat === 'one' ? '↻ 1' : queue.repeat === 'all' ? '↻ ∞' : '↻';
      refs.repeat.title = `Repeat: ${queue.repeat}`;
    }
    if (refs.rate) refs.rate.value = String(audio.playbackRate);
    if (refs.volume) refs.volume.value = String(audio.volume);
    renderProgress();
    renderQueue();
  }

  function updateMediaSession(item) {
    const session = navigator.mediaSession;
    if (!session || !item?.id) return;
    try {
      if (typeof window.MediaMetadata === 'function') {
        session.metadata = new window.MediaMetadata({
          title: item.title, artist: item.subtitle || 'Telegram',
          album: item.kind || 'Telegram account',
          artwork: item.artwork ? [{ src: item.artwork, sizes: '512x512', type: 'image/png' }] : [],
        });
      }
      session.playbackState = audio.paused ? 'paused' : 'playing';
      if (typeof session.setPositionState === 'function' && duration() > 0) {
        session.setPositionState({ duration: duration(), playbackRate: audio.playbackRate || 1, position: Math.min(audio.currentTime || 0, duration()) });
      }
    } catch { /* Media Session is optional */ }
  }

  async function resolveItem(item) {
    if (item.src) return item;
    if (typeof item.load !== 'function') throw new Error('Audio yuklanmadi');
    const loaded = await item.load();
    if (!loaded || typeof loaded !== 'object') throw new Error('Audio manbasi qaytarilmadi');
    const normalized = Core.normalizeItem({ ...item, ...loaded, load: item.load });
    item.src = normalized.src;
    item.mime = normalized.mime || item.mime;
    item.duration = normalized.duration || item.duration;
    return item;
  }

  async function loadCurrent(autoplay = true) {
    const item = queue.current();
    if (!item) return;
    const generation = ++loadGeneration;
    render();
    try {
      await resolveItem(item);
      if (generation !== loadGeneration || queue.current()?.id !== item.id) return;
      audio.src = item.src;
      audio.volume = Number.isFinite(Number(audio.volume)) ? audio.volume : 1;
      audio.playbackRate = Number.isFinite(Number(audio.playbackRate)) ? audio.playbackRate : 1;
      if (typeof audio.load === 'function') audio.load();
      updateMediaSession(item);
      render();
      if (autoplay) await audio.play();
    } catch (error) {
      if (generation !== loadGeneration) return;
      toast(error?.message || 'Audio oynatilmaydi', 'error');
      render();
    }
  }

  function play(item, items = null) {
    const normalized = Core.normalizeItem(item);
    if (Array.isArray(items) && items.length) {
      const all = items.map((row) => Core.normalizeItem(row));
      const at = all.findIndex((row) => row.id === normalized.id);
      if (at < 0) all.unshift(normalized);
      else all[at] = normalized;
      queue.set(all, normalized.id);
    } else {
      const at = queue.items.findIndex((row) => row.id === normalized.id);
      if (at < 0) queue.add(normalized);
      else queue.items[at] = normalized;
      queue.index = at < 0 ? queue.items.length - 1 : at;
    }
    return loadCurrent(true);
  }

  function enqueue(item) {
    const normalized = Core.normalizeItem(item);
    const hadCurrent = !!queue.current();
    queue.add(normalized);
    if (!hadCurrent) loadCurrent(false);
    else renderQueue();
    return normalized;
  }

  function toggle() {
    if (!queue.current()) {
      if (queue.items.length) loadCurrent(true);
      return;
    }
    if (audio.paused) {
      audio.play().catch((error) => toast(error?.message || 'Audio oynatilmaydi', 'error'));
    } else audio.pause();
  }
  function resume() {
    if (!queue.current() || !audio.paused) return;
    audio.play().catch((error) => toast(error?.message || 'Audio oynatilmaydi', 'error'));
  }
  function pause() { audio.pause(); }
  function next(auto = false) {
    const item = queue.next(auto === true);
    if (!item) { audio.pause(); render(); return; }
    loadCurrent(true);
  }
  function previous() {
    if ((Number(audio.currentTime) || 0) > 3) { audio.currentTime = 0; renderProgress(); return; }
    const item = queue.previous();
    if (item) loadCurrent(true);
  }
  function seek(value) {
    const total = duration();
    if (!total) return;
    audio.currentTime = Math.max(0, Math.min(total, Number(value) || 0));
    renderProgress();
  }
  function setVolume(value) {
    audio.volume = Math.max(0, Math.min(1, Number(value) || 0));
    savePreferences(); renderProgress();
  }
  function setRate(value) {
    const rate = Number(value);
    if (![0.5, 0.75, 1, 1.25, 1.5, 2].includes(rate)) return;
    audio.playbackRate = rate;
    savePreferences(); render();
  }
  function setShuffle(value) { queue.setShuffle(value); savePreferences(); renderQueue(); render(); }
  function setRepeat(value) { queue.setRepeat(value); savePreferences(); render(); }
  function open() { expanded = true; setHidden(refs.full, false); root.classList.add('expanded'); }
  function close() { expanded = false; setHidden(refs.full, true); root.classList.remove('expanded'); }
  function stop() {
    loadGeneration += 1;
    audio.pause();
    queue.set([]);
    audio.removeAttribute('src');
    if (typeof audio.load === 'function') audio.load();
    close(); render();
  }
  function remove(id) {
    const current = queue.current()?.id === String(id);
    queue.remove(id);
    if (current) {
      audio.pause();
      if (queue.current()) loadCurrent(false);
      else { audio.removeAttribute('src'); if (typeof audio.load === 'function') audio.load(); }
    }
    queueSignature = '';
    render();
  }
  function getState() {
    return {
      current: queue.current() ? { id: queue.current().id, title: queue.current().title, kind: queue.current().kind } : null,
      items: queue.items.map((item) => ({ id: item.id, title: item.title, kind: item.kind })),
      playing: !audio.paused && !audio.ended, volume: audio.volume, rate: audio.playbackRate,
      shuffle: queue.shuffle, repeat: queue.repeat, expanded,
    };
  }

  refs.toggle?.addEventListener('click', toggle);
  refs.toggleFull?.addEventListener('click', toggle);
  refs.previous?.addEventListener('click', previous);
  refs.next?.addEventListener('click', () => next(false));
  refs.expand?.addEventListener('click', open);
  refs.close?.addEventListener('click', close);
  refs.progress?.addEventListener('input', (event) => seek(event.target.value));
  refs.volume?.addEventListener('input', (event) => setVolume(event.target.value));
  refs.rate?.addEventListener('change', (event) => setRate(event.target.value));
  refs.shuffle?.addEventListener('click', () => setShuffle(!queue.shuffle));
  refs.repeat?.addEventListener('click', () => setRepeat(queue.repeat === 'off' ? 'all' : queue.repeat === 'all' ? 'one' : 'off'));
  refs.queue?.addEventListener('click', (event) => {
    const removeButton = event.target.closest?.('[data-player-remove]');
    if (removeButton) { remove(removeButton.dataset.playerRemove); return; }
    const openButton = event.target.closest?.('[data-player-index]');
    if (openButton) {
      queue.index = Number(openButton.dataset.playerIndex);
      queueSignature = '';
      loadCurrent(true);
    }
  });

  ['play', 'pause', 'ended', 'volumechange', 'ratechange'].forEach((name) => {
    audio.addEventListener(name, () => { render(); updateMediaSession(queue.current() || {}); });
  });
  audio.addEventListener('timeupdate', () => { renderProgress(); updateMediaSession(queue.current() || {}); });
  audio.addEventListener('error', () => {
    if (!queue.current()) return;
    toast('Audio formatini oynatish mumkin emas yoki fayl buzilgan.', 'error');
    render();
  });

  if (navigator.mediaSession) {
    try {
      navigator.mediaSession.setActionHandler('play', resume);
      navigator.mediaSession.setActionHandler('pause', pause);
      navigator.mediaSession.setActionHandler('previoustrack', previous);
      navigator.mediaSession.setActionHandler('nexttrack', () => next(false));
      navigator.mediaSession.setActionHandler('stop', stop);
    } catch { /* unsupported action */ }
  }
  document.addEventListener('keydown', (event) => {
    if (!queue.current() || event.altKey !== true || /INPUT|TEXTAREA|SELECT/.test(event.target?.tagName || '')) return;
    if (event.code === 'KeyP') { event.preventDefault(); toggle(); }
    else if (event.code === 'ArrowRight') { event.preventDefault(); next(false); }
    else if (event.code === 'ArrowLeft') { event.preventDefault(); previous(); }
  });

  const preferences = readPreferences();
  if (Number.isFinite(Number(preferences.volume))) audio.volume = Math.max(0, Math.min(1, Number(preferences.volume)));
  if ([0.5, 0.75, 1, 1.25, 1.5, 2].includes(Number(preferences.rate))) audio.playbackRate = Number(preferences.rate);
  queue.setShuffle(preferences.shuffle === true);
  queue.setRepeat(preferences.repeat);
  render();

  window.AccountPlayer = { play, enqueue, toggle, resume, pause, next, previous, seek, setVolume, setRate, setShuffle, setRepeat, open, close, stop, remove, getState };
})();
