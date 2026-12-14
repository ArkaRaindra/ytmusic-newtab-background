/**
 * Content script untuk music.youtube.com.
 *
 * Membaca state pemutar (lagu, artis, artwork, posisi, status) lalu
 * mengirimkannya ke service worker. Media Session API dipakai dulu karena
 * stabil, dengan fallback scraping DOM player bar.
 */
(() => {
  if (globalThis.__ytmvtInjected) return;
  globalThis.__ytmvtInjected = true;

  const HEARTBEAT_MS = 1800;
  const POLL_MS = 900;

  let lastSignature = '';
  let lastSentAt = 0;
  let timer = null;

  function textOf(element) {
    return element ? String(element.textContent || '').replace(/\s+/g, ' ').trim() : '';
  }

  function readFromDom() {
    const bar = document.querySelector('ytmusic-player-bar');
    if (!bar) return null;
    const title = textOf(bar.querySelector('.title'));
    if (!title) return null;
    const byline = bar.querySelector('.byline');
    const artist = byline
      ? textOf(byline.querySelector('a') || byline).split('•')[0].trim()
      : '';
    const image = bar.querySelector('img');
    const artwork = image && image.src && image.src.startsWith('http') ? image.src : '';
    return { title, artist, album: '', artwork };
  }

  function readFromMediaSession() {
    const metadata = navigator.mediaSession && navigator.mediaSession.metadata;
    if (!metadata || !metadata.title) return null;
    const artworkList = metadata.artwork || [];
    const artwork = artworkList.length ? artworkList[artworkList.length - 1].src : '';
    return {
      title: metadata.title,
      artist: metadata.artist || '',
      album: metadata.album || '',
      artwork: artwork || '',
    };
  }

  function readPlayer() {
    const base = readFromMediaSession() || readFromDom();
    if (!base) return null;

    const video = document.querySelector('video');
    const playing = video ? !video.paused && !video.ended : false;
    const position = video && Number.isFinite(video.currentTime) ? video.currentTime : 0;
    const duration = video && Number.isFinite(video.duration) ? video.duration : 0;

    return {
      title: base.title,
      artist: base.artist,
      album: base.album,
      artwork: base.artwork,
      playing,
      position: Math.max(0, Math.round(position * 10) / 10),
      duration: Math.max(0, Math.round(duration * 10) / 10),
    };
  }

  function send(state) {
    try {
      const result = chrome.runtime.sendMessage({ type: 'YTM_STATE', state });
      if (result && typeof result.catch === 'function') result.catch(() => {});
    } catch {
      /* extension direload: abaikan */
    }
  }

  function tick() {
    const state = readPlayer();
    if (!state) return;
    const signature = `${state.title}|${state.artist}|${state.playing ? 1 : 0}`;
    const now = Date.now();
    // Kirim saat lagu/status berubah, atau heartbeat agar progress tetap akurat.
    if (signature !== lastSignature || now - lastSentAt > HEARTBEAT_MS) {
      lastSignature = signature;
      lastSentAt = now;
      send(state);
    }
  }

  chrome.runtime.onMessage.addListener((message, _sender, respond) => {
    if (message && message.type === 'GET_TRACK') {
      try {
        respond(readPlayer());
      } catch {
        respond(null);
      }
      return false;
    }
    return false;
  });

  // Timer di tab background bisa di-throttle Chrome, jadi halaman new tab juga
  // meminta state secara aktif lewat service worker (GET_TRACK).
  tick();
  timer = setInterval(tick, POLL_MS);

  window.addEventListener('pagehide', () => {
    if (timer) clearInterval(timer);
  }, { once: true });
})();
