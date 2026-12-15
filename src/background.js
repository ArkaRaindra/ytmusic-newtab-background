/**
 * Service worker: menyimpan state pemutar YouTube Music, melakukan resolusi
 * lagu -> tema anime (dengan cache), dan membuka halaman pemutar.
 */
import {
  fetchArtistIndex,
  resolveMatches,
  searchLibrary,
  trackKey,
} from './matcher.js';

const YTM_URL_PATTERN = 'https://music.youtube.com/*';
const SESSION_STATE = 'ytmState';
const CACHE_KEY = 'themeCache';
const PINS_KEY = 'pins';
const INDEX_KEY = 'artistIndex';
const PAGE_FILE = 'newtab.html';
const PAGE_URL = chrome.runtime.getURL(PAGE_FILE);

const DAY = 24 * 60 * 60 * 1000;
const CACHE_TTL = 45 * DAY;
const EMPTY_TTL = 3 * DAY;
const INDEX_TTL = 7 * DAY;

let currentState = null;
let indexPromise = null;

/* ------------------------------------------------------------------ state */

function loadState() {
  if (currentState) return Promise.resolve(currentState);
  return chrome.storage.session.get(SESSION_STATE).then((result) => {
    currentState = result[SESSION_STATE] || null;
    return currentState;
  });
}

async function saveState(state) {
  currentState = state;
  await chrome.storage.session.set({ [SESSION_STATE]: state });
}

async function clearState() {
  currentState = null;
  await chrome.storage.session.remove(SESSION_STATE);
}

function broadcast(message) {
  try {
    const pending = chrome.runtime.sendMessage(message);
    if (pending && typeof pending.catch === 'function') pending.catch(() => {});
  } catch {
    /* tidak ada penerima */
  }
}

/* --------------------------------------------------------------- fetching */

async function getArtistIndex() {
  const stored = await chrome.storage.local.get(INDEX_KEY);
  const cached = stored[INDEX_KEY];
  if (cached && Array.isArray(cached.list) && Date.now() - cached.at < INDEX_TTL) {
    return cached.list;
  }
  if (!indexPromise) {
    indexPromise = fetchArtistIndex()
      .then(async (list) => {
        await chrome.storage.local.set({ [INDEX_KEY]: { at: Date.now(), list } });
        return list;
      })
      .finally(() => {
        indexPromise = null;
      });
  }
  try {
    return await indexPromise;
  } catch {
    return cached?.list || [];
  }
}

function trimCache(cache, max = 400) {
  const keys = Object.keys(cache);
  if (keys.length <= max) return;
  keys
    .sort((a, b) => (cache[a]?.at || 0) - (cache[b]?.at || 0))
    .slice(0, keys.length - max)
    .forEach((key) => delete cache[key]);
}

/* --------------------------------------------------------------- messaging */

async function pingTab(tabId) {
  const timeout = new Promise((resolve) => setTimeout(() => resolve(null), 1500));
  const request = chrome.tabs
    .sendMessage(tabId, { type: 'GET_TRACK' })
    .catch(() => null);
  return Promise.race([request, timeout]);
}

async function injectContentScript(tabId) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['src/content.js'],
    });
  } catch {
    /* mungkin tab belum siap, dsb. */
  }
}

async function pingTabs() {
  let tabs = [];
  try {
    tabs = await chrome.tabs.query({ url: YTM_URL_PATTERN });
  } catch {
    return { track: currentState, hasTab: Boolean(currentState) };
  }
  if (!tabs.length) {
    if (currentState) {
      await clearState();
      broadcast({ type: 'TRACK', track: null });
    }
    return { track: null, hasTab: false };
  }

  const results = await Promise.all(
    tabs.map(async (tab) => ({ tab, state: await pingTab(tab.id) })),
  );
  const hit = results.find((entry) => entry.state && entry.state.title);

  if (!hit) {
    await Promise.all(results.filter((entry) => !entry.state).map((entry) => injectContentScript(entry.tab.id)));
    // Coba sekali lagi setelah injeksi (tab lama dari sebelum ekstensi dipasang).
    for (const entry of results.filter((result) => !result.state)) {
      const state = await pingTab(entry.tab.id);
      if (state && state.title) {
        await saveState({ ...state, tabId: entry.tab.id, receivedAt: Date.now() });
        broadcast({ type: 'TRACK', track: currentState });
        return { track: currentState, hasTab: true };
      }
    }
    return { track: currentState, hasTab: true };
  }

  const next = { ...hit.state, tabId: hit.tab.id, receivedAt: Date.now() };
  const changed =
    !currentState ||
    currentState.title !== next.title ||
    currentState.artist !== next.artist ||
    currentState.playing !== next.playing;
  await saveState(next);
  if (changed) broadcast({ type: 'TRACK', track: next });
  return { track: next, hasTab: true };
}

async function ensureFresh(force = false) {
  const state = await loadState();
  if (!force && state && Date.now() - (state.receivedAt || 0) < 2000) {
    return { track: state, hasTab: true };
  }
  return pingTabs();
}

/* ------------------------------------------------------------------ resolve */

async function resolveTrack(track) {
  const key = trackKey(track);
  if (!key || key === '|') return { matches: [], pinned: false };

  const [pinStore, cacheStore] = await Promise.all([
    chrome.storage.local.get(PINS_KEY),
    chrome.storage.local.get(CACHE_KEY),
  ]);
  const pins = pinStore[PINS_KEY] || {};
  if (pins[key]) return { matches: [pins[key]], pinned: true };

  const cache = cacheStore[CACHE_KEY] || {};
  const entry = cache[key];
  if (entry) {
    const ttl = entry.matches?.length ? CACHE_TTL : EMPTY_TTL;
    if (Date.now() - entry.at < ttl) {
      return { matches: entry.matches, pinned: false, cached: true };
    }
  }

  const artistIndex = await getArtistIndex();
  const matches = await resolveMatches(track, artistIndex);

  cache[key] = { at: Date.now(), matches };
  trimCache(cache);
  await chrome.storage.local.set({ [CACHE_KEY]: cache });
  return { matches, pinned: false };
}

async function pinMatch(track, match) {
  const key = trackKey(track);
  if (!key || !match) return { ok: false };
  const [pinStore, cacheStore] = await Promise.all([
    chrome.storage.local.get(PINS_KEY),
    chrome.storage.local.get(CACHE_KEY),
  ]);
  const pins = pinStore[PINS_KEY] || {};
  pins[key] = match;
  const cache = cacheStore[CACHE_KEY] || {};
  cache[key] = { at: Date.now(), matches: [match] };
  trimCache(cache);
  await chrome.storage.local.set({ [PINS_KEY]: pins, [CACHE_KEY]: cache });
  return { ok: true };
}

async function unpinMatch(track) {
  const key = trackKey(track);
  const [pinStore, cacheStore] = await Promise.all([
    chrome.storage.local.get(PINS_KEY),
    chrome.storage.local.get(CACHE_KEY),
  ]);
  const pins = pinStore[PINS_KEY] || {};
  delete pins[key];
  const cache = cacheStore[CACHE_KEY] || {};
  delete cache[key];
  await chrome.storage.local.set({ [PINS_KEY]: pins, [CACHE_KEY]: cache });
  return { ok: true };
}

async function manualSearch(query) {
  const artistIndex = await getArtistIndex().catch(() => []);
  const groups = await searchLibrary(query, artistIndex);
  return groups;
}

/* ---------------------------------------------------------------- listeners */

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const type = message?.type;
  if (!type) return false;

  (async () => {
    try {
      switch (type) {
        case 'YTM_STATE': {
          const previous = await loadState();
          const next = {
            ...message.state,
            tabId: sender?.tab?.id,
            receivedAt: Date.now(),
          };
          await saveState(next);
          const changed =
            !previous ||
            previous.title !== next.title ||
            previous.artist !== next.artist ||
            previous.playing !== next.playing;
          if (changed) broadcast({ type: 'TRACK', track: next });
          sendResponse({ ok: true });
          break;
        }
        case 'GET_STATE': {
          sendResponse(await ensureFresh(message.force));
          break;
        }
        case 'RESOLVE': {
          sendResponse(await resolveTrack(message.track));
          break;
        }
        case 'SEARCH': {
          sendResponse({ groups: await manualSearch(message.query) });
          break;
        }
        case 'PIN': {
          sendResponse(await pinMatch(message.track, message.match));
          break;
        }
        case 'UNPIN': {
          sendResponse(await unpinMatch(message.track));
          break;
        }
        case 'CLEAR_CACHE': {
          await chrome.storage.local.remove([CACHE_KEY]);
          sendResponse({ ok: true });
          break;
        }
        default:
          sendResponse({ error: 'Unknown message' });
      }
    } catch (error) {
      sendResponse({ error: error?.message || String(error) });
    }
  })();

  return true;
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const state = await loadState();
  if (!state || state.tabId !== tabId) return;
  let tabs = [];
  try {
    tabs = await chrome.tabs.query({ url: YTM_URL_PATTERN });
  } catch {
    return;
  }
  if (!tabs.length) {
    await clearState();
    broadcast({ type: 'TRACK', track: null });
  }
});

chrome.runtime.onInstalled.addListener(() => {
  // Tab YouTube Music yang sudah terbuka sebelum ekstensi dipasang.
  chrome.tabs.query({ url: YTM_URL_PATTERN }).then((tabs) => {
    tabs.forEach((tab) => injectContentScript(tab.id));
  });
});

async function openPage() {
  let tab = null;

  // Pakai kembali tab pemutar yang sudah terbuka supaya klik ikon tidak
  // menumpuk banyak tab. Kalau query tidak diizinkan, cukup buat tab baru.
  try {
    const pages = await chrome.tabs.query({ url: `${PAGE_URL}*` });
    tab = pages[0] || null;
  } catch {
    /* lanjut dengan tab baru */
  }

  if (tab?.id != null) {
    try {
      await chrome.tabs.update(tab.id, { active: true });
    } catch {
      tab = null;
    }
    if (tab?.windowId != null) {
      await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
    }
  }

  if (!tab) tab = await chrome.tabs.create({ url: PAGE_URL });

  if (tab?.windowId == null) return;
  const stored = await chrome.storage.local.get('settings');
  if (!stored.settings?.fullscreen) return;
  await chrome.windows.update(tab.windowId, { state: 'fullscreen' }).catch(() => {});
}

chrome.action.onClicked.addListener(() => {
  openPage().catch(() => {});
});
