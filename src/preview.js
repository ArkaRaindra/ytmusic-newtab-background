/**
 * Mode preview: dipakai saat newtab.html dibuka di browser biasa (mis.
 * `npm run preview`). Meniru API ekstensi dengan data contoh.
 */
import { DEFAULT_SETTINGS } from './settings.js';
import { normalizeText, trackKey } from './matcher.js';

const SETTINGS_KEY = 'ytmvt:settings';
const PINS_KEY = 'ytmvt:pins';

function cover(initials, palette) {
  const [top, bottom, glow] = palette;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/>
      </linearGradient>
      <radialGradient id="r" cx="0.72" cy="0.18" r="0.85">
        <stop offset="0" stop-color="${glow}" stop-opacity="0.85"/>
        <stop offset="1" stop-color="${glow}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="600" height="600" fill="url(#g)"/>
    <rect width="600" height="600" fill="url(#r)"/>
    <circle cx="486" cy="474" r="196" fill="#ffffff" opacity="0.055"/>
    <circle cx="112" cy="118" r="128" fill="#000000" opacity="0.14"/>
    <text x="46" y="520" font-family="Segoe UI, Inter, sans-serif" font-size="118" font-weight="700" fill="#ffffff" opacity="0.92">${initials}</text>
  </svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

const FIXTURES = [
  {
    title: 'Yukitoki',
    artist: 'yanaginagi',
    album: 'Yukitoki',
    artwork: cover('Y', ['#2a1746', '#7d2948', '#ff9ab5']),
    matches: [
      {
        videoUrl: 'https://v.animethemes.moe/OreGairu-OP1.webm',
        themeName: 'Yukitoki',
        themeType: 'OP1',
        anime: 'Yahari Ore no Seishun Love Comedy wa Machigatteiru',
        year: 2013,
        artist: 'Nagi Yanagi',
        source: 'themes.moe',
      },
    ],
  },
  {
    title: 'Harumodoki',
    artist: 'yanaginagi',
    album: 'Harumodoki',
    artwork: cover('H', ['#102a3c', '#2f6f7d', '#9be8ff']),
    matches: [
      {
        videoUrl: 'https://v.animethemes.moe/OreGairuS2-OP1.webm',
        themeName: 'Harumodoki',
        themeType: 'OP1',
        anime: 'Yahari Ore no Seishun Love Comedy wa Machigatteiru. Zoku',
        year: 2015,
        artist: 'Nagi Yanagi',
        source: 'themes.moe',
      },
    ],
  },
  {
    title: 'Gurenge',
    artist: 'LiSA',
    album: 'Gurenge',
    artwork: cover('G', ['#3d1020', '#8a2a1c', '#ffb35c']),
    matches: [
      {
        videoUrl: 'https://v.animethemes.moe/KimetsuNoYaiba-OP1-NCBD1080.webm',
        themeName: 'Gurenge',
        themeType: 'OP1',
        anime: 'Kimetsu no Yaiba',
        year: 2019,
        artist: 'LiSA',
        source: 'themes.moe',
      },
    ],
  },
  {
    title: 'Idol',
    artist: 'YOASOBI',
    album: 'Idol',
    artwork: cover('I', ['#1b1040', '#5c2a8a', '#ffd0f0']),
    matches: [
      {
        videoUrl: 'https://v.animethemes.moe/OshiNoKo-OP1-NCBD1080.webm',
        themeName: 'Idol',
        themeType: 'OP1',
        anime: 'Oshi no Ko',
        year: 2023,
        artist: 'YOASOBI',
        source: 'themes.moe',
      },
    ],
  },
  {
    title: 'Blue Bird',
    artist: 'Ikimonogakari',
    album: 'Blue Bird',
    artwork: cover('B', ['#0b2440', '#1f5f8b', '#8fd8ff']),
    matches: [
      {
        videoUrl: 'https://v.animethemes.moe/NarutoShippuuden-OP3.webm',
        themeName: 'Blue Bird',
        themeType: 'OP3',
        anime: 'Naruto: Shippuuden',
        year: 2007,
        artist: 'Ikimonogakari',
        source: 'themes.moe',
      },
    ],
  },
  {
    title: 'KICK BACK',
    artist: 'Kenshi Yonezu',
    album: 'KICK BACK',
    artwork: cover('K', ['#2b0f0f', '#7a1e2a', '#ff8a6b']),
    matches: [
      {
        videoUrl: 'https://v.animethemes.moe/ChainsawMan-OP1-NCBD1080.webm',
        themeName: 'KICK BACK',
        themeType: 'OP1',
        anime: 'Chainsaw Man',
        year: 2022,
        artist: 'Kenshi Yonezu',
        source: 'themes.moe',
      },
    ],
  },
];

function readPins() {
  try {
    return JSON.parse(localStorage.getItem(PINS_KEY) || '{}');
  } catch {
    return {};
  }
}

function writePins(pins) {
  localStorage.setItem(PINS_KEY, JSON.stringify(pins));
}

function groupFixtures() {
  const groups = new Map();
  for (const fixture of FIXTURES) {
    for (const match of fixture.matches) {
      const key = `${match.anime}|${match.year}`;
      if (!groups.has(key)) {
        groups.set(key, { kind: 'anime', anime: match.anime, year: match.year, themes: [] });
      }
      groups.get(key).themes.push(match);
    }
  }
  return [...groups.values()];
}

export function createPreviewApi() {
  const params = new URLSearchParams(location.search);
  const startIndex = Math.max(0, Math.min(FIXTURES.length - 1, Number(params.get('track') || 0)));
  let index = startIndex;
  let startedAt = Date.now();
  let listeners = [];
  let current = params.has('idle') ? null : FIXTURES[index];
  const pins = readPins();

  const cycle = !params.has('still') && !params.has('idle');

  function makeState() {
    return {
      title: current.title,
      artist: current.artist,
      album: current.album,
      artwork: current.artwork,
      playing: true,
      position: ((Date.now() - startedAt) / 1000) % 240,
      duration: 240,
      receivedAt: Date.now(),
    };
  }

  const seconds = setInterval(() => {
    if (!cycle) return;
    index = (index + 1) % FIXTURES.length;
    current = FIXTURES[index];
    startedAt = Date.now();
    listeners.forEach((callback) => callback(makeState()));
  }, 24000);

  const settings = {
    get() {
      try {
        return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') };
      } catch {
        return { ...DEFAULT_SETTINGS };
      }
    },
    save(next) {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
    },
  };

  return {
    async getState() {
      return { track: current ? makeState() : null, hasTab: true };
    },
    async resolve(track) {
      await new Promise((resolve) => setTimeout(resolve, 650));
      const key = trackKey(track);
      if (pins[key]) return { matches: [pins[key]], pinned: true };
      const fixture = FIXTURES.find(
        (item) => normalizeText(item.title) === normalizeText(track.title) &&
          normalizeText(item.artist) === normalizeText(track.artist),
      );
      if (fixture) return { matches: fixture.matches, pinned: false };
      // Fallback: cocokkan judul saja
      const byTitle = FIXTURES.find((item) => normalizeText(item.title) === normalizeText(track.title));
      return { matches: byTitle ? byTitle.matches : [], pinned: false };
    },
    async search(query) {
      const q = normalizeText(query);
      if (q.length < 2) return { anime: [], artists: [] };
      const groups = groupFixtures().filter((group) => {
        if (normalizeText(group.anime).includes(q)) return true;
        return group.themes.some(
          (theme) =>
            normalizeText(theme.themeName).includes(q) ||
            normalizeText(theme.artist).includes(q),
        );
      });
      return { anime: groups, artists: [] };
    },
    async pin(track, match) {
      pins[trackKey(track)] = match;
      writePins(pins);
    },
    async unpin(track) {
      delete pins[trackKey(track)];
      writePins(pins);
    },
    async clearCache() {},
    async getSettings() {
      return settings.get();
    },
    async saveSettings(next) {
      settings.save(next);
    },
    onTrack(callback) {
      listeners.push(callback);
    },
    openMusic() {
      window.open('https://music.youtube.com/', '_blank', 'noopener');
    },
    openExternal(url) {
      window.open(url, '_blank', 'noopener');
    },
    stop() {
      clearInterval(seconds);
      listeners = [];
    },
  };
}
