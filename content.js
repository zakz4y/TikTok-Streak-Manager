// TikTok Streak Manager - Content Script v3.3.0
// Selector DOM persis dari DevTools + MutationObserver waitForHeaderChange
// @username-based identity + Grup Streak support + Auto-Reload-before-Scan

(function () {
  if (window.__TIKTOK_STREAK_MANAGER_LOADED) return;
  window.__TIKTOK_STREAK_MANAGER_LOADED = true;

  console.log('[TikTok Streak Manager v3.3.0] Content script loaded on:', window.location.href);

  // ==========================================
  // STATE
  // ==========================================
  let executionState = {
    isRunning: false,
    stopRequested: false,
    currentStep: 0,
    totalSteps: 0,
    currentContact: '',
    lastLog: 'Siap',
    logType: 'info'
  };

  let activeSleepResolve = null;
  let activeSleepTimer = null;

  // ==========================================
  // UTILITIES
  // ==========================================
  function getRandomDelay(minSec, maxSec) {
    return Math.floor(Math.random() * ((maxSec - minSec) * 1000 + 1)) + minSec * 1000;
  }

  function sleep(ms) {
    if (executionState.stopRequested) return Promise.resolve();
    return new Promise((resolve) => {
      activeSleepResolve = resolve;
      activeSleepTimer = setTimeout(() => {
        activeSleepTimer = null;
        activeSleepResolve = null;
        resolve();
      }, ms);
    });
  }

  function wakeActiveSleep() {
    if (activeSleepTimer !== null) { clearTimeout(activeSleepTimer); activeSleepTimer = null; }
    if (typeof activeSleepResolve === 'function') {
      const fn = activeSleepResolve; activeSleepResolve = null; fn();
    }
  }

  async function waitForElement(getterFn, timeoutMs = 5000, intervalMs = 150) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (executionState.stopRequested) return null;
      const el = getterFn();
      if (el) return el;
      await sleep(intervalMs);
    }
    return getterFn();
  }

  function updateState(partial) {
    executionState = { ...executionState, ...partial };
    try { chrome.storage.local.set({ streakExecutionState: executionState }); } catch (e) {}
    try { chrome.runtime.sendMessage({ action: 'STATUS_UPDATE', state: executionState }).catch(() => {}); } catch (e) {}
  }

  function isVisibleElement(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function isTimestampOrCount(text) {
    if (!text) return true;
    const t = text.trim();
    if (!t) return true;
    if (/^\d+\+?$/.test(t)) return true;
    if (/^\d+[mhdws]$/i.test(t)) return true;
    if (/^\d+\s?(menit|jam|hari|minggu|detik|min|hr|sec)s?(\s?(lalu|ago))?$/i.test(t)) return true;
    if (/^\d{1,2}[:.]?\d{2}(\s?[AP]M)?$/i.test(t)) return true;
    if (/^\d{1,2}\/\d{1,2}(\/\d{2,4})?$/.test(t)) return true;
    if (/^(yesterday|today|kemarin|hari ini|baru saja|just now|now|senin|selasa|rabu|kamis|jumat|sabtu|minggu|mon|tue|wed|thu|fri|sat|sun)$/i.test(t)) return true;
    if (/^[·•\-|]+$/.test(t)) return true;
    return false;
  }

  // ==========================================
  // EXACT DOM SELECTORS (dari DevTools TikTok)
  // ==========================================

  // Area ruang obrolan kanan
  const CHATBOX_SEL      = '[data-e2e="dm-new-chatbox"]';
  // Header identity lawan bicara (class partial match)
  const HEADER_WRAPPER   = '[class*="DivChatHeaderContentWrapper"]';
  const HEADER_FALLBACK  = '[class*="DivChatHeader"] [role="link"]';
  // Input box pesan (bottom area)
  const INPUT_SEL        = '[data-e2e="dm-new-chat_bottom"] [contenteditable="true"]';
  // Fallback input selectors
  const INPUT_FALLBACKS  = [
    '[data-e2e="message-input-area"] [contenteditable="true"]',
    'div[contenteditable="true"][data-slate-editor="true"]',
    'div[contenteditable="true"][role="textbox"]',
    'div[contenteditable="true"]'
  ];

  // ==========================================
  // HEADER IDENTITY (selector persis)
  // ==========================================

  /**
   * Baca innerText dari DivChatHeaderContentWrapper, pecah per baris,
   * ekstrak @username (Kasus A) atau nama grup (Kasus B).
   *
   * Returns { id, label, type } atau null jika belum siap.
   */
  function readHeaderIdentity(ownUsername = '') {
    const chatbox = document.querySelector(CHATBOX_SEL);
    if (!chatbox) return null;

    // Prioritas 1: DivChatHeaderContentWrapper
    let wrapper = chatbox.querySelector(HEADER_WRAPPER);

    // Prioritas 2: role="link" di dalam DivChatHeader (fallback)
    if (!wrapper) {
      wrapper = chatbox.querySelector(HEADER_FALLBACK);
    }

    if (!wrapper || !isVisibleElement(wrapper)) return null;

    const rawText = (wrapper.innerText || wrapper.textContent || '').trim();
    if (!rawText) return null;

    const lines = rawText.split(/\n+/).map(l => l.trim()).filter(Boolean);
    const cleanOwn = (ownUsername || '').toLowerCase().trim();

    // Kasus A: cari baris yang diawali @
    for (const line of lines) {
      const m = line.match(/^@([a-zA-Z0-9._]{1,40})$/);
      if (m && m[1]) {
        const handle = m[1].toLowerCase();
        if (cleanOwn && handle === cleanOwn) continue;
        return { id: `@${handle}`, label: `@${handle}`, type: 'user' };
      }
    }

    // Kasus B: tidak ada @username → grup chat
    // Ambil baris pertama yang bermakna sebagai nama grup
    for (const line of lines) {
      if (line.startsWith('@')) continue;
      if (isTimestampOrCount(line)) continue;
      if (line.length < 1 || line.length > 100) continue;
      return { id: `group:${line}`, label: `👥 ${line}`, type: 'group' };
    }

    return null;
  }

  /**
   * Snapshot teks header saat ini untuk deteksi perpindahan chat.
   * Gunakan innerText dari HEADER_WRAPPER di dalam CHATBOX_SEL.
   */
  function getHeaderSnapshot() {
    const chatbox = document.querySelector(CHATBOX_SEL);
    if (!chatbox) return '';
    const wrapper = chatbox.querySelector(HEADER_WRAPPER) || chatbox.querySelector(HEADER_FALLBACK);
    if (!wrapper) return '';
    return (wrapper.innerText || wrapper.textContent || '').trim();
  }

  /**
   * Tunggu header chatbox berubah dari `previousSnapshot` menggunakan
   * MutationObserver (atau fallback polling 100ms), max `timeout` ms.
   * Returns true jika berubah, false jika timeout.
   */
  function waitForHeaderChange(previousSnapshot, timeout = 3000) {
    return new Promise((resolve) => {
      const chatbox = document.querySelector(CHATBOX_SEL);
      if (!chatbox) {
        // Fallback: polling
        return resolveFallback();
      }

      let done = false;
      let timer = null;

      function finish(result) {
        if (done) return;
        done = true;
        if (timer) { clearTimeout(timer); timer = null; }
        if (observer) { observer.disconnect(); }
        resolve(result);
      }

      function checkChanged() {
        const current = getHeaderSnapshot();
        if (current && current !== previousSnapshot) finish(true);
      }

      const observer = new MutationObserver(() => checkChanged());
      observer.observe(chatbox, { subtree: true, childList: true, characterData: true, attributes: false });

      timer = setTimeout(() => finish(false), timeout);

      // Also do an immediate check in case MutationObserver fires async
      checkChanged();

      function resolveFallback() {
        const start = Date.now();
        const interval = setInterval(() => {
          if (executionState.stopRequested || Date.now() - start > timeout) {
            clearInterval(interval);
            resolve(false);
            return;
          }
          const current = getHeaderSnapshot();
          if (current && current !== previousSnapshot) {
            clearInterval(interval);
            resolve(true);
          }
        }, 100);
      }
    });
  }

  // ==========================================
  // LEFT SIDEBAR HELPERS
  // ==========================================

  function isLeftSidebarItem(el) {
    if (!el || el.offsetParent === null) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && rect.left < window.innerWidth * 0.35 && rect.top > 60;
  }

  async function ensureSidebarVisible() {
    if (getLeftSidebarItems().length > 0) return;
    const toggleSelectors = [
      'button[aria-label*="back" i]', 'button[aria-label*="kembali" i]',
      '[data-e2e*="back" i]', 'button[aria-label*="chat" i]', 'button[aria-label*="message" i]'
    ];
    for (const sel of toggleSelectors) {
      const btn = document.querySelector(sel);
      if (btn && isVisibleElement(btn)) {
        const r = btn.getBoundingClientRect();
        if (r.left < window.innerWidth * 0.45 && r.top >= 65 && r.top < 180) {
          btn.click();
          await sleep(600);
          if (getLeftSidebarItems().length > 0) return;
        }
      }
    }
  }

  function getLeftSidebarItems() {
    let matched = [];

    // 1. e2e selectors
    for (const sel of ['[data-e2e="chat-list-item"]', '[data-e2e="conversation-item"]', '[data-e2e*="chat-item"]']) {
      const items = Array.from(document.querySelectorAll(sel)).filter(isLeftSidebarItem);
      if (items.length > 0) { matched = items; break; }
    }

    // 2. List container children
    if (matched.length === 0) {
      const containers = document.querySelectorAll('[data-e2e="chat-list"], [data-e2e="conversation-list"], div[role="list"], ul[role="list"]');
      for (const container of containers) {
        if (!isLeftSidebarItem(container)) continue;
        let items = Array.from(container.querySelectorAll('[role="listitem"], li')).filter(isLeftSidebarItem);
        if (!items.length) {
          items = Array.from(container.children).filter(el => {
            if (!isLeftSidebarItem(el)) return false;
            const r = el.getBoundingClientRect();
            return r.height >= 45 && r.height <= 130 && r.width >= 150 && el.textContent.trim().length > 0;
          });
        }
        if (items.length > 0) { matched = items; break; }
      }
    }

    // 3. Class pattern
    if (matched.length === 0) {
      const classItems = Array.from(document.querySelectorAll(
        'div[class*="DivItemWrapper"], div[class*="DivChatItem"], div[class*="ChatItem"], div[class*="ConversationItem"], li[class*="ChatItem"]'
      )).filter(el => {
        if (!isLeftSidebarItem(el)) return false;
        const r = el.getBoundingClientRect();
        return r.height >= 45 && r.height <= 130 && r.width >= 150;
      });
      if (classItems.length > 0) matched = classItems;
    }

    // 4. Structural heuristic: scrollable sidebar with avatar rows
    if (matched.length === 0) {
      for (const el of document.querySelectorAll('div, ul, section, aside')) {
        const rect = el.getBoundingClientRect();
        if (el.offsetParent === null || rect.left >= window.innerWidth * 0.35 || rect.width < 180 || rect.height < 180) continue;
        const style = window.getComputedStyle(el);
        if (!['auto', 'scroll', 'overlay'].includes(style.overflowY) && el.scrollHeight <= el.clientHeight) continue;
        const candidates = Array.from(el.querySelectorAll(':scope > div, :scope > ul > li, :scope > div > div'));
        const validRows = candidates.filter(row => {
          if (!isLeftSidebarItem(row)) return false;
          const r = row.getBoundingClientRect();
          if (r.height < 48 || r.height > 125 || r.width < 160) return false;
          return !!row.querySelector('img, [class*="Avatar" i], [data-e2e*="avatar" i]') && row.textContent.trim().length > 0;
        });
        if (validRows.length >= 1) {
          const topLevel = validRows.filter(row => !validRows.some(o => o !== row && o.contains(row)));
          if (topLevel.length > 0) { matched = topLevel; break; }
        }
      }
    }

    return matched.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
  }

  // Label tampilan di sidebar row (untuk tracking skip — BUKAN identity)
  function extractSidebarLabel(itemElement) {
    if (!itemElement) return '';
    for (const sel of [
      '[data-e2e="chat-item-title"]', '[data-e2e*="nickname" i]', '[data-e2e*="title" i]',
      'p[class*="Nickname" i]', 'span[class*="Nickname" i]', 'p[class*="InfoNickname" i]',
      'p[class*="Title" i]', 'span[class*="Title" i]', 'h3', 'h4'
    ]) {
      const el = itemElement.querySelector(sel);
      if (el && el.textContent.trim() && !isTimestampOrCount(el.textContent)) return el.textContent.trim();
    }
    const aria = itemElement.getAttribute('aria-label');
    if (aria) {
      const cleaned = aria.replace(/^(chat with|obrolan dengan)\s+/i, '').trim();
      if (cleaned && !isTimestampOrCount(cleaned)) return cleaned;
    }
    const walker = document.createTreeWalker(itemElement, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const p = node.parentElement;
        if (!p) return NodeFilter.FILTER_REJECT;
        const tag = p.tagName.toLowerCase();
        if (tag === 'script' || tag === 'style' || tag === 'svg') return NodeFilter.FILTER_REJECT;
        const text = node.textContent.trim();
        if (!text || text.length > 60 || isTimestampOrCount(text)) return NodeFilter.FILTER_SKIP;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    const node = walker.nextNode();
    return node ? node.textContent.trim() : '';
  }

  // Username akun sendiri dari navbar global (rect.top < 70)
  function getLoggedInUsername() {
    for (const link of document.querySelectorAll('a[href*="/@"]')) {
      const r = link.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.top < 70) {
        const m = (link.getAttribute('href') || '').match(/\/@([^/?#]+)/);
        if (m && m[1]) return m[1].trim().toLowerCase();
      }
    }
    return '';
  }

  function getSidebarScrollContainer() {
    const items = getLeftSidebarItems();
    if (items.length > 0) {
      let parent = items[0].parentElement;
      while (parent && parent !== document.body) {
        const r = parent.getBoundingClientRect();
        if (parent.scrollHeight > parent.clientHeight && r.width > 0 && r.width < window.innerWidth * 0.40) return parent;
        parent = parent.parentElement;
      }
    }
    for (const sel of ['[data-e2e="chat-list"]', '[data-e2e="conversation-list"]', '[data-e2e="chat-list-box"]', 'div[role="list"]']) {
      const el = document.querySelector(sel);
      if (el && isVisibleElement(el)) {
        const r = el.getBoundingClientRect();
        if (r.left < window.innerWidth * 0.40 && r.width < window.innerWidth * 0.40 && el.scrollHeight > el.clientHeight) return el;
      }
    }
    return null;
  }

  // ==========================================
  // INDEX-BASED SIDEBAR ITEM FINDER
  // ==========================================

  /**
   * Cari item sidebar berdasarkan index virtual (data-index).
   * Jika belum ada di DOM, scroll [class*="DivListContainer"] bertahap
   * (scrollTop += 280, jeda 350ms, max 15x) sampai elemen muncul.
   * Returns elemen atau null jika tidak ditemukan.
   */
  async function getConversationItemByIndex(idx) {
    const sel = `[data-index="${idx}"] [data-e2e="dm-new-conversation-item"]`;
    const existing = document.querySelector(sel);
    if (existing) return existing;

    const container = document.querySelector('[class*="DivListContainer"]');
    if (!container) return null;

    for (let attempt = 0; attempt < 15; attempt++) {
      container.scrollTop += 280;
      await sleep(350);
      const found = document.querySelector(sel);
      if (found) return found;
    }
    return null;
  }

  // ==========================================
  // RIGHT CHAT HEADER READER
  // ==========================================

  /**
   * Baca innerText dari [data-e2e="dm-new-chatbox"] [class*="DivChatHeaderContentWrapper"].
   * - Ada baris diawali '@' → { id: "@handle", label: "@handle", type: "user", checked: true }
   * - Tidak ada '@'        → { id: "group:nama", label: "👥 nama", type: "group", checked: true }
   * Returns null jika elemen belum ada / teks kosong.
   */
  function readRightChatHeader() {
    const chatbox = document.querySelector('[data-e2e="dm-new-chatbox"]');
    if (!chatbox) return null;
    const wrapper = chatbox.querySelector('[class*="DivChatHeaderContentWrapper"]');
    if (!wrapper || !isVisibleElement(wrapper)) return null;

    const rawText = (wrapper.innerText || wrapper.textContent || '').trim();
    if (!rawText) return null;

    const lines = rawText.split(/\n+/).map(l => l.trim()).filter(Boolean);

    // Kasus A: ada baris diawali '@'
    for (const line of lines) {
      const m = line.match(/^(@[a-zA-Z0-9._]{1,40})$/);
      if (m && m[1]) {
        const handle = m[1].toLowerCase();
        return { id: handle, label: handle, type: 'user', checked: true };
      }
    }

    // Kasus B: tidak ada '@' → grup
    for (const line of lines) {
      if (line.startsWith('@')) continue;
      if (isTimestampOrCount(line)) continue;
      if (line.length < 1 || line.length > 100) continue;
      return { id: `group:${line}`, label: `👥 ${line}`, type: 'group', checked: true };
    }

    return null;
  }

  // ==========================================
  // MESSAGE INPUT & SEND (selector persis)
  // ==========================================

  function getMessageInput() {
    // Selector persis dari DevTools
    const exact = document.querySelector(INPUT_SEL);
    if (exact && isVisibleElement(exact) && exact.getAttribute('contenteditable') !== 'false') return exact;

    // Fallbacks
    for (const sel of INPUT_FALLBACKS) {
      for (const el of document.querySelectorAll(sel)) {
        if (isVisibleElement(el) && el.getAttribute('contenteditable') !== 'false') return el;
      }
    }
    return null;
  }

  function getSendButton() {
    for (const sel of ['[data-e2e="message-send-button"]', 'button[aria-label*="send" i]', 'button[aria-label*="kirim" i]']) {
      for (const btn of document.querySelectorAll(sel)) {
        if (isVisibleElement(btn)) return btn;
      }
    }
    const area = document.querySelector('[data-e2e="dm-new-chat_bottom"]') ||
                 document.querySelector('[data-e2e="message-input-area"]') ||
                 document.querySelector('form');
    if (area) {
      for (const btn of area.querySelectorAll('button[type="submit"], button:has(svg), [role="button"]:has(svg)')) {
        if (isVisibleElement(btn)) return btn;
      }
    }
    return null;
  }

  async function insertTextSafely(inputBox, text) {
    if (!inputBox) return;

    if (inputBox.tagName === 'TEXTAREA' || inputBox.tagName === 'INPUT') {
      inputBox.click(); inputBox.focus();
      await sleep(400);
      const proto = inputBox.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(inputBox, text); else inputBox.value = text;
      inputBox.dispatchEvent(new Event('input', { bubbles: true }));
      inputBox.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }

    // Simulate click + focus
    const opts = { bubbles: true, cancelable: true, view: window };
    inputBox.dispatchEvent(new MouseEvent('mousedown', opts));
    inputBox.dispatchEvent(new MouseEvent('mouseup', opts));
    inputBox.click();
    inputBox.focus();
    await sleep(500);
    if (executionState.stopRequested) return;

    // Select all existing content
    try {
      const sel = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(inputBox);
      sel.removeAllRanges();
      sel.addRange(range);
    } catch (e) {}

    // Paste via ClipboardEvent + DataTransfer
    try {
      const dt = new DataTransfer();
      dt.setData('text/plain', text);
      inputBox.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
    } catch (e) {}
  }

  // ==========================================
  // FEATURE 1: SEQUENTIAL CLICK-TO-SCAN TOP N
  // ==========================================
  async function scrapeTopChats(limit = 27) {
    if (executionState.isRunning) throw new Error('Proses lain sedang berjalan.');

    const targetLimit = Math.max(1, Math.min(200, parseInt(limit, 10) || 27));

    updateState({
      isRunning: true, stopRequested: false,
      currentStep: 0, totalSteps: targetLimit, currentContact: '',
      lastLog: `🔍 Memulai sequential scan ${targetLimit} chat teratas...`, logType: 'info'
    });

    await ensureSidebarVisible();

    const sidebarContainer = document.querySelector('[class*="DivListContainer"]');
    if (sidebarContainer) { sidebarContainer.scrollTop = 0; await sleep(300); }

    const collectedList = [];
    const seenIds = new Set();

    try {
      for (let idx = 0; idx < targetLimit && !executionState.stopRequested; idx++) {
        const item = await getConversationItemByIndex(idx);
        if (!item) {
          updateState({ lastLog: `⚠️ Item index ${idx} tidak ditemukan, scan berhenti.`, logType: 'warn' });
          break;
        }

        const prevSnapshot = getHeaderSnapshot();
        try { item.click(); } catch (e) {}

        // Polling tunggu header berubah (100ms interval, max 3000ms)
        const deadline = Date.now() + 3000;
        while (Date.now() < deadline && !executionState.stopRequested) {
          await sleep(100);
          const cur = getHeaderSnapshot();
          if (cur && cur !== prevSnapshot) break;
        }

        if (executionState.stopRequested) break;

        // Baca identity dari header kanan
        let identity = readRightChatHeader();

        // Polling singkat jika masih null
        if (!identity) {
          const t0 = Date.now();
          while (Date.now() - t0 < 500 && !identity && !executionState.stopRequested) {
            await sleep(100);
            identity = readRightChatHeader();
          }
        }

        if (executionState.stopRequested) break;

        if (identity) {
          const idKey = identity.id.toLowerCase();
          if (!seenIds.has(idKey)) {
            seenIds.add(idKey);
            collectedList.push({ id: identity.id, label: identity.label, type: identity.type, checked: true });
            updateState({
              currentStep: collectedList.length,
              currentContact: identity.label,
              lastLog: `🔍 Scanning ${collectedList.length}/${targetLimit}: ${identity.label}`,
              logType: 'info'
            });
          }
        }
      }
    } finally {
      if (sidebarContainer) sidebarContainer.scrollTop = 0;
    }

    // Persist ke storage dengan backward-compat merge
    if (collectedList.length > 0) {
      try {
        const stored = await chrome.storage.local.get(['streakContacts']);
        const existing = Array.isArray(stored.streakContacts) ? stored.streakContacts : [];
        const merged = [];
        const seen = new Set();

        for (const sc of collectedList) {
          const key = sc.id.toLowerCase();
          if (!key || seen.has(key)) continue;
          seen.add(key);
          const prev = existing.find(c => {
            const cid = (c?.id || '').toLowerCase().trim();
            const cu = (c?.username || '').replace(/^@/, '').toLowerCase().trim();
            return cid === key || (sc.type === 'user' && cu && `@${cu}` === sc.id.toLowerCase());
          });
          merged.push({ id: sc.id, label: sc.label, type: sc.type, checked: prev && prev.checked !== undefined ? !!prev.checked : true });
        }

        for (const c of existing) {
          const cid = (c?.id || (c?.username ? `@${c.username}` : '') || '').toLowerCase().trim();
          if (cid && !seen.has(cid)) {
            seen.add(cid);
            if (c.id && c.type && c.label) {
              merged.push({ id: c.id, label: c.label, type: c.type, checked: c.checked !== undefined ? !!c.checked : true });
            } else if (c.username) {
              merged.push({ id: `@${c.username}`, label: `@${c.username}`, type: 'user', checked: c.checked !== undefined ? !!c.checked : true });
            } else if (c.displayName) {
              merged.push({ id: `group:${c.displayName}`, label: `👥 ${c.displayName}`, type: 'group', checked: c.checked !== undefined ? !!c.checked : true });
            }
          }
        }

        await chrome.storage.local.set({ streakContacts: merged });
      } catch (e) { console.error('[TSM] Error saving contacts:', e); }
    }

    // Final state
    if (executionState.stopRequested) {
      updateState({ isRunning: false, stopRequested: false, lastLog: `⏹ Scan dihentikan (${collectedList.length}/${targetLimit} kontak).`, logType: 'warn' });
    } else if (collectedList.length === 0) {
      updateState({ isRunning: false, stopRequested: false, lastLog: 'Tidak ada kontak ditemukan. Pastikan halaman chat TikTok sudah termuat.', logType: 'warn' });
    } else if (reachedBottom && collectedList.length < targetLimit) {
      updateState({ isRunning: false, stopRequested: false, currentStep: collectedList.length, totalSteps: collectedList.length, lastLog: `✅ Daftar chat mencapai bawah (${collectedList.length}/${targetLimit}).`, logType: 'success' });
    } else {
      updateState({ isRunning: false, stopRequested: false, currentStep: collectedList.length, totalSteps: collectedList.length, lastLog: `✅ Scan selesai! ${collectedList.length} kontak terkumpul.`, logType: 'success' });
    }

    return collectedList;
  }

  // ==========================================
  // FEATURE 2: SEND WITH CLICK-AND-VERIFY
  // ==========================================
  async function startStreakSending(rawContacts, message) {
    if (executionState.isRunning) { console.warn('[TSM] Pengiriman sedang berjalan.'); return; }
    if (!rawContacts || rawContacts.length === 0) {
      updateState({ lastLog: 'Tidak ada kontak target yang dipilih.', logType: 'warn' }); return;
    }
    if (!message || !message.trim()) {
      updateState({ lastLog: 'Pesan streak tidak boleh kosong.', logType: 'warn' }); return;
    }

    // Normalize targets → { id (lowercase), label, type }
    const checkedTargets = rawContacts.map(raw => {
      if (typeof raw === 'string') {
        const clean = raw.trim();
        if (clean.startsWith('group:')) {
          const name = clean.slice(6).trim();
          return { id: `group:${name}`.toLowerCase(), label: `👥 ${name}`, type: 'group' };
        }
        const handle = (clean.startsWith('@') ? clean : `@${clean}`).toLowerCase();
        return { id: handle, label: clean.startsWith('@') ? clean : `@${clean}`, type: 'user' };
      }
      if (raw && raw.id) return { id: raw.id.toLowerCase().trim(), label: raw.label || raw.id, type: raw.type || 'user' };
      const u = (raw.username || '').replace(/^@/, '').trim();
      if (u) return { id: `@${u.toLowerCase()}`, label: `@${u}`, type: 'user' };
      const d = (raw.displayName || raw.name || '').trim();
      return { id: `group:${d.toLowerCase()}`, label: `👥 ${d}`, type: 'group' };
    }).filter(t => t && t.id);

    updateState({
      isRunning: true, stopRequested: false,
      currentStep: 0, totalSteps: checkedTargets.length, currentContact: '',
      lastLog: `Memulai pengiriman ke ${checkedTargets.length} target terpilih...`, logType: 'info'
    });

    await ensureSidebarVisible();

    const ownUsername = getLoggedInUsername();
    const sidebarContainer = getSidebarScrollContainer();
    if (sidebarContainer) { sidebarContainer.scrollTop = 0; await sleep(300); }

    const sentTargetIds = new Set();
    const visitedItems = new WeakSet();
    const visitedSidebarLabels = new Set();
    let noNewScrollCount = 0;

    while (sentTargetIds.size < checkedTargets.length && !executionState.stopRequested) {
      const items = getLeftSidebarItems();
      let nextItem = null;

      for (const item of items) {
        if (visitedItems.has(item)) continue;
        const sLabel = (extractSidebarLabel(item) || '').toLowerCase().trim();
        if (sLabel && visitedSidebarLabels.has(sLabel)) { visitedItems.add(item); continue; }
        nextItem = item;
        break;
      }

      if (!nextItem) {
        if (!sidebarContainer || sidebarContainer.scrollHeight <= sidebarContainer.clientHeight) break;
        const prevTop = sidebarContainer.scrollTop;
        sidebarContainer.scrollTop += 300;
        await sleep(700);
        if (executionState.stopRequested) break;
        if (Math.abs(sidebarContainer.scrollTop - prevTop) < 5) noNewScrollCount++;
        else noNewScrollCount = 0;
        if (noNewScrollCount >= 2) break;
        continue;
      }

      visitedItems.add(nextItem);
      const sidebarLabel = extractSidebarLabel(nextItem).toLowerCase().trim();
      if (sidebarLabel) visitedSidebarLabels.add(sidebarLabel);

      const prevSnapshot = getHeaderSnapshot();
      try { nextItem.click(); } catch (err) {}

      // Tunggu header chatbox berubah (MutationObserver, max 3s)
      await waitForHeaderChange(prevSnapshot, 3000);
      if (executionState.stopRequested) break;

      // Verifikasi identity lawan bicara
      let identity = readHeaderIdentity(ownUsername);

      // Jika null, coba polling singkat 400ms
      if (!identity) {
        const t0 = Date.now();
        while (Date.now() - t0 < 400 && !identity && !executionState.stopRequested) {
          await sleep(100);
          identity = readHeaderIdentity(ownUsername);
        }
      }

      if (executionState.stopRequested) break;

      const activeId = identity ? identity.id.toLowerCase() : '';
      const activeLabel = identity ? identity.label : (extractSidebarLabel(nextItem) || 'Unknown');

      // Cocokkan dengan target yang belum terkirim
      const targetMatch = checkedTargets.find(t => t.id === activeId && !sentTargetIds.has(t.id));

      if (!targetMatch) {
        updateState({ lastLog: `⏭ Melewati ${activeLabel} (tidak dicentang / bukan target).`, logType: 'info' });
        continue;
      }

      // Target COCOK → tunggu input box siap
      const inputEl = await waitForElement(getMessageInput, 4500, 150);
      if (executionState.stopRequested) break;
      if (!inputEl) {
        updateState({ lastLog: `⚠️ Kolom chat tidak tersedia untuk ${activeLabel}. Melewati...`, logType: 'warn' });
        sentTargetIds.add(targetMatch.id);
        continue;
      }

      // Paste pesan
      await insertTextSafely(inputEl, message);
      if (executionState.stopRequested) break;

      await sleep(600);
      if (executionState.stopRequested) break;

      // Klik tombol kirim atau Enter
      const sendBtn = getSendButton();
      const isBtnDisabled = !sendBtn || sendBtn.disabled || sendBtn.getAttribute('aria-disabled') === 'true';
      if (sendBtn && !isBtnDisabled) {
        sendBtn.click();
      } else {
        inputEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
      }

      // Fallback Enter jika pesan masih ada
      await sleep(500);
      const remaining = inputEl.tagName === 'TEXTAREA' || inputEl.tagName === 'INPUT'
        ? inputEl.value.trim()
        : (inputEl.innerText || inputEl.textContent || '').replace(/\u200B/g, '').trim();
      if (!executionState.stopRequested && remaining.includes(message)) {
        inputEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
        await sleep(400);
      }

      sentTargetIds.add(targetMatch.id);
      updateState({
        currentStep: sentTargetIds.size,
        currentContact: activeLabel,
        lastLog: `[${sentTargetIds.size}/${checkedTargets.length}] ✅ Streak terkirim ke: ${activeLabel}`,
        logType: 'success'
      });

      if (sentTargetIds.size >= checkedTargets.length) break;

      // Delay antar kontak
      if (!executionState.stopRequested) {
        if (sentTargetIds.size % 10 === 0) {
          const cd = getRandomDelay(15.0, 25.0);
          updateState({ lastLog: `[${sentTargetIds.size}/${checkedTargets.length}] ☕ Istirahat anti-spam ${(cd / 1000).toFixed(1)}s...`, logType: 'info' });
          await sleep(cd);
        } else {
          const bd = getRandomDelay(5.0, 9.0);
          updateState({ lastLog: `[${sentTargetIds.size}/${checkedTargets.length}] Jeda aman ${(bd / 1000).toFixed(1)}s sebelum lanjut...`, logType: 'info' });
          await sleep(bd);
        }
      }
    }

    if (executionState.stopRequested) {
      updateState({ isRunning: false, stopRequested: false, lastLog: `⏹ Pengiriman dihentikan pada ${sentTargetIds.size}/${checkedTargets.length} target.`, logType: 'warn' });
    } else {
      updateState({ isRunning: false, stopRequested: false, currentStep: sentTargetIds.size, lastLog: `🎉 Selesai! Streak terkirim ke ${sentTargetIds.size}/${checkedTargets.length} target.`, logType: 'success' });
    }
  }

  function stopSending() {
    if (executionState.isRunning) {
      executionState.stopRequested = true;
      wakeActiveSleep();
      updateState({ lastLog: 'Menghentikan pengiriman streak...', logType: 'warn' });
    }
  }

  // ==========================================
  // AUTO-RELOAD BEFORE SCAN: check on page load
  // ==========================================
  async function checkPendingScan() {
    try {
      const data = await chrome.storage.local.get(['pendingScan']);
      const pending = data.pendingScan;
      if (!pending || pending.active !== true) return;

      // Reset flag agar tidak loop
      await chrome.storage.local.set({ pendingScan: { active: false, limit: pending.limit } });

      const limit = parseInt(pending.limit, 10) || 27;
      console.log(`[TSM] Auto-scan setelah reload: ${limit} chat teratas`);

      // Tunggu sidebar muncul (max 8 detik)
      updateState({
        isRunning: false, stopRequested: false,
        currentStep: 0, totalSteps: limit, currentContact: '',
        lastLog: `⏳ Halaman dimuat ulang. Menunggu sidebar... (auto-scan ${limit} chat)`, logType: 'info'
      });

      const sidebarReady = await waitForElement(
        () => getLeftSidebarItems().length > 0 ? true : null,
        8000, 200
      );

      if (!sidebarReady) {
        updateState({ isRunning: false, lastLog: 'Sidebar tidak muncul setelah reload. Scan dibatalkan.', logType: 'warn' });
        return;
      }

      await sleep(500); // beri waktu render sempurna
      await scrapeTopChats(limit);
    } catch (e) {
      console.error('[TSM] checkPendingScan error:', e);
    }
  }

  // Jalankan pengecekan pending scan saat halaman siap
  if (document.readyState === 'complete') {
    checkPendingScan();
  } else {
    window.addEventListener('load', checkPendingScan, { once: true });
  }

  // ==========================================
  // RUNTIME MESSAGE LISTENER
  // ==========================================
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    switch (request.action) {
      case 'PING':
        sendResponse({ success: true, url: window.location.href, state: executionState });
        return false;

      case 'SCAN_TOP_CHATS':
      case 'SCAN_CHATS':
        scrapeTopChats(request.limit || request.minCount || 27)
          .then(contacts => sendResponse({ success: true, contacts }))
          .catch(err => sendResponse({ success: false, error: err.message }));
        return true;

      case 'START_STREAK':
      case 'START_SENDING':
        startStreakSending(request.contacts, request.message);
        sendResponse({ success: true, message: 'Proses pengiriman dimulai.' });
        return false;

      case 'STOP_STREAK':
      case 'STOP_SENDING':
        stopSending();
        sendResponse({ success: true, message: 'Pengiriman dihentikan.' });
        return false;

      case 'GET_STATUS':
        sendResponse({ success: true, state: executionState });
        return false;

      default:
        sendResponse({ success: false, error: 'Unknown action' });
        return false;
    }
  });

})();
