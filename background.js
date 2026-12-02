// TikTok Streak Manager - Background Service Worker

const REMINDER_NOTIFICATION_ID = 'daily-streak-reminder';
const SNOOZE_ALARM_NAME = 'snooze-streak';
const TIKTOK_MESSAGES_URL = 'https://www.tiktok.com/messages';

let closedByActionButton = false;

/**
 * Mengembalikan tanggal lokal hari ini dalam format YYYY-MM-DD.
 */
function getLocalTodayDate() {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Cek apakah masih ada target dicentang yang belum terkirim hari ini,
 * atau daftar target masih kosong.
 */
function shouldRemindToday(contacts, lastSentDate, today) {
  if (!Array.isArray(contacts) || contacts.length === 0) {
    return true;
  }

  const checkedContacts = contacts.filter((c) => {
    if (!c) return false;
    if (typeof c === 'string') return true;
    return c.checked === true;
  });

  if (checkedContacts.length === 0) {
    return false;
  }

  // Jika lastSentDate bukan hari ini, status sentToday lama dianggap belum terkirim hari ini
  if (lastSentDate !== today) {
    return true;
  }

  return checkedContacts.some((c) => c.sentToday !== true);
}

/**
 * Menampilkan notifikasi pengingat harian.
 */
function showDailyReminderNotification() {
  closedByActionButton = false;
  chrome.notifications.create(REMINDER_NOTIFICATION_ID, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/icon128.png'),
    title: '🔥 Nyalain Api TikTok Hari Ini!',
    message: 'Streak harian belum dikirim. Pilih mode pengiriman:',
    buttons: [
      { title: 'Auto Streak' },
      { title: 'Manual' }
    ],
    requireInteraction: true
  });
}

/**
 * Memeriksa kondisi dan menampilkan notifikasi pengingat harian bila memenuhi syarat.
 */
async function checkAndShowDailyReminder({ ignoreLastReminderDate = false } = {}) {
  try {
    const today = getLocalTodayDate();
    const data = await chrome.storage.local.get([
      'lastReminderDate',
      'lastSentDate',
      'streakContacts'
    ]);

    const contacts = Array.isArray(data.streakContacts) ? data.streakContacts : [];
    const alreadyRemindedToday = data.lastReminderDate === today;

    if (!ignoreLastReminderDate && alreadyRemindedToday) {
      return;
    }

    if (!shouldRemindToday(contacts, data.lastSentDate || '', today)) {
      await chrome.alarms.clear(SNOOZE_ALARM_NAME);
      return;
    }

    await chrome.storage.local.set({ lastReminderDate: today });
    showDailyReminderNotification();
  } catch (err) {
    console.error('[TSM Background] Gagal memeriksa reminder harian:', err);
  }
}

// Jalankan pemeriksaan saat Chrome pertama kali dibuka
chrome.runtime.onStartup.addListener(() => {
  checkAndShowDailyReminder({ ignoreLastReminderDate: false });
});

// Jalankan kembali saat alarm snooze berbunyi
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm && alarm.name === SNOOZE_ALARM_NAME) {
    checkAndShowDailyReminder({ ignoreLastReminderDate: true });
  }
});

// Handler tombol notifikasi: Auto Streak (0) & Manual (1)
chrome.notifications.onButtonClicked.addListener(async (notificationId, buttonIndex) => {
  if (notificationId !== REMINDER_NOTIFICATION_ID) return;

  closedByActionButton = true;
  const isAutoStreak = buttonIndex === 0;

  try {
    await chrome.storage.local.set({ autoFlowPending: isAutoStreak });
    await chrome.alarms.clear(SNOOZE_ALARM_NAME);
  } catch (err) {
    console.error('[TSM Background] Gagal menyimpan pilihan mode reminder:', err);
  }

  chrome.notifications.clear(REMINDER_NOTIFICATION_ID);
  chrome.tabs.create({ url: TIKTOK_MESSAGES_URL });
});

// Handler saat notifikasi ditutup (Close / X) tanpa mengklik tombol aksi
chrome.notifications.onClosed.addListener(async (notificationId, byUser) => {
  if (notificationId !== REMINDER_NOTIFICATION_ID) return;

  if (closedByActionButton) {
    closedByActionButton = false;
    return;
  }

  if (!byUser) return;

  try {
    await chrome.alarms.create(SNOOZE_ALARM_NAME, { delayInMinutes: 10 });
  } catch (err) {
    console.error('[TSM Background] Gagal menjadwalkan snooze reminder:', err);
  }
});
