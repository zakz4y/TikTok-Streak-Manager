// TikTok Streak Manager - Popup Logic

const DEFAULT_MESSAGE = 'STREAKK APII - BOT by zakz4y';
const DEFAULT_SCAN_LIMIT = 27;

// State in popup
let contacts = [];
let dailyLogs = [];
let lastSentDate = '';
let targetTabId = null;
let isTikTokTab = false;
let isRunning = false;

// DOM Elements
const tabWarning = document.getElementById('tabWarning');
const btnOpenTikTok = document.getElementById('btnOpenTikTok');
const btnScan = document.getElementById('btnScan');
const scanBtnText = document.getElementById('scanBtnText');
const scanLimitInput = document.getElementById('scanLimit');
const manualInput = document.getElementById('manualInput');
const btnAddManual = document.getElementById('btnAddManual');
const targetCounter = document.getElementById('targetCounter');
const btnCheckAll = document.getElementById('btnCheckAll');
const btnUncheckAll = document.getElementById('btnUncheckAll');
const btnClearAll = document.getElementById('btnClearAll');
const contactsBox = document.getElementById('contactsBox');
const contactsList = document.getElementById('contactsList');
const emptyState = document.getElementById('emptyState');
const messageInput = document.getElementById('messageInput');
const charCount = document.getElementById('charCount');
const btnSend = document.getElementById('btnSend');
const btnStop = document.getElementById('btnStop');
const statusDot = document.getElementById('statusDot');
const statusStateText = document.getElementById('statusStateText');
const progressFill = document.getElementById('progressFill');
const logMessage = document.getElementById('logMessage');
const btnExportJson = document.getElementById('btnExportJson');
const btnImportJson = document.getElementById('btnImportJson');
const importFileInput = document.getElementById('importFileInput');
const summarySentCount = document.getElementById('summarySentCount');
const summaryPendingCount = document.getElementById('summaryPendingCount');
const btnResendPending = document.getElementById('btnResendPending');
const resendNotice = document.getElementById('resendNotice');
const pendingCounter = document.getElementById('pendingCounter');
const pendingList = document.getElementById('pendingList');
const pendingEmptyState = document.getElementById('pendingEmptyState');
const logDateLabel = document.getElementById('logDateLabel');
const activityLogBox = document.getElementById('activityLogBox');
const activityLogList = document.getElementById('activityLogList');
const activityLogEmpty = document.getElementById('activityLogEmpty');

// ==========================================
// INITIALIZATION
// ==========================================
document.addEventListener('DOMContentLoaded', async () => {
  await loadStoredData();
  await checkActiveTab();
  setupEventListeners();
  pollContentScriptStatus();
});

// Normalize & auto-migrate legacy contact formats to { id, label, type, checked, sentToday, sentTime }
function normalizeContact(item) {
  if (typeof item === 'string') {
    const clean = item.trim();
    if (!clean) return null;
    if (clean.startsWith('group:')) {
      const groupName = clean.slice(6).trim();
      if (!groupName) return null;
      return {
        id: `group:${groupName}`,
        label: `👥 ${groupName}`,
        type: 'group',
        checked: true,
        sentToday: false,
        sentTime: ''
      };
    }
    if (clean.startsWith('👥')) {
      const groupName = clean.replace(/^👥\s*/, '').trim();
      if (!groupName) return null;
      return {
        id: `group:${groupName}`,
        label: `👥 ${groupName}`,
        type: 'group',
        checked: true,
        sentToday: false,
        sentTime: ''
      };
    }
    const handle = clean.startsWith('@') ? clean : `@${clean}`;
    return {
      id: handle,
      label: handle,
      type: 'user',
      checked: true,
      sentToday: false,
      sentTime: ''
    };
  }
  if (item && typeof item === 'object') {
    const checked = item.checked !== undefined ? !!item.checked : true;
    const sentToday = Boolean(item.sentToday);
    const sentTime = typeof item.sentTime === 'string' ? item.sentTime : '';
    if (typeof item.id === 'string' && item.id.trim()) {
      const rawId = item.id.trim();
      const isGroup = item.type === 'group' || rawId.startsWith('group:');
      if (isGroup) {
        const groupName = rawId.replace(/^group:/, '').trim();
        if (!groupName) return null;
        return {
          id: `group:${groupName}`,
          label: (item.label && String(item.label).trim()) || `👥 ${groupName}`,
          type: 'group',
          checked,
          sentToday,
          sentTime
        };
      }
      const handle = rawId.startsWith('@') ? rawId : `@${rawId}`;
      return {
        id: handle,
        label: handle,
        type: 'user',
        checked,
        sentToday,
        sentTime
      };
    }

    // Legacy { username, displayName, name }
    const rawUsername = (item.username || '').replace(/^@/, '').trim();
    if (rawUsername) {
      const handle = `@${rawUsername}`;
      return {
        id: handle,
        label: handle,
        type: 'user',
        checked,
        sentToday,
        sentTime
      };
    }
    const rawDisplay = (item.displayName || item.name || '').trim();
    if (rawDisplay) {
      if (rawDisplay.startsWith('@')) {
        return {
          id: rawDisplay,
          label: rawDisplay,
          type: 'user',
          checked,
          sentToday,
          sentTime
        };
      }
      return {
        id: `group:${rawDisplay}`,
        label: `👥 ${rawDisplay}`,
        type: 'group',
        checked,
        sentToday,
        sentTime
      };
    }
  }
  return null;
}

function getContactLabel(contact) {
  return contact?.label || contact?.id || '';
}

function getContactKey(contact) {
  return (contact?.id || '').toLowerCase().trim();
}

function getLocalTodayDate() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

async function ensureSameDayOrReset() {
  const today = getLocalTodayDate();
  const data = await chrome.storage.local.get(['lastSentDate']);
  const storedDate = data.lastSentDate || lastSentDate || '';

  if (storedDate !== today) {
    contacts = contacts.map(c => ({ ...c, sentToday: false, sentTime: '' }));
    dailyLogs = [];
    lastSentDate = today;
    await chrome.storage.local.set({
      streakContacts: contacts,
      dailyLogs: [],
      lastSentDate: today
    });
    renderContacts();
    renderLogsTab();
    return true;
  }

  lastSentDate = today;
  return false;
}

// Load persistent data from chrome.storage.local
async function loadStoredData() {
  try {
    const data = await chrome.storage.local.get([
      'streakContacts',
      'streakMsg',
      'streakMessage',
      'streakExecutionState',
      'scanLimit',
      'lastSentDate',
      'dailyLogs'
    ]);

    const savedLimit = parseInt(data.scanLimit, 10);
    const validLimit = (!isNaN(savedLimit) && savedLimit >= 1 && savedLimit <= 200)
      ? savedLimit
      : DEFAULT_SCAN_LIMIT;
    scanLimitInput.value = validLimit;
    updateScanButtonLabel(validLimit);

    let migrated = false;
    if (data.streakContacts && Array.isArray(data.streakContacts)) {
      contacts = data.streakContacts
        .map(item => {
          if (
            typeof item === 'string' ||
            !item ||
            !('id' in item) ||
            !('type' in item) ||
            !('label' in item) ||
            !('sentToday' in item) ||
            !('sentTime' in item)
          ) {
            migrated = true;
          }
          return normalizeContact(item);
        })
        .filter(c => c && c.id);
    }

    dailyLogs = Array.isArray(data.dailyLogs) ? data.dailyLogs : [];
    lastSentDate = typeof data.lastSentDate === 'string' ? data.lastSentDate : '';

    // Auto-reset lewat tengah malam saat popup dibuka
    const today = getLocalTodayDate();
    if (lastSentDate !== today) {
      contacts = contacts.map(c => ({ ...c, sentToday: false, sentTime: '' }));
      dailyLogs = [];
      lastSentDate = today;
      await chrome.storage.local.set({
        streakContacts: contacts,
        dailyLogs: [],
        lastSentDate: today
      });
    } else if (migrated) {
      saveContacts();
    }

    const storedMsg = typeof data.streakMsg === 'string'
      ? data.streakMsg
      : (typeof data.streakMessage === 'string' ? data.streakMessage : null);

    if (storedMsg !== null) {
      messageInput.value = storedMsg;
      if (typeof data.streakMsg !== 'string') {
        saveMessage();
      }
    } else {
      messageInput.value = DEFAULT_MESSAGE;
      saveMessage();
    }
    updateCharCount();

    renderContacts();
    renderLogsTab();

    if (data.streakExecutionState) {
      applyExecutionState(data.streakExecutionState);
    }
  } catch (err) {
    console.error('Error loading storage data:', err);
  }
}

// Check if current tab is TikTok messages
async function checkActiveTab() {
  try {
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    
    if (activeTab && activeTab.url && activeTab.url.includes('tiktok.com/messages')) {
      targetTabId = activeTab.id;
      isTikTokTab = true;
      tabWarning.classList.remove('active');
    } else {
      // Check if there is another tab with TikTok messages open
      const tabs = await chrome.tabs.query({ url: 'https://*.tiktok.com/messages*' });
      if (tabs.length > 0) {
        targetTabId = tabs[0].id;
        isTikTokTab = true;
        tabWarning.classList.remove('active');
      } else {
        isTikTokTab = false;
        tabWarning.classList.add('active');
        showLog('Tab tiktok.com/messages tidak aktif. Silakan buka halaman pesan TikTok.', 'warn');
      }
    }
  } catch (err) {
    console.error('Error checking active tab:', err);
  }
}

// Ensure content script is injected in target tab
async function ensureContentScriptInjected() {
  if (!targetTabId) {
    await checkActiveTab();
    if (!targetTabId) return false;
  }

  try {
    const response = await chrome.tabs.sendMessage(targetTabId, { action: 'PING' });
    if (response && response.success) {
      return true;
    }
  } catch (e) {
    // Tab might have changed/closed; refresh targetTabId
    await checkActiveTab();
    if (!targetTabId) return false;

    try {
      const retryPing = await chrome.tabs.sendMessage(targetTabId, { action: 'PING' });
      if (retryPing && retryPing.success) return true;
    } catch (e2) {
      // Inject content script manually (handles tabs opened before extension reload)
      try {
        await chrome.scripting.executeScript({
          target: { tabId: targetTabId },
          files: ['content.js']
        });
        await new Promise(r => setTimeout(r, 250));
        const verifyPing = await chrome.tabs.sendMessage(targetTabId, { action: 'PING' });
        return !!(verifyPing && verifyPing.success);
      } catch (injectErr) {
        console.error('Failed to inject content script:', injectErr);
        return false;
      }
    }
  }
  return false;
}

// Unified message sender with automatic injection fallback
async function sendMessageToTab(payload) {
  const ready = await ensureContentScriptInjected();
  if (!ready) {
    throw new Error('Content script tidak dapat dihubungkan ke tab TikTok Messages.');
  }
  try {
    return await chrome.tabs.sendMessage(targetTabId, payload);
  } catch (err) {
    // One automatic retry if receiving end disappeared mid-call
    const reReady = await ensureContentScriptInjected();
    if (!reReady) throw err;
    return await chrome.tabs.sendMessage(targetTabId, payload);
  }
}

// ==========================================
// EVENT LISTENERS
// ==========================================
function setupEventListeners() {
  // 2-Tab Navigation
  const tabButtons = document.querySelectorAll('.tab-btn');
  const tabPanels = document.querySelectorAll('.tab-panel');
  tabButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.tab;
      tabButtons.forEach((b) => {
        const isActive = b === btn;
        b.classList.toggle('active', isActive);
        b.setAttribute('aria-selected', String(isActive));
      });
      tabPanels.forEach((panel) => {
        panel.classList.toggle('active', panel.id === targetId);
      });
    });
  });

  // Open TikTok Tab
  btnOpenTikTok.addEventListener('click', () => {
    chrome.tabs.create({ url: 'https://www.tiktok.com/messages' });
  });

  // Scan Top Chat
  btnScan.addEventListener('click', handleScanChats);
  scanLimitInput.addEventListener('input', () => {
    const val = getValidScanLimit();
    updateScanButtonLabel(val);
    chrome.storage.local.set({ scanLimit: val });
  });
  scanLimitInput.addEventListener('change', () => {
    const val = getValidScanLimit();
    scanLimitInput.value = val;
    updateScanButtonLabel(val);
    chrome.storage.local.set({ scanLimit: val });
  });

  // Manual Add
  btnAddManual.addEventListener('click', handleAddManual);
  manualInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleAddManual();
  });

  // Check / Uncheck All
  btnCheckAll.addEventListener('click', () => {
    contacts.forEach(c => c.checked = true);
    saveContacts();
    renderContacts();
  });

  btnUncheckAll.addEventListener('click', () => {
    contacts.forEach(c => c.checked = false);
    saveContacts();
    renderContacts();
  });

  // Clear All
  btnClearAll.addEventListener('click', () => {
    if (contacts.length === 0) return;
    contacts = [];
    saveContacts();
    renderContacts();
    showLog('Daftar kontak dikosongkan.', 'info');
  });

  // Message Input
  messageInput.addEventListener('input', () => {
    saveMessage();
    updateCharCount();
  });

  // Send Now
  btnSend.addEventListener('click', handleStartSend);

  // Resend Pending (Tab 2)
  if (btnResendPending) {
    btnResendPending.addEventListener('click', handleResendPending);
  }

  // Stop
  btnStop.addEventListener('click', handleStopSend);

  // Export / Import JSON backup
  btnExportJson.addEventListener('click', exportBackupJson);
  btnImportJson.addEventListener('click', () => importFileInput.click());
  importFileInput.addEventListener('change', handleImportJsonFile);

  // Listen for background / content script runtime messages
  chrome.runtime.onMessage.addListener((request) => {
    if (request.action === 'STATUS_UPDATE' && request.state) {
      applyExecutionState(request.state);
    }

    if (request.action === 'TARGET_SENT' && request.id) {
      const targetKey = String(request.id).toLowerCase().trim();
      const sentTime = typeof request.sentTime === 'string' ? request.sentTime : '';
      let matchedLabel = request.id;

      contacts = contacts.map((c) => {
        if (getContactKey(c) === targetKey) {
          matchedLabel = getContactLabel(c);
          return { ...c, sentToday: true, sentTime };
        }
        return c;
      });

      const entry = request.logEntry || `[${sentTime}] ✅ Terkirim ke ${matchedLabel}`;
      if (dailyLogs[dailyLogs.length - 1] !== entry) {
        dailyLogs.push(entry);
      }

      renderContacts();
      renderLogsTab();
    }
  });

  // Sync execution state & contacts via storage changes
  // Juga menangani update setelah auto-reload (content.js scraping pasca reload)
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return;

    if (changes.streakExecutionState?.newValue) {
      const state = changes.streakExecutionState.newValue;
      applyExecutionState(state);

      // Jika scan selesai (isRunning false → setelah sebelumnya scanning),
      // reset tombol Scan yang mungkin masih "tertahan" karena tab reload
      if (!state.isRunning && btnScan.disabled) {
        btnScan.disabled = false;
        btnSend.disabled = false;
        btnStop.disabled = true;
        updateScanButtonLabel(getValidScanLimit());
      }
    }

    if (changes.streakContacts?.newValue && Array.isArray(changes.streakContacts.newValue)) {
      contacts = changes.streakContacts.newValue.map(normalizeContact).filter(c => c && c.id);
      renderContacts();
      renderLogsTab();
    }

    if (changes.dailyLogs?.newValue && Array.isArray(changes.dailyLogs.newValue)) {
      dailyLogs = changes.dailyLogs.newValue;
      renderLogsTab();
    }

    if (typeof changes.lastSentDate?.newValue === 'string') {
      lastSentDate = changes.lastSentDate.newValue;
      renderLogsTab();
    }

    // Jika pendingScan berubah menjadi active:false (content.js reset setelah selesai)
    if (changes.pendingScan?.newValue && changes.pendingScan.newValue.active === false) {
      // Tombol sudah akan direset oleh streakExecutionState handler di atas
    }
  });
}

function updateCharCount() {
  charCount.textContent = `${messageInput.value.length} kar`;
}

// ==========================================
// CONTACT MANAGEMENT
// ==========================================
function handleAddManual() {
  const raw = manualInput.value.trim();
  if (!raw) return;

  const newContact = normalizeContact(raw);
  const newKey = getContactKey(newContact);
  const exists = contacts.some(c => getContactKey(c) === newKey);
  if (exists) {
    showLog(`Kontak "${raw}" sudah ada di daftar.`, 'warn');
    manualInput.value = '';
    return;
  }

  contacts.unshift(newContact);

  manualInput.value = '';
  saveContacts();
  renderContacts();
  showLog(`Berhasil menambah kontak "${getContactLabel(newContact)}".`, 'success');
}

function renderContacts() {
  contactsList.innerHTML = '';

  const checkedCount = contacts.filter(c => c.checked).length;
  targetCounter.textContent = `Target Kontak (${checkedCount}/${contacts.length})`;

  if (contacts.length === 0) {
    emptyState.style.display = 'flex';
    contactsList.style.display = 'none';
    renderLogsTab();
    return;
  }

  emptyState.style.display = 'none';
  contactsList.style.display = 'block';

  contacts.forEach((contact, index) => {
    const item = document.createElement('div');
    item.className = 'contact-item';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = !!contact.checked;
    checkbox.addEventListener('change', (e) => {
      contact.checked = e.target.checked;
      saveContacts();
      const updatedChecked = contacts.filter(c => c.checked).length;
      targetCounter.textContent = `Target Kontak (${updatedChecked}/${contacts.length})`;
      renderLogsTab();
    });

    const labelText = getContactLabel(contact);
    const isGroup = contact.type === 'group';
    const avatarChar = isGroup
      ? '👥'
      : (contact.id || '?').replace(/^@/, '').charAt(0).toUpperCase();

    const avatar = document.createElement('div');
    avatar.className = 'contact-avatar';
    avatar.textContent = avatarChar || '?';

    const nameSpan = document.createElement('span');
    nameSpan.className = 'contact-name';
    nameSpan.title = labelText;

    if (isGroup) {
      const groupBadge = document.createElement('span');
      groupBadge.className = 'contact-group-badge';
      groupBadge.textContent = labelText;
      nameSpan.appendChild(groupBadge);
    } else {
      const primarySpan = document.createElement('span');
      primarySpan.className = 'contact-username';
      primarySpan.textContent = labelText;
      nameSpan.appendChild(primarySpan);
    }

    const removeBtn = document.createElement('button');
    removeBtn.className = 'btn-remove-contact';
    removeBtn.innerHTML = '&times;';
    removeBtn.title = 'Hapus kontak';
    removeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      contacts.splice(index, 1);
      saveContacts();
      renderContacts();
    });

    const statusBadge = document.createElement('span');
    statusBadge.className = 'contact-status-badge';
    if (contact.sentToday === true) {
      statusBadge.classList.add('sent');
      statusBadge.textContent = contact.sentTime ? `✅ ${contact.sentTime}` : '✅ Terkirim';
    } else {
      statusBadge.classList.add('pending');
      statusBadge.textContent = '⏳ Belum';
    }

    item.appendChild(checkbox);
    item.appendChild(avatar);
    item.appendChild(nameSpan);
    item.appendChild(statusBadge);
    item.appendChild(removeBtn);

    // Clicking anywhere on row toggles checkbox
    item.addEventListener('click', (e) => {
      if (e.target !== checkbox && e.target !== removeBtn) {
        checkbox.checked = !checkbox.checked;
        contact.checked = checkbox.checked;
        saveContacts();
        const updatedChecked = contacts.filter(c => c.checked).length;
        targetCounter.textContent = `Target Kontak (${updatedChecked}/${contacts.length})`;
        renderLogsTab();
      }
    });

    contactsList.appendChild(item);
  });

  renderLogsTab();
}

function saveContacts() {
  chrome.storage.local.set({ streakContacts: contacts });
}

function saveMessage() {
  chrome.storage.local.set({ streakMsg: messageInput.value, streakMessage: messageInput.value });
}

function exportBackupJson() {
  const payload = {
    version: '3.4.0',
    exportedAt: new Date().toISOString(),
    scanLimit: getValidScanLimit(),
    streakMsg: messageInput.value,
    streakContacts: contacts
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'tiktok-streak-backup.json';
  a.click();
  URL.revokeObjectURL(url);
  showLog(`Backup JSON berhasil diexport (${contacts.length} kontak).`, 'success');
}

function handleImportJsonFile(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;

  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result || '{}'));
      const rawList = Array.isArray(parsed) ? parsed : parsed.streakContacts;
      if (!Array.isArray(rawList)) {
        showLog('Format JSON tidak valid (daftar kontak tidak ditemukan).', 'error');
        return;
      }

      const importedContacts = rawList.map(normalizeContact).filter(c => c && c.id);
      contacts = importedContacts;
      saveContacts();

      if (typeof parsed.scanLimit === 'number' || typeof parsed.scanLimit === 'string') {
        const lim = parseInt(parsed.scanLimit, 10);
        if (!isNaN(lim) && lim >= 1 && lim <= 200) {
          scanLimitInput.value = lim;
          updateScanButtonLabel(lim);
          chrome.storage.local.set({ scanLimit: lim });
        }
      }

      const importedMsg = typeof parsed.streakMsg === 'string'
        ? parsed.streakMsg
        : (typeof parsed.streakMessage === 'string' ? parsed.streakMessage : null);
      if (importedMsg !== null) {
        messageInput.value = importedMsg;
        saveMessage();
        updateCharCount();
      }

      renderContacts();
      showLog(`Backup berhasil diimport (${contacts.length} kontak).`, 'success');
    } catch (err) {
      showLog('Gagal membaca file JSON backup.', 'error');
    }
  };
  reader.readAsText(file);
}

function getValidScanLimit() {
  const parsed = parseInt(scanLimitInput.value, 10);
  if (isNaN(parsed) || parsed < 1) return DEFAULT_SCAN_LIMIT;
  if (parsed > 200) return 200;
  return parsed;
}

function updateScanButtonLabel(limit) {
  if (!btnScan.disabled) {
    scanBtnText.textContent = `⚡ Scan Top ${limit} Chat`;
  }
}

// ==========================================
// AUTO-SCRAPE TOP N CHATS (dengan Auto-Reload)
// ==========================================
async function handleScanChats() {
  const limit = getValidScanLimit();
  scanLimitInput.value = limit;
  chrome.storage.local.set({ scanLimit: limit });

  if (!isTikTokTab || !targetTabId) {
    showLog('Tab tiktok.com/messages tidak aktif. Silakan buka halaman pesan TikTok.', 'warn');
    return;
  }

  btnScan.disabled = true;
  btnSend.disabled = true;
  btnStop.disabled = false;
  scanBtnText.textContent = `⏳ Mereload & Memindai Top ${limit}...`;
  showLog(`🔄 Me-reload tab TikTok lalu scan ${limit} chat teratas...`, 'info');

  try {
    // 1. Simpan pendingScan ke storage agar content.js mengeksekusi setelah reload
    await chrome.storage.local.set({
      pendingScan: { active: true, limit: limit }
    });

    // 2. Reload tab — content.js akan auto-detect pendingScan.active setelah load
    await chrome.tabs.reload(targetTabId);

    // 3. Tunggu content script selesai (listen lewat storage changes)
    showLog(`⏳ Tab dimuat ulang. Scan ${limit} chat akan dimulai otomatis...`, 'info');

    // Popup akan menerima update state via chrome.storage.onChanged
    // (content.js memanggil updateState() selama scraping)
    // Tidak perlu polling aktif di sini — biarkan onChanged listener menanganinya.

  } catch (err) {
    console.error('Error during scan with reload:', err);
    // Fallback: scan tanpa reload jika tab reload gagal
    await chrome.storage.local.set({ pendingScan: { active: false, limit: limit } });
    showLog('Reload gagal, mencoba scan langsung...', 'warn');

    try {
      const response = await sendMessageToTab({ action: 'SCAN_TOP_CHATS', limit: limit });
      if (response && response.success && Array.isArray(response.contacts)) {
        _applyScanResult(response.contacts, limit);
      } else {
        showLog(response?.error || 'Tidak ada chat yang ditemukan di sidebar.', 'warn');
      }
    } catch (innerErr) {
      showLog('Gagal menghubungkan ke tab TikTok. Pastikan Anda berada di tiktok.com/messages.', 'error');
    }

    btnScan.disabled = false;
    btnSend.disabled = false;
    btnStop.disabled = true;
    updateScanButtonLabel(getValidScanLimit());
  }
}

// Terapkan hasil scan ke daftar kontak popup (dipanggil dari fallback atau storage onChanged)
function _applyScanResult(rawScanned, limit) {
  const scannedContacts = rawScanned.map(normalizeContact).filter(c => c && c.id);
  if (scannedContacts.length === 0) {
    showLog('Tidak ada chat ditemukan di sidebar. Pastikan daftar chat sudah termuat & Anda sudah login.', 'warn');
    return;
  }

  const existingMap = new Map(contacts.map(c => [getContactKey(c), c]));
  const merged = [];
  const seenKeys = new Set();

  scannedContacts.forEach(sc => {
    const key = getContactKey(sc);
    if (!key || seenKeys.has(key)) return;
    seenKeys.add(key);
    const prev = existingMap.get(key);
    merged.push({
      id: sc.id,
      label: sc.label,
      type: sc.type,
      checked: prev ? prev.checked : true,
      sentToday: prev ? !!prev.sentToday : false,
      sentTime: prev ? (prev.sentTime || '') : ''
    });
  });

  contacts.forEach(c => {
    const key = getContactKey(c);
    if (key && !seenKeys.has(key)) { seenKeys.add(key); merged.push(c); }
  });

  contacts = merged;
  saveContacts();
  renderContacts();
  renderLogsTab();

  if (scannedContacts.length < limit) {
    showLog(`✅ Selesai! Daftar chat mencapai batas bawah (${scannedContacts.length}/${limit} chat ditemukan).`, 'success');
  } else {
    showLog(`✅ Sukses! ${scannedContacts.length} chat dipindai berurutan dari sidebar.`, 'success');
  }

  btnScan.disabled = false;
  btnSend.disabled = false;
  btnStop.disabled = true;
  updateScanButtonLabel(getValidScanLimit());
}

// ==========================================
// EXECUTION & LOGGING
// ==========================================
function showResendNotice(text, type = 'info') {
  if (!resendNotice) return;
  if (!text) {
    resendNotice.hidden = true;
    resendNotice.textContent = '';
    resendNotice.className = 'resend-notice';
    return;
  }
  resendNotice.hidden = false;
  resendNotice.textContent = text;
  resendNotice.className = `resend-notice ${type}`;
}

async function dispatchStreakSending(targets, { fromResend = false } = {}) {
  const message = messageInput.value.trim();
  if (!message) {
    const msg = 'Isi pesan streak tidak boleh kosong.';
    showLog(msg, 'warn');
    if (fromResend) showResendNotice(msg, 'warn');
    return;
  }

  btnSend.disabled = true;
  if (btnResendPending) btnResendPending.disabled = true;
  btnStop.disabled = false;

  const initMsg = `Menginisialisasi pengiriman ke ${targets.length} target...`;
  showLog(initMsg, 'info');
  if (fromResend) showResendNotice(`🚀 Memulai kirim ulang ${targets.length} target yang belum terkirim...`, 'info');

  try {
    await sendMessageToTab({
      action: 'START_STREAK',
      contacts: targets,
      message: message
    });
  } catch (err) {
    console.error('Error starting streak:', err);
    const errMsg = 'Gagal mengirim perintah ke halaman TikTok. Buka tab tiktok.com/messages.';
    showLog(errMsg, 'error');
    if (fromResend) showResendNotice(errMsg, 'error');
    btnSend.disabled = false;
    if (btnResendPending) btnResendPending.disabled = false;
    btnStop.disabled = true;
  }
}

async function handleStartSend() {
  await ensureSameDayOrReset();

  const selectedTargets = contacts.filter(c => c.checked);
  if (selectedTargets.length === 0) {
    showLog('Pilih minimal 1 kontak target (centang checkbox).', 'warn');
    return;
  }

  await dispatchStreakSending(selectedTargets, { fromResend: false });
}

async function handleResendPending() {
  await ensureSameDayOrReset();

  const pendingTargets = contacts.filter(c => c.checked === true && c.sentToday !== true);
  if (pendingTargets.length === 0) {
    const doneMsg = '✅ Semua target yang dicentang sudah terkirim hari ini!';
    showLog(doneMsg, 'success');
    showResendNotice(doneMsg, 'success');
    return;
  }

  await dispatchStreakSending(pendingTargets, { fromResend: true });
}

async function handleStopSend() {
  btnStop.disabled = true;
  showLog('Mengirim sinyal penghentian...', 'warn');

  try {
    await sendMessageToTab({ action: 'STOP_SENDING' });
  } catch (err) {
    console.error('Error stopping streak:', err);
    // Fallback: reset running state in storage if tab was closed
    const resetState = {
      isRunning: false,
      stopRequested: false,
      currentStep: 0,
      totalSteps: 0,
      currentContact: '',
      lastLog: '⏹ Pengiriman dihentikan (tab tidak merespons).',
      logType: 'warn'
    };
    chrome.storage.local.set({ streakExecutionState: resetState });
    applyExecutionState(resetState);
  }
}

function applyExecutionState(state) {
  if (!state) return;

  isRunning = !!state.isRunning;

  if (isRunning) {
    btnSend.disabled = true;
    if (btnResendPending) btnResendPending.disabled = true;
    btnStop.disabled = false;
    btnScan.disabled = true;
    statusDot.className = 'status-dot active';
    statusStateText.textContent = 'Berjalan';
  } else {
    btnSend.disabled = false;
    if (btnResendPending) btnResendPending.disabled = false;
    btnStop.disabled = true;
    btnScan.disabled = false;
    statusDot.className = 'status-dot';
    statusStateText.textContent = 'Siap';
  }

  // Progress Bar
  if (state.totalSteps > 0) {
    const percent = Math.min(100, Math.round((state.currentStep / state.totalSteps) * 100));
    progressFill.style.width = `${percent}%`;
  } else {
    progressFill.style.width = '0%';
  }

  if (state.lastLog) {
    showLog(state.lastLog, state.logType || 'info');
  }
}

function showLog(text, type = 'info') {
  logMessage.textContent = text;
  logMessage.className = `log-message ${type}`;
}

async function pollContentScriptStatus() {
  if (!targetTabId) {
    // If browser restarted without an active TikTok tab while isRunning was persisted true, reset UI cleanly
    if (isRunning) {
      const resetState = {
        isRunning: false,
        stopRequested: false,
        currentStep: 0,
        totalSteps: 0,
        currentContact: '',
        lastLog: 'Siap mengirim dari daftar tersimpan. Klik "▶ Kirim Sekarang".',
        logType: 'info'
      };
      chrome.storage.local.set({ streakExecutionState: resetState });
      applyExecutionState(resetState);
    }
    return;
  }

  try {
    const response = await chrome.tabs.sendMessage(targetTabId, { action: 'GET_STATUS' });
    if (response && response.success && response.state) {
      applyExecutionState(response.state);
      chrome.storage.local.set({ streakExecutionState: response.state });
    }
  } catch (e) {
    // Content script was not running (e.g. fresh browser launch / page reload)
    if (isRunning) {
      const resetState = {
        isRunning: false,
        stopRequested: false,
        currentStep: 0,
        totalSteps: 0,
        currentContact: '',
        lastLog: 'Siap mengirim dari daftar tersimpan. Klik "▶ Kirim Sekarang".',
        logType: 'info'
      };
      chrome.storage.local.set({ streakExecutionState: resetState });
      applyExecutionState(resetState);
    }
  }
}

function renderLogsTab() {
  if (!summarySentCount || !summaryPendingCount || !pendingList || !activityLogList) return;

  const sentTargets = contacts.filter(c => c.checked && c.sentToday === true);
  const pendingTargets = contacts.filter(c => c.checked && c.sentToday !== true);

  summarySentCount.textContent = String(sentTargets.length);
  summaryPendingCount.textContent = String(pendingTargets.length);

  if (pendingCounter) {
    pendingCounter.textContent = `Belum Terkirim / Gagal (${pendingTargets.length})`;
  }
  if (logDateLabel) {
    logDateLabel.textContent = lastSentDate || getLocalTodayDate();
  }

  // Render daftar belum terkirim
  pendingList.innerHTML = '';
  if (pendingTargets.length === 0) {
    if (pendingEmptyState) pendingEmptyState.style.display = 'flex';
    pendingList.style.display = 'none';
  } else {
    if (pendingEmptyState) pendingEmptyState.style.display = 'none';
    pendingList.style.display = 'block';
    pendingTargets.forEach((contact) => {
      const row = document.createElement('div');
      row.className = 'pending-item';

      const nameEl = document.createElement('span');
      nameEl.className = 'pending-item-name';
      nameEl.textContent = getContactLabel(contact);

      const tagEl = document.createElement('span');
      tagEl.className = 'pending-item-tag';
      tagEl.textContent = '⏳ Belum';

      row.appendChild(nameEl);
      row.appendChild(tagEl);
      pendingList.appendChild(row);
    });
  }

  // Render riwayat dailyLogs (terbaru di atas agar langsung terlihat)
  activityLogList.innerHTML = '';
  if (!Array.isArray(dailyLogs) || dailyLogs.length === 0) {
    if (activityLogEmpty) activityLogEmpty.style.display = 'flex';
    activityLogList.style.display = 'none';
  } else {
    if (activityLogEmpty) activityLogEmpty.style.display = 'none';
    activityLogList.style.display = 'block';
    [...dailyLogs].reverse().forEach((entry) => {
      const line = document.createElement('div');
      line.className = 'activity-log-entry';
      if (typeof entry === 'string' && (entry.includes('❌') || entry.includes('⚠️'))) {
        line.classList.add('error');
      }
      line.textContent = String(entry);
      activityLogList.appendChild(line);
    });
  }
}
