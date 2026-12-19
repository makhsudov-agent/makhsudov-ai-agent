'use strict';
/**
 * Makhsudov Agents - Live Activity Dashboard
 * Polls GET /api/activity?n=100 only while the activity view is active.
 * Renders events from { ok:true, events:[...] } with fields:
 *   id, at, type, action, status, title, detail, peer, direction
 */

const ActivityDashboard = (() => {
  const POLL_INTERVAL = 2500;
  const MAX_EVENTS = 100;

  // Module state
  let pollTimer = null;
  let isActive = false;
  let isLoading = false;
  let lastFetchAt = null;
  let lastError = null;
  let allEvents = [];
  let filters = { type: 'all', status: 'all', search: '' };

  // DOM refs (resolved lazily)
  const $ = (sel) => document.querySelector(sel);

  // ---------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------

  function init() {
    bindEvents();
    renderSkeleton();
  }

  function activate() {
    isActive = true;
    startPolling();
    fetchActivity();
  }

  function deactivate() {
    isActive = false;
    stopPolling();
  }

  function destroy() {
    deactivate();
    allEvents = [];
  }

  // ---------------------------------------------------------------
  // Polling
  // ---------------------------------------------------------------

  function startPolling() {
    stopPolling();
    pollTimer = setInterval(() => {
      if (isActive && !isLoading) fetchActivity();
    }, POLL_INTERVAL);
  }

  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  async function fetchActivity() {
    if (isLoading) return;
    isLoading = true;
    setLiveIndicator(true);

    try {
      // Use the global apiCall from app.js (proxied via main process per CSP)
      const res = await apiCall(`/api/activity?n=${MAX_EVENTS}`);

      if (res && res.ok && Array.isArray(res.events)) {
        allEvents = res.events;
        lastError = null;
        lastFetchAt = Date.now();
        render();
      } else {
        lastError = (res && res.error) || 'Server javob bermadi';
        renderError(lastError);
      }
    } catch (err) {
      lastError = err.message || 'Network xatosi';
      renderError(lastError);
    } finally {
      isLoading = false;
      setLiveIndicator(isActive && !lastError);
    }
  }

  // ---------------------------------------------------------------
  // Event binding
  // ---------------------------------------------------------------

  function bindEvents() {
    // Refresh button
    const refreshBtn = $('#btnActivityRefresh');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', () => {
        fetchActivity();
        if (typeof showToast === 'function') showToast('Faoliyat yangilandi', 'success');
      });
    }

    const settingsBtn = $('#btnActivitySettings');
    if (settingsBtn) {
      settingsBtn.addEventListener('click', () => {
        if (typeof switchView === 'function') switchView('settings');
      });
    }

    // Filter chips (type)
    const typeChips = document.querySelectorAll('[data-act-type]');
    typeChips.forEach((chip) => {
      chip.addEventListener('click', () => {
        filters.type = chip.getAttribute('data-act-type');
        typeChips.forEach((c) => c.classList.toggle('active', c === chip));
        render();
      });
    });

    // Filter chips (status)
    const statusChips = document.querySelectorAll('[data-act-status]');
    statusChips.forEach((chip) => {
      chip.addEventListener('click', () => {
        filters.status = chip.getAttribute('data-act-status');
        statusChips.forEach((c) => c.classList.toggle('active', c === chip));
        render();
      });
    });

    // Search input
    const searchInput = $('#actSearchInput');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        filters.search = e.target.value.trim().toLowerCase();
        render();
      });
    }

    // Retry button in error state (delegated)
    const feed = $('#actFeed');
    if (feed) {
      feed.addEventListener('click', (e) => {
        if (e.target.closest('#btnActivityRetry')) {
          fetchActivity();
        }
      });
    }
  }

  // ---------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------

  function renderSkeleton() {
    const feed = $('#actFeed');
    if (!feed) return;
    feed.innerHTML = `
      <div class="act-loading">
        <div class="act-skeleton"></div>
        <div class="act-skeleton"></div>
        <div class="act-skeleton"></div>
      </div>
    `;
  }

  function renderError(message) {
    const feed = $('#actFeed');
    if (!feed) return;
    feed.innerHTML = `
      <div class="act-error" role="alert">
        <div class="act-error-icon">⚠️</div>
        <div class="act-error-title">Faoliyatni yuklashda xato</div>
        <div class="act-error-desc">${escapeHtml(message)}</div>
        <button class="btn small act-error-retry" id="btnActivityRetry" type="button">🔄 Qayta urinish</button>
      </div>
    `;
    updateStats();
    updateFooter();
  }

  function render() {
    const feed = $('#actFeed');
    if (!feed) return;

    const filtered = getFilteredEvents();
    updateStats();
    updateFilterCounts();
    updateFooter();

    if (!allEvents.length) {
      feed.innerHTML = `
        <div class="act-empty">
          <div class="act-empty-icon">📭</div>
          <div class="act-empty-title">Hali faoliyat yo'q</div>
          <div class="act-empty-desc">Agentlar ishlay boshlaganda ularning harakatlari shu yerda živiy ko'rinadi.</div>
        </div>
      `;
      return;
    }

    if (!filtered.length) {
      feed.innerHTML = `
        <div class="act-empty">
          <div class="act-empty-icon">🔍</div>
          <div class="act-empty-title">Mos faoliyat topilmadi</div>
          <div class="act-empty-desc">Filtrlarni o'zgartiring yoki qidiruv so'zini tozalang.</div>
        </div>
      `;
      return;
    }

    feed.innerHTML = filtered.map(renderEvent).join('');
  }

  function renderEvent(event) {
    const status = normalizeStatus(event.status);
    const type = event.type || 'event';
    const icon = getEventIcon(type, status);
    const timeAgo = formatTimeAgo(event.at);
    const fullTime = formatFullTime(event.at);

    const badges = [];
    if (type && type !== 'event') {
      badges.push(`<span class="act-badge type">${escapeHtml(type)}</span>`);
    }
    badges.push(`<span class="act-badge status-${status}">${statusIcon(status)} ${escapeHtml(status)}</span>`);
    if (event.direction) {
      badges.push(`<span class="act-badge direction">${event.direction === 'in' ? '📥' : '📤'} ${escapeHtml(event.direction)}</span>`);
    }

    const metaItems = [];
    if (event.peer) {
      metaItems.push(`<span class="act-meta-item">👤 ${escapeHtml(event.peer)}</span>`);
    }
    if (event.action) {
      metaItems.push(`<span class="act-meta-item">⚡ ${escapeHtml(event.action)}</span>`);
    }

    return `
      <div class="act-event status-${status}" data-event-id="${escapeHtml(event.id || '')}">
        <div class="act-event-icon">${icon}</div>
        <div class="act-event-body">
          <div class="act-event-head">
            <span class="act-event-title">${escapeHtml(event.title || event.action || type)}</span>
            <span class="act-event-badges">${badges.join('')}</span>
          </div>
          ${event.detail ? `<div class="act-event-detail">${escapeHtml(event.detail)}</div>` : ''}
          ${metaItems.length ? `<div class="act-event-meta">${metaItems.join('')}</div>` : ''}
        </div>
        <div class="act-event-time">
          ${timeAgo}
          <span class="act-time-full">${fullTime}</span>
        </div>
      </div>
    `;
  }

  // ---------------------------------------------------------------
  // Filtering
  // ---------------------------------------------------------------

  function getFilteredEvents() {
    return allEvents.filter((event) => {
      if (filters.type !== 'all' && event.type !== filters.type) return false;
      if (filters.status !== 'all' && normalizeStatus(event.status) !== filters.status) return false;
      if (filters.search) {
        const haystack = [
          event.title, event.detail, event.action, event.peer, event.type
        ].filter(Boolean).join(' ').toLowerCase();
        if (!haystack.includes(filters.search)) return false;
      }
      return true;
    });
  }

  function updateFilterCounts() {
    // Count events per type
    const typeCounts = {};
    const statusCounts = {};
    for (const event of allEvents) {
      const t = event.type || 'other';
      const s = normalizeStatus(event.status);
      typeCounts[t] = (typeCounts[t] || 0) + 1;
      statusCounts[s] = (statusCounts[s] || 0) + 1;
    }

    document.querySelectorAll('[data-act-type]').forEach((chip) => {
      const type = chip.getAttribute('data-act-type');
      const countEl = chip.querySelector('.act-chip-count');
      if (countEl) {
        const count = type === 'all' ? allEvents.length : (typeCounts[type] || 0);
        countEl.textContent = count;
      }
    });

    document.querySelectorAll('[data-act-status]').forEach((chip) => {
      const status = chip.getAttribute('data-act-status');
      const countEl = chip.querySelector('.act-chip-count');
      if (countEl) {
        const count = status === 'all' ? allEvents.length : (statusCounts[status] || 0);
        countEl.textContent = count;
      }
    });
  }

  // ---------------------------------------------------------------
  // Stats & Footer
  // ---------------------------------------------------------------

  function updateStats() {
    const total = allEvents.length;
    const done = allEvents.filter((e) => normalizeStatus(e.status) === 'done').length;
    const running = allEvents.filter((e) => ['running', 'pending'].includes(normalizeStatus(e.status))).length;
    const errors = allEvents.filter((e) => ['error', 'failed'].includes(normalizeStatus(e.status))).length;

    setStatValue('actStatTotal', total);
    setStatValue('actStatDone', done);
    setStatValue('actStatRunning', running);
    setStatValue('actStatErrors', errors);
  }

  function setStatValue(id, value) {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  function updateFooter() {
    const countEl = $('#actFooterCount');
    if (countEl) {
      const filtered = getFilteredEvents().length;
      countEl.textContent = `${filtered} / ${allEvents.length} ta faoliyat`;
    }

    const timeEl = $('#actFooterTime');
    if (timeEl) {
      timeEl.textContent = lastFetchAt
        ? `So'nggi yangilanish: ${formatTimeAgo(lastFetchAt)}`
        : 'Yangilanmagan';
    }

    const liveDot = $('#actLiveDot');
    if (liveDot) {
      liveDot.classList.toggle('paused', !isActive || !!lastError);
    }
  }

  function setLiveIndicator(active) {
    const dot = $('#actLiveDot');
    if (dot) dot.classList.toggle('paused', !active);
  }

  // ---------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------

  function normalizeStatus(status) {
    const s = String(status || '').toLowerCase();
    if (['done', 'completed', 'success', 'ok'].includes(s)) return 'done';
    if (['running', 'in-progress', 'active', 'processing'].includes(s)) return 'running';
    if (['pending', 'queued', 'waiting'].includes(s)) return 'pending';
    if (['error', 'failed', 'fail'].includes(s)) return 'error';
    if (['cancelled', 'canceled'].includes(s)) return 'cancelled';
    if (s === 'info') return 'info';
    if (s === 'warning') return 'warning';
    return s || 'pending';
  }

  function getEventIcon(type, status) {
    if (status === 'done') return '✅';
    if (status === 'error' || status === 'failed') return '❌';
    if (status === 'running') return '⏳';
    if (status === 'cancelled') return '⏹';
    if (status === 'warning') return '⚠️';
    if (status === 'info') return 'ℹ️';

    const icons = {
      task: '📋',
      chat: '💬',
      code: '💻',
      design: '🎨',
      test: '🧪',
      deploy: '🚀',
      call: '📞',
      telegram: '💬',
      job: '📋',
      voice: '🎙️',
      system: '⚙️',
      api: '🔌',
    };
    return icons[type] || '📌';
  }

  function statusIcon(status) {
    const icons = {
      done: '✅',
      running: '⏳',
      pending: '⏸',
      error: '❌',
      cancelled: '⏹',
      warning: '⚠️',
      info: 'ℹ️',
    };
    return icons[status] || '•';
  }

  function formatTimeAgo(timestamp) {
    if (!timestamp) return '';
    const ts = typeof timestamp === 'number' ? timestamp : new Date(timestamp).getTime();
    if (isNaN(ts)) return '';
    const diff = Date.now() - ts;
    const sec = Math.floor(diff / 1000);
    if (sec < 60) return `${sec}s oldin`;
    const min = Math.floor(sec / 60);
    if (min < 60) return `${min}m oldin`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr}h oldin`;
    const day = Math.floor(hr / 24);
    return `${day}k oldin`;
  }

  function formatFullTime(timestamp) {
    if (!timestamp) return '';
    const d = new Date(timestamp);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleString('uz-UZ', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      day: '2-digit',
      month: '2-digit',
    });
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  // ---------------------------------------------------------------
  // Public exports
  // ---------------------------------------------------------------

  return {
    init,
    activate,
    deactivate,
    destroy,
    refresh: fetchActivity,
  };
})();

// Register globally for app.js to call
if (typeof window !== 'undefined') {
  window.ActivityDashboard = ActivityDashboard;
}
