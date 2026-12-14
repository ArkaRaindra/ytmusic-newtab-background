/**
 * Lapisan tipis di atas chrome.runtime / chrome.storage supaya halaman new tab
 * bisa juga dijalankan sebagai preview biasa (tanpa ekstensi).
 */

import { DEFAULT_SETTINGS } from './settings.js';

export { DEFAULT_SETTINGS };

async function send(message) {
  const response = await chrome.runtime.sendMessage(message);
  if (response && response.error) throw new Error(response.error);
  return response || {};
}

function createExtensionApi() {
  return {
    async getState() {
      return send({ type: 'GET_STATE', force: true });
    },
    async resolve(track) {
      const response = await send({ type: 'RESOLVE', track });
      return {
        matches: Array.isArray(response.matches) ? response.matches : [],
        pinned: Boolean(response.pinned),
      };
    },
    async search(query) {
      const response = await send({ type: 'SEARCH', query });
      const groups = response.groups || {};
      return { anime: groups.anime || [], artists: groups.artists || [] };
    },
    async pin(track, match) {
      await send({ type: 'PIN', track, match });
    },
    async unpin(track) {
      await send({ type: 'UNPIN', track });
    },
    async clearCache() {
      await send({ type: 'CLEAR_CACHE' });
    },
    async getSettings() {
      const stored = await chrome.storage.local.get('settings');
      return { ...DEFAULT_SETTINGS, ...(stored.settings || {}) };
    },
    async saveSettings(settings) {
      await chrome.storage.local.set({ settings });
    },
    onTrack(callback) {
      chrome.runtime.onMessage.addListener((message) => {
        if (message && message.type === 'TRACK') callback(message.track || null);
      });
    },
    openMusic() {
      chrome.tabs.create({ url: 'https://music.youtube.com/' });
    },
    openExternal(url) {
      chrome.tabs.create({ url });
    },
  };
}

export async function createApi() {
  const isExtension =
    typeof chrome !== 'undefined' &&
    chrome.runtime &&
    chrome.runtime.id &&
    location.protocol === 'chrome-extension:';
  if (isExtension) return createExtensionApi();
  const { createPreviewApi } = await import('./preview.js');
  return createPreviewApi();
}
