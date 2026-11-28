// TikTok Streak Manager - Content Script
// Safe DOM Automation & Rate-Limit Safe Streak Dispatcher

(function () {
  // Prevent double injection
  if (window.__TIKTOK_STREAK_MANAGER_LOADED) return;
  window.__TIKTOK_STREAK_MANAGER_LOADED = true;

  console.log('[TikTok Streak Manager] Content script loaded on:', window.location.href);

  // Execution state
  let executionState = {
    isRunning: false,
    stopRequested: false,
    currentStep: 0,
    totalSteps: 0,
    currentContact: '',
    lastLog: 'Siap',
    logType: 'info' // 'info' | 'success' | 'warn' | 'error'
  };

  let activeSleepResolve = null;
  let activeSleepTimer = null;

  // Utility: Random float/int between min and max
  function getRandomDelay(minSec, maxSec) {
    const minMs = minSec * 1000;
    const maxMs = maxSec * 1000;
    return Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
  }

  // Interruptible sleep with proper timer cleanup
  function sleep(ms) {
    if (executionState.stopRequested) {
      return Promise.resolve();
    }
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
    if (activeSleepTimer !== null) {
      clearTimeout(activeSleepTimer);
      activeSleepTimer = null;
    }
    if (typeof activeSleepResolve === 'function') {
      const fn = activeSleepResolve;
      activeSleepResolve = null;
      fn();
    }
  }

  // Wait for an element getter to return a non-null element within timeoutMs
  async function waitForElement(getterFn, timeoutMs = 5000, intervalMs = 250) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (executionState.stopRequested) return null;
      const el = getterFn();
      if (el) return el;
      await sleep(intervalMs);
    }
    return getterFn();
  }

  // Broadcast state to popup and persist in storage
  function updateState(partial) {
    executionState = { ...executionState, ...partial };
    
    // Save to chrome.storage.local
    try {
      chrome.storage.local.set({ streakExecutionState: executionState });
    } catch (e) {
      // Context might be invalidated if extension reloaded
    }

    // Send runtime message to popup if open
    try {
      chrome.runtime.sendMessage({
        action: 'STATUS_UPDATE',
        state: executionState
      }).catch(() => {
        // Popup might be closed, perfectly normal
      });
    } catch (e) {}
  }

  // ==========================================
  // DOM SELECTORS & RECOVERY HELPERS
  // ==========================================

  function isVisibleElement(el) {
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function isTimestampOrCount(text) {
    if (!text) return true;
    const t = text.trim();
    if (!t) return true;
    // Pure numbers (unread badges)
    if (/^\d+\+?$/.test(t)) return true;
    // Short relative times like 2m, 5h, 1d, 3w, 10s, 12:30, 09.45
    if (/^\d+[mhdws]$/i.test(t)) return true;
    if (/^\d+\s?(menit|jam|hari|minggu|detik|min|hr|sec)s?(\s?(lalu|ago))?$/i.test(t)) return true;
    if (/^\d{1,2}[:.]\d{2}(\s?[AP]M)?$/i.test(t)) return true;
    if (/^\d{1,2}\/\d{1,2}(\/\d{2,4})?$/.test(t)) return true;
    if (/^(yesterday|today|kemarin|hari ini|baru saja|just now|now|senin|selasa|rabu|kamis|jumat|sabtu|minggu|mon|tue|wed|thu|fri|sat|sun)$/i.test(t)) return true;
    if (/^[·•\-|]+$/.test(t)) return true;
    return false;
  }

  function isLeftSidebarItem(el) {
    if (!el || el.offsetParent === null) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && rect.left < 380 && rect.top > 60;
  }

  // Ensure left sidebar is visible (e.g. on narrow viewports where a back/list button hides it)
  async function ensureSidebarVisible() {
    if (getLeftSidebarItems().length > 0) return;
    const toggleSelectors = [
      'button[aria-label*="back" i]',
      'button[aria-label*="kembali" i]',
      '[data-e2e*="back" i]',
      'button[aria-label*="chat" i]',
      'button[aria-label*="message" i]'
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

  // Strictly find chat items in the LEFT sidebar, sorted top-to-bottom
  function getLeftSidebarItems() {
    let matched = [];

    // 1. Primary e2e selectors
    const e2eSelectors = [
      '[data-e2e="chat-list-item"]',
      '[data-e2e="conversation-item"]',
      '[data-e2e*="chat-item"]'
    ];
    for (const sel of e2eSelectors) {
      const items = Array.from(document.querySelectorAll(sel)).filter(isLeftSidebarItem);
      if (items.length > 0) {
        matched = items;
        break;
      }
    }

    // 2. Container-based listitem / children
    if (matched.length === 0) {
      const listContainers = document.querySelectorAll(
        '[data-e2e="chat-list"], [data-e2e="conversation-list"], div[role="list"], ul[role="list"]'
      );
      for (const container of listContainers) {
        if (!isLeftSidebarItem(container)) continue;
        let items = Array.from(container.querySelectorAll('[role="listitem"], li')).filter(isLeftSidebarItem);
        if (items.length > 0) {
          matched = items;
          break;
        }

        items = Array.from(container.children).filter(el => {
          if (!isLeftSidebarItem(el)) return false;
          const r = el.getBoundingClientRect();
          return r.height >= 45 && r.height <= 130 && r.width >= 150 && el.textContent.trim().length > 0;
        });
        if (items.length > 0) {
          matched = items;
          break;
        }
      }
    }

    // 3. Class-pattern selectors scoped to left sidebar
    if (matched.length === 0) {
      const classItems = Array.from(
        document.querySelectorAll(
          'div[class*="DivItemWrapper"], div[class*="DivChatItem"], div[class*="ChatItem"], div[class*="ConversationItem"], li[class*="ChatItem"]'
        )
      ).filter(el => {
        if (!isLeftSidebarItem(el)) return false;
        const r = el.getBoundingClientRect();
        return r.height >= 45 && r.height <= 130 && r.width >= 150;
      });
      if (classItems.length > 0) matched = classItems;
    }

    // 4. Structural DOM heuristic: scrollable left-sidebar container with repeating avatar rows
    if (matched.length === 0) {
      const allDivs = Array.from(document.querySelectorAll('div, ul, section, aside'));
      for (const el of allDivs) {
        const rect = el.getBoundingClientRect();
        if (el.offsetParent === null || rect.left >= window.innerWidth * 0.45 || rect.width < 180 || rect.width >= window.innerWidth * 0.45 || rect.height < 180) {
          continue;
        }
        const style = window.getComputedStyle(el);
        const isScrollable = ['auto', 'scroll', 'overlay'].includes(style.overflowY);
        if (!isScrollable && el.scrollHeight <= el.clientHeight) continue;

        const candidates = Array.from(el.querySelectorAll(':scope > div, :scope > ul > li, :scope > div > div'));
        const validRows = candidates.filter(row => {
          if (!isLeftSidebarItem(row)) return false;
          const r = row.getBoundingClientRect();
          if (r.height < 48 || r.height > 125 || r.width < 160) return false;
          const hasAvatar = !!row.querySelector('img, [class*="Avatar" i], [data-e2e*="avatar" i]');
          const hasText = row.textContent.trim().length > 0;
          return hasAvatar && hasText;
        });

        if (validRows.length >= 1) {
          const topLevelRows = validRows.filter(row => !validRows.some(other => other !== row && other.contains(row)));
          if (topLevelRows.length > 0) {
            matched = topLevelRows;
            break;
          }
        }
      }
    }

    // Sort top-to-bottom by vertical viewport position
    return matched.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
  }

  // Extract contact name/username from a chat item DOM element
  function extractContactName(itemElement) {
    if (!itemElement) return '';

    // 1. Primary e2e & specific nickname selectors
    const specificSelectors = [
      '[data-e2e="chat-item-title"]',
      '[data-e2e*="nickname" i]',
      '[data-e2e*="title" i]',
      'p[class*="Nickname" i]',
      'span[class*="Nickname" i]',
      'p[class*="InfoNickname" i]',
      'p[class*="Title" i]',
      'span[class*="Title" i]',
      'h3',
      'h4'
    ];
    for (const sel of specificSelectors) {
      const el = itemElement.querySelector(sel);
      if (el && el.textContent.trim() && !isTimestampOrCount(el.textContent)) {
        return el.textContent.trim();
      }
    }

    // 2. Aria-label fallback
    const ariaLabel = itemElement.getAttribute('aria-label');
    if (ariaLabel && ariaLabel.trim()) {
      const cleaned = ariaLabel.replace(/^(chat with|obrolan dengan)\s+/i, '').trim();
      if (cleaned && !isTimestampOrCount(cleaned)) return cleaned;
    }

    // 3. TreeWalker: grab the first meaningful text node in DOM order
    const walker = document.createTreeWalker(
      itemElement,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode(node) {
          const parent = node.parentElement;
          if (!parent) return NodeFilter.FILTER_REJECT;
          const tag = parent.tagName.toLowerCase();
          if (tag === 'script' || tag === 'style' || tag === 'svg') {
            return NodeFilter.FILTER_REJECT;
          }
          const text = node.textContent.trim();
          if (!text || text.length > 60 || isTimestampOrCount(text)) {
            return NodeFilter.FILTER_SKIP;
          }
          return NodeFilter.FILTER_ACCEPT;
        }
      }
    );

    const firstTextNode = walker.nextNode();
    if (firstTextNode) {
      return firstTextNode.textContent.trim();
    }

    return '';
  }

  // Detect logged-in user's own username from top global navbar (rect.top < 70)
  function getLoggedInUsername() {
    const navbarSelectors = [
      'header a[href*="/@"]',
      '[data-e2e="profile-icon"] a[href*="/@"]',
      '[data-e2e="profile-icon"]',
      'nav a[href*="/@"]'
    ];
    for (const sel of navbarSelectors) {
      const els = document.querySelectorAll(sel);
      for (const el of els) {
        const link = el.matches('a[href*="/@"]') ? el : el.querySelector('a[href*="/@"]') || el.closest('a[href*="/@"]');
        if (link) {
          const rect = link.getBoundingClientRect();
          if (rect.top < 75) {
            const match = (link.getAttribute('href') || '').match(/\/@([^/?#]+)/);
            if (match && match[1]) return match[1].trim().toLowerCase();
          }
        }
      }
    }

    // Fallback: any visible <a href="/@..."> in the top 70px global navbar
    const topLinks = document.querySelectorAll('a[href*="/@"]');
    for (const link of topLinks) {
      const rect = link.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 && rect.top < 70) {
        const match = (link.getAttribute('href') || '').match(/\/@([^/?#]+)/);
        if (match && match[1]) return match[1].trim().toLowerCase();
      }
    }

    return '';
  }

  function isInRightChatHeader(el) {
    if (!el || el.offsetParent === null) return false;
    // Never touch the message history / bubble container
    if (el.closest('[data-e2e*="message-list" i], [data-e2e*="chat-message" i]')) {
      return false;
    }
    const rect = el.getBoundingClientRect();
    const minLeft = Math.min(340, window.innerWidth * 0.28);
    return rect.width > 0 && rect.height > 0 &&
      rect.top >= 60 && rect.top < 160 &&
      rect.left >= minLeft && rect.left < window.innerWidth * 0.80;
  }

  // Snapshot text of the right chat header area (to detect when chat panel switches)
  function getRightHeaderText() {
    const parts = [];
    const headerEls = document.querySelectorAll(
      '[data-e2e*="chat-header" i], [data-e2e*="conversation-header" i], a[href*="/@"], span, p, h1, h2, h3, h4'
    );
    for (const el of headerEls) {
      if (!isInRightChatHeader(el)) continue;
      const txt = el.textContent.trim();
      if (txt && txt.length < 80) parts.push(txt);
      const href = el.getAttribute('href');
      if (href && href.includes('/@')) parts.push(href);
    }
    return parts.join('|');
  }

  // Extract { username, displayName } strictly from top-left of the right chat header (rect.top < 160)
  function extractChatHeaderTarget(ownUsername = '') {
    const cleanOwn = (ownUsername || '').toLowerCase().trim();
    let username = '';
    let displayName = '';
    let usernameEl = null;

    // 1. Check leaf text elements starting with @ in the top-left chat header (e.g. @xnelsoeis)
    const leafEls = Array.from(document.querySelectorAll('span, p, a, div'))
      .filter(el => el.children.length === 0 && isInRightChatHeader(el))
      .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);

    for (const el of leafEls) {
      const txt = el.textContent.trim();
      const atMatch = txt.match(/^@([a-zA-Z0-9._]{1,40})$/);
      if (atMatch && atMatch[1]) {
        const candidate = atMatch[1].trim();
        if (cleanOwn && candidate.toLowerCase() === cleanOwn) continue;
        username = candidate;
        usernameEl = el;
        break;
      }
    }

    // 2. Check <a href="/@username"> strictly in the top-left chat header (rect.top < 160)
    if (!username) {
      const profileLinks = Array.from(document.querySelectorAll('a[href*="/@"]'))
        .filter(isInRightChatHeader)
        .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);

      for (const link of profileLinks) {
        const match = (link.getAttribute('href') || '').match(/\/@([^/?#]+)/);
        if (match && match[1]) {
          const candidate = match[1].trim();
          if (cleanOwn && candidate.toLowerCase() === cleanOwn) continue;
          username = candidate;
          usernameEl = link;
          break;
        }
      }
    }

    // 3. Extract displayName from the top line right above @username in the same header area
    const usernameTop = usernameEl ? usernameEl.getBoundingClientRect().top : 160;
    for (const el of leafEls) {
      if (el === usernameEl) continue;
      const r = el.getBoundingClientRect();
      if (r.top > usernameTop + 2) continue;
      const txt = el.textContent.trim();
      if (!txt || txt.startsWith('@') || txt.length > 60 || isTimestampOrCount(txt)) continue;
      if (cleanOwn && txt.toLowerCase() === cleanOwn) continue;
      displayName = txt;
      break;
    }

    return { username, displayName };
  }

  // Strictly isolate the LEFT sidebar scroll container
  function getSidebarScrollContainer() {
    const items = getLeftSidebarItems();
    if (items.length > 0) {
      let parent = items[0].parentElement;
      while (parent && parent !== document.body && parent !== document.documentElement) {
        const rect = parent.getBoundingClientRect();
        if (parent.scrollHeight > parent.clientHeight && rect.width > 0 && rect.width < window.innerWidth * 0.45) {
          return parent;
        }
        parent = parent.parentElement;
      }
    }

    // Fallback known container selectors strictly within left sidebar width
    const containerSelectors = [
      '[data-e2e="chat-list"]',
      '[data-e2e="conversation-list"]',
      '[data-e2e="chat-list-box"]',
      'div[role="list"]'
    ];
    for (const sel of containerSelectors) {
      const el = document.querySelector(sel);
      if (el && isVisibleElement(el)) {
        const rect = el.getBoundingClientRect();
        if (rect.left < window.innerWidth * 0.45 && rect.width < window.innerWidth * 0.45 && el.scrollHeight > el.clientHeight) {
          return el;
        }
      }
    }

    return null;
  }

  // Find message input box (must be visible)
  function getMessageInput() {
    const selectors = [
      '[data-e2e="message-input-area"] [contenteditable="true"]',
      'div[contenteditable="true"][data-slate-editor="true"]',
      '[data-e2e="message-input-area"] div[contenteditable="true"]',
      'div[contenteditable="true"][role="textbox"]',
      'div[contenteditable="true"]',
      '[data-e2e="message-input-area"] textarea',
      'textarea[placeholder*="message" i]',
      'textarea[placeholder*="pesan" i]'
    ];

    for (const sel of selectors) {
      const candidates = document.querySelectorAll(sel);
      for (const el of candidates) {
        if (isVisibleElement(el) && el.getAttribute('contenteditable') !== 'false') {
          return el;
        }
      }
    }
    return null;
  }

  // Find send button (must be visible)
  function getSendButton() {
    const selectors = [
      '[data-e2e="message-send-button"]',
      'button[aria-label*="send" i]',
      'button[aria-label*="kirim" i]'
    ];

    for (const sel of selectors) {
      const candidates = document.querySelectorAll(sel);
      for (const btn of candidates) {
        if (isVisibleElement(btn)) return btn;
      }
    }

    const inputArea = document.querySelector('[data-e2e="message-input-area"]') || document.querySelector('form');
    if (inputArea) {
      const candidates = inputArea.querySelectorAll('button[type="submit"], button:has(svg), [role="button"]:has(svg)');
      for (const btn of candidates) {
        if (isVisibleElement(btn)) return btn;
      }
    }

    return null;
  }

  // Safe Text Insertion via Clipboard Paste Simulation
  // Removes all document.execCommand and direct DOM text mutations on [contenteditable="true"]
  // so TikTok's Draft.js / Lexical rich-text editor updates its React state without crashing.
  async function insertTextSafely(inputBox, text) {
    if (!inputBox) return;

    // Handle standard <textarea> / <input> if TikTok renders one
    if (inputBox.tagName === 'TEXTAREA' || inputBox.tagName === 'INPUT') {
      inputBox.click();
      inputBox.focus();
      await sleep(400);
      const proto = inputBox.tagName === 'TEXTAREA'
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
      const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (nativeSetter) {
        nativeSetter.call(inputBox, text);
      } else {
        inputBox.value = text;
      }
      inputBox.dispatchEvent(new Event('input', { bubbles: true }));
      inputBox.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }

    // 1. Simulate real human click sequence + focus, then wait 500ms
    const clickOpts = { bubbles: true, cancelable: true, view: window };
    inputBox.dispatchEvent(new MouseEvent('mousedown', clickOpts));
    inputBox.dispatchEvent(new MouseEvent('mouseup', clickOpts));
    inputBox.click();
    inputBox.focus();
    await sleep(500);
    if (executionState.stopRequested) return;

    // 2. Select existing content cleanly via Selection + Range
    try {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(inputBox);
      selection.removeAllRanges();
      selection.addRange(range);
    } catch (e) {}

    // 3. Dispatch synthetic ClipboardEvent("paste") using DataTransfer
    try {
      const dataTransfer = new DataTransfer();
      dataTransfer.setData('text/plain', text);
      const pasteEvent = new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: dataTransfer
      });
      inputBox.dispatchEvent(pasteEvent);
    } catch (e) {}
  }

  // Trigger a full mouse/pointer click sequence for React components
  function simulateClick(el) {
    if (!el) return;
    const opts = { bubbles: true, cancelable: true, view: window };
    el.dispatchEvent(new PointerEvent('pointerdown', opts));
    el.dispatchEvent(new MouseEvent('mousedown', opts));
    el.dispatchEvent(new PointerEvent('pointerup', opts));
    el.dispatchEvent(new MouseEvent('mouseup', opts));
    el.click();
  }

  // Trigger Enter key press on input box
  function simulateEnterKey(inputEl) {
    if (!inputEl) return;
    inputEl.focus();
    const keyOpts = {
      key: 'Enter',
      code: 'Enter',
      keyCode: 13,
      which: 13,
      bubbles: true,
      cancelable: true
    };
    inputEl.dispatchEvent(new KeyboardEvent('keydown', keyOpts));
    inputEl.dispatchEvent(new KeyboardEvent('keypress', keyOpts));
    inputEl.dispatchEvent(new KeyboardEvent('keyup', keyOpts));
  }

  // ==========================================
  // FEATURE 1: SEQUENTIAL CLICK-TO-SCAN TOP N
  // ==========================================
  async function scrapeTopChats(limit = 27) {
    if (executionState.isRunning) {
      throw new Error('Proses lain sedang berjalan.');
    }

    const targetLimit = Math.max(1, Math.min(200, parseInt(limit, 10) || 27));

    updateState({
      isRunning: true,
      stopRequested: false,
      currentStep: 0,
      totalSteps: targetLimit,
      currentContact: '',
      lastLog: `🔍 Memulai sequential scan ${targetLimit} chat teratas...`,
      logType: 'info'
    });

    await ensureSidebarVisible();

    const ownUsername = getLoggedInUsername();
    const sidebarContainer = getSidebarScrollContainer();
    if (sidebarContainer) {
      sidebarContainer.scrollTop = 0;
      await sleep(300);
    }

    const collectedList = [];
    const seenKeys = new Set();
    const visitedItems = new WeakSet();
    const visitedSidebarNames = new Set();
    let noNewScrollCount = 0;

    let reachedBottom = false;

    try {
      while (collectedList.length < targetLimit && !executionState.stopRequested) {
        const items = getLeftSidebarItems();
        let nextItem = null;

        for (const item of items) {
          if (visitedItems.has(item)) continue;
          const itemKey = (extractContactName(item) || '').toLowerCase().trim();
          if (itemKey && visitedSidebarNames.has(itemKey)) {
            visitedItems.add(item);
            continue;
          }
          nextItem = item;
          break;
        }

        if (nextItem) {
          noNewScrollCount = 0;
          visitedItems.add(nextItem);

          const displayName = extractContactName(nextItem);
          if (displayName) {
            visitedSidebarNames.add(displayName.toLowerCase().trim());
          }

          // 1. Record right header text before clicking
          const prevHeaderText = getRightHeaderText();

          // 2. Click left sidebar item (DO NOT touch input box)
          try {
            nextItem.click();
          } catch (e) {}

          // 3. Poll every 200ms (max 3s) until top-left chat header changes & loads valid opponent target
          let username = '';
          let headerDisplayName = '';
          const pollStart = Date.now();
          while (Date.now() - pollStart < 3000) {
            if (executionState.stopRequested) break;
            await sleep(200);
            const currentHeaderText = getRightHeaderText();
            const headerTarget = extractChatHeaderTarget(ownUsername);
            const candidate = headerTarget.username;
            const headerChanged = currentHeaderText && currentHeaderText !== prevHeaderText;
            const isAlreadyScanned = candidate && seenKeys.has(candidate.toLowerCase());

            if (headerChanged && candidate && !isAlreadyScanned) {
              username = candidate;
              headerDisplayName = headerTarget.displayName;
              break;
            }
            // First item might already be active on page load (so headerChanged is false)
            if (collectedList.length === 0 && candidate && !isAlreadyScanned && (Date.now() - pollStart >= 1000)) {
              username = candidate;
              headerDisplayName = headerTarget.displayName;
              break;
            }
          }
          if (executionState.stopRequested) break;

          // Final check if header changed
          if (!username) {
            const fallbackTarget = extractChatHeaderTarget(ownUsername);
            if (fallbackTarget.username && (!ownUsername || fallbackTarget.username.toLowerCase() !== ownUsername) && !seenKeys.has(fallbackTarget.username.toLowerCase())) {
              username = fallbackTarget.username;
              headerDisplayName = fallbackTarget.displayName;
            }
          }

          // Reject ownUsername strictly
          if (username && ownUsername && username.toLowerCase() === ownUsername) {
            username = '';
          }

          const finalDisplayName = headerDisplayName || displayName;
          const key = (username || finalDisplayName).toLowerCase().trim();
          if (key && (!ownUsername || key !== ownUsername) && !seenKeys.has(key)) {
            seenKeys.add(key);
            collectedList.push({
              username: username,
              displayName: finalDisplayName,
              checked: true
            });

            const label = username ? `@${username}` : finalDisplayName;
            updateState({
              currentStep: collectedList.length,
              currentContact: label,
              lastLog: `🔍 Scanning ${collectedList.length}/${targetLimit}: ${label}`,
              logType: 'info'
            });
          }
        } else {
          // Scroll left sidebar container when all visible items have been clicked
          if (!sidebarContainer || sidebarContainer.scrollHeight <= sidebarContainer.clientHeight) {
            reachedBottom = true;
            break;
          }
          const prevTop = sidebarContainer.scrollTop;
          sidebarContainer.scrollTop += 300;
          await sleep(800);
          if (executionState.stopRequested) break;

          if (Math.abs(sidebarContainer.scrollTop - prevTop) < 5) {
            noNewScrollCount++;
          } else {
            noNewScrollCount = 0;
          }
          if (noNewScrollCount >= 2) {
            reachedBottom = true;
            break;
          }
        }
      }
    } finally {
      if (sidebarContainer) {
        sidebarContainer.scrollTop = 0;
      }
    }

    if (executionState.stopRequested) {
      updateState({
        isRunning: false,
        stopRequested: false,
        lastLog: `⏹ Scan dihentikan (${collectedList.length}/${targetLimit} kontak terkumpul).`,
        logType: 'warn'
      });
    } else if (collectedList.length === 0) {
      updateState({
        isRunning: false,
        stopRequested: false,
        lastLog: 'Tidak ada kontak ditemukan di sidebar. Pastikan halaman chat TikTok sudah termuat.',
        logType: 'warn'
      });
    } else if (reachedBottom && collectedList.length < targetLimit) {
      updateState({
        isRunning: false,
        stopRequested: false,
        currentStep: collectedList.length,
        totalSteps: collectedList.length,
        lastLog: `✅ Daftar chat mencapai paling bawah (${collectedList.length}/${targetLimit} kontak terkumpul).`,
        logType: 'success'
      });
    } else {
      updateState({
        isRunning: false,
        stopRequested: false,
        currentStep: collectedList.length,
        totalSteps: collectedList.length,
        lastLog: `✅ Scan selesai! ${collectedList.length} kontak terkumpul berurutan.`,
        logType: 'success'
      });
    }

    if (collectedList.length > 0) {
      // Persist directly to chrome.storage.local (preserving existing checked states & manual contacts)
      try {
        const stored = await chrome.storage.local.get(['streakContacts']);
        const existing = Array.isArray(stored.streakContacts) ? stored.streakContacts : [];
        const merged = [];
        const seen = new Set();

        for (const sc of collectedList) {
          const uKey = sc.username ? sc.username.toLowerCase() : '';
          const dKey = sc.displayName ? sc.displayName.toLowerCase() : '';
          const key = uKey || dKey;
          if (!key || seen.has(key)) continue;
          seen.add(key);

          const prev = existing.find(c => {
            const cu = (c?.username || '').replace(/^@/, '').toLowerCase().trim();
            const cd = (c?.displayName || c?.name || '').toLowerCase().trim();
            return (uKey && cu && cu === uKey) || (dKey && cd && cd === dKey);
          });
          merged.push({
            username: sc.username,
            displayName: sc.displayName,
            checked: prev && prev.checked !== undefined ? !!prev.checked : true
          });
        }

        for (const c of existing) {
          const cu = (c?.username || '').replace(/^@/, '').toLowerCase().trim();
          const cd = (c?.displayName || c?.name || '').toLowerCase().trim();
          const key = cu || cd;
          if (key && !seen.has(key)) {
            seen.add(key);
            merged.push({
              username: cu,
              displayName: (c?.displayName || c?.name || cu).trim(),
              checked: c?.checked !== undefined ? !!c.checked : true
            });
          }
        }

        await chrome.storage.local.set({ streakContacts: merged });
      } catch (e) {}
    }

    return collectedList;
  }

  // ==========================================
  // FEATURE 2: SEQUENTIAL SIDEBAR SEND WITH HEADER VERIFICATION
  // ==========================================
  async function startStreakSending(contacts, message) {
    if (executionState.isRunning) {
      console.warn('[TikTok Streak Manager] Pengiriman sedang berjalan.');
      return;
    }

    if (!contacts || contacts.length === 0) {
      updateState({
        lastLog: 'Tidak ada kontak target yang dipilih.',
        logType: 'warn'
      });
      return;
    }

    if (!message || !message.trim()) {
      updateState({
        lastLog: 'Pesan streak tidak boleh kosong.',
        logType: 'warn'
      });
      return;
    }

    const checkedTargets = contacts.map(raw => {
      if (typeof raw === 'string') {
        const clean = raw.trim();
        return {
          username: clean.startsWith('@') ? clean.slice(1).toLowerCase() : '',
          displayName: clean.toLowerCase(),
          label: clean
        };
      }
      const u = (raw.username || '').replace(/^@/, '').trim();
      const d = (raw.displayName || raw.name || raw.id || '').trim();
      return {
        username: u.toLowerCase(),
        displayName: d.toLowerCase(),
        label: u ? `@${u}` : d
      };
    });

    updateState({
      isRunning: true,
      stopRequested: false,
      currentStep: 0,
      totalSteps: checkedTargets.length,
      currentContact: '',
      lastLog: `Memulai pengiriman ke ${checkedTargets.length} target terpilih...`,
      logType: 'info'
    });

    await ensureSidebarVisible();

    const ownUsername = getLoggedInUsername();
    const sidebarContainer = getSidebarScrollContainer();
    if (sidebarContainer) {
      sidebarContainer.scrollTop = 0;
      await sleep(300);
    }

    const sentTargetIndices = new Set();
    const visitedItems = new WeakSet();
    const visitedSidebarNames = new Set();
    let noNewScrollCount = 0;

    while (sentTargetIndices.size < checkedTargets.length && !executionState.stopRequested) {
      const items = getLeftSidebarItems();
      let nextItem = null;

      for (const item of items) {
        if (visitedItems.has(item)) continue;
        const itemKey = (extractContactName(item) || '').toLowerCase().trim();
        if (itemKey && visitedSidebarNames.has(itemKey)) {
          visitedItems.add(item);
          continue;
        }
        nextItem = item;
        break;
      }

      if (!nextItem) {
        if (!sidebarContainer || sidebarContainer.scrollHeight <= sidebarContainer.clientHeight) {
          break;
        }
        const prevTop = sidebarContainer.scrollTop;
        sidebarContainer.scrollTop += 300;
        await sleep(800);
        if (executionState.stopRequested) break;

        if (Math.abs(sidebarContainer.scrollTop - prevTop) < 5) {
          noNewScrollCount++;
        } else {
          noNewScrollCount = 0;
        }
        if (noNewScrollCount >= 2) {
          break;
        }
        continue;
      }

      visitedItems.add(nextItem);
      const sidebarDisplay = extractContactName(nextItem).toLowerCase().trim();
      if (sidebarDisplay) {
        visitedSidebarNames.add(sidebarDisplay);
      }

      const prevHeaderText = getRightHeaderText();

      // Click left sidebar item directly
      try {
        nextItem.click();
      } catch (err) {
        console.error('Error clicking chat item:', err);
      }

      // Poll every 200ms (max 3s) until top-left chat header changes & loads opponent username
      let headerUsername = '';
      const pollStart = Date.now();
      while (Date.now() - pollStart < 3000) {
        if (executionState.stopRequested) break;
        await sleep(200);
        const currentHeaderText = getRightHeaderText();
        const headerTarget = extractChatHeaderTarget(ownUsername);
        const candidate = headerTarget.username;
        if (currentHeaderText && currentHeaderText !== prevHeaderText && candidate) {
          headerUsername = candidate.toLowerCase().trim();
          break;
        }
        if (visitedSidebarNames.size === 1 && candidate && (Date.now() - pollStart >= 1000)) {
          headerUsername = candidate.toLowerCase().trim();
          break;
        }
      }
      if (executionState.stopRequested) break;

      if (!headerUsername) {
        const fallbackTarget = extractChatHeaderTarget(ownUsername);
        if (fallbackTarget.username && (!ownUsername || fallbackTarget.username.toLowerCase() !== ownUsername)) {
          headerUsername = fallbackTarget.username.toLowerCase().trim();
        }
      }

      const activeLabel = headerUsername ? `@${headerUsername}` : (extractContactName(nextItem) || 'Unknown');

      // 3. Check if this chat matches an unsent checked target
      let matchedIndex = -1;
      for (let idx = 0; idx < checkedTargets.length; idx++) {
        if (sentTargetIndices.has(idx)) continue;
        const t = checkedTargets[idx];
        if (t.username && headerUsername && t.username === headerUsername) {
          matchedIndex = idx;
          break;
        }
        if (!t.username && t.displayName && sidebarDisplay &&
            (sidebarDisplay === t.displayName || sidebarDisplay.includes(t.displayName))) {
          matchedIndex = idx;
          break;
        }
      }

      if (matchedIndex === -1) {
        updateState({
          lastLog: `⏭ Melewati ${activeLabel} (tidak dicentang / bukan target).`,
          logType: 'info'
        });
        continue;
      }

      // 4. Target is CHECKED -> verify [contenteditable="true"] is mounted & visible
      const inputEl = await waitForElement(getMessageInput, 4500, 250);
      if (executionState.stopRequested) break;
      if (!inputEl) {
        updateState({
          lastLog: `⚠️ Kolom chat tidak tersedia untuk ${activeLabel} (dibatasi/lambat). Melewati...`,
          logType: 'warn'
        });
        sentTargetIndices.add(matchedIndex);
        continue;
      }

      // 5. Real click sequence + focus -> wait 500ms -> paste via ClipboardEvent
      await insertTextSafely(inputEl, message);
      if (executionState.stopRequested) break;

      // Wait 600ms after paste event
      await sleep(600);
      if (executionState.stopRequested) break;

      // 6. Click send button or Enter fallback
      const sendBtn = getSendButton();
      const isBtnDisabled = !sendBtn || sendBtn.disabled || sendBtn.getAttribute('aria-disabled') === 'true';

      if (sendBtn && !isBtnDisabled) {
        sendBtn.click();
      } else {
        inputEl.dispatchEvent(new KeyboardEvent('keydown', {
          key: 'Enter',
          code: 'Enter',
          keyCode: 13,
          which: 13,
          bubbles: true
        }));
      }

      // Fallback check if message still remains in input
      await sleep(500);
      const remainingText = inputEl.tagName === 'TEXTAREA' || inputEl.tagName === 'INPUT'
        ? inputEl.value.trim()
        : (inputEl.innerText || inputEl.textContent || '').replace(/\u200B/g, '').trim();
      if (!executionState.stopRequested && remainingText.includes(message)) {
        inputEl.dispatchEvent(new KeyboardEvent('keydown', {
          key: 'Enter',
          code: 'Enter',
          keyCode: 13,
          which: 13,
          bubbles: true
        }));
        await sleep(400);
      }

      sentTargetIndices.add(matchedIndex);
      updateState({
        currentStep: sentTargetIndices.size,
        currentContact: activeLabel,
        lastLog: `[${sentTargetIndices.size}/${checkedTargets.length}] ✅ Streak terkirim ke: ${activeLabel}`,
        logType: 'success'
      });

      // Stop automatically if all checked targets have been sent
      if (sentTargetIndices.size >= checkedTargets.length) {
        break;
      }

      // 7. Random delay 5 - 9s between contacts + 15 - 25s cooldown every 10 messages
      if (!executionState.stopRequested) {
        if (sentTargetIndices.size % 10 === 0) {
          const batchCooldown = getRandomDelay(15.0, 25.0);
          updateState({
            lastLog: `[${sentTargetIndices.size}/${checkedTargets.length}] ☕ Jeda istirahat anti-spam ${(batchCooldown / 1000).toFixed(1)}s...`,
            logType: 'info'
          });
          await sleep(batchCooldown);
        } else {
          const betweenDelay = getRandomDelay(5.0, 9.0);
          updateState({
            lastLog: `[${sentTargetIndices.size}/${checkedTargets.length}] Jeda aman ${(betweenDelay / 1000).toFixed(1)}s sebelum lanjut ke chat berikutnya...`,
            logType: 'info'
          });
          await sleep(betweenDelay);
        }
      }
    }

    // Finalize state
    if (executionState.stopRequested) {
      updateState({
        isRunning: false,
        stopRequested: false,
        lastLog: `⏹ Pengiriman dihentikan pada ${sentTargetIndices.size}/${checkedTargets.length} target.`,
        logType: 'warn'
      });
    } else {
      updateState({
        isRunning: false,
        stopRequested: false,
        currentStep: sentTargetIndices.size,
        lastLog: `🎉 Selesai! Streak terkirim ke ${sentTargetIndices.size}/${checkedTargets.length} target.`,
        logType: 'success'
      });
    }
  }

  // Stop handler
  function stopSending() {
    if (executionState.isRunning) {
      executionState.stopRequested = true;
      wakeActiveSleep();
      updateState({
        lastLog: 'Menghentikan pengiriman streak...',
        logType: 'warn'
      });
    }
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
          .then((contacts) => {
            sendResponse({ success: true, contacts: contacts });
          })
          .catch((err) => {
            sendResponse({ success: false, error: err.message });
          });
        return true; // Keep channel open for async response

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
