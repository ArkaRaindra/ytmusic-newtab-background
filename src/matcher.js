/**
 * Pencocokan lagu -> tema anime.
 *
 * Sumber data: themes.moe, yang mem-mirror video opening/ending dari
 * AnimeThemes.moe. API-nya tidak menyediakan pencarian berdasarkan judul lagu,
 * jadi strateginya:
 *   1. cocokkan nama artis dengan indeks artis (fuzzy, termasuk nama ganda),
 *   2. ambil daftar tema milik beberapa kandidat artis terdekat,
 *   3. cocokkan judul lagu dengan judul tema (fuzzy),
 *   4. gabungkan skor artis + judul dan prioritaskan artis yang paling mirip.
 */

export const API_BASE = 'https://themes.moe';

const NOISE_WORDS =
  /\b(feat|ft|featuring|remaster|remastered|tv[\s.-]?size|tv[\s.-]?ver(?:sion)?|full[\s.-]?size|short[\s.-]?ver(?:sion)?|official|music[\s.-]?video|lyric[\s.-]?video|lyrics?|audio|mv)\b\.?/g;

/** Normalisasi teks untuk perbandingan. */
export function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .replace(/[（(][^)）]*[)）]|\[[^\]]*\]/g, ' ')
    .replace(/\s*[-–—]\s*(?:single|ep|album)\s*$/i, ' ')
    .replace(/\s*[-–—]\s*from\b.*$/i, ' ')
    .replace(/&/g, ' and ')
    .replace(/[’'`]/g, '')
    .replace(NOISE_WORDS, ' ')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function compact(value) {
  return normalizeText(value).replace(/\s+/g, '');
}

const bigramCache = new Map();

function bigrams(value) {
  const text = compact(value);
  const cached = bigramCache.get(text);
  if (cached) return cached;
  const map = new Map();
  for (let i = 0; i < text.length - 1; i += 1) {
    const gram = text.slice(i, i + 2);
    map.set(gram, (map.get(gram) || 0) + 1);
  }
  if (bigramCache.size > 4000) bigramCache.clear();
  bigramCache.set(text, map);
  return map;
}

function diceCoefficient(a, b) {
  const left = bigrams(a);
  const right = bigrams(b);
  if (!left.size || !right.size) return 0;
  let overlap = 0;
  let total = 0;
  for (const [gram, count] of left) {
    total += count;
    const other = right.get(gram);
    if (other) overlap += Math.min(count, other);
  }
  for (const count of right.values()) total += count;
  return (2 * overlap) / total;
}

function tokenOverlap(a, b) {
  const left = normalizeText(a).split(' ').filter(Boolean);
  const right = normalizeText(b).split(' ').filter(Boolean);
  if (!left.length || !right.length) return 0;
  const rightSet = new Set(right);
  let hits = 0;
  for (const token of left) if (rightSet.has(token)) hits += 1;
  return hits / Math.max(left.length, right.length);
}

/** Skor kemiripan 0..1 (tahan typo, urutan kata, dan spasi). */
export function textSimilarity(a, b) {
  const left = normalizeText(a);
  const right = normalizeText(b);
  if (!left || !right) return 0;
  if (left === right) return 1;
  if (compact(left) === compact(right)) return 1;
  return Math.max(diceCoefficient(left, right), tokenOverlap(left, right));
}

function titleThreshold(title) {
  const length = compact(title).length;
  if (length <= 3) return 1;
  if (length <= 7) return 0.86;
  return 0.72;
}

/** Buang awalan/akhiran tanda kurung siku dari judul anime (mis. "[Oshi no Ko]"). */
export function prettyAnime(name) {
  return String(name ?? '')
    .replace(/^\s*[[(]\s*/, '')
    .replace(/\s*[\])]\s*$/, '')
    .trim();
}

/** Kunci cache stabil untuk sebuah track. */
export function trackKey(track) {
  return `${normalizeText(track?.title)}|${normalizeText(track?.artist)}`;
}

const ARTIST_SEPARATOR =
  /\s*(?:,|&|;|\/|\||、|／|×|\bx\b|\bvs\.?\b|\bfeat\.?\b|\bft\.?\b|\bwith\b|\band\b)\s*/i;
const ARTIST_CONNECTORS = new Set(['from', 'feat', 'ft', 'with', 'and', 'vs', 'x']);

function artistNameVariants(artist) {
  const raw = String(artist ?? '').trim();
  if (!raw) return [];
  const variants = new Set([raw]);

  // "LiSA & YOASOBI", "YOSHIKI feat. HYDE", "A × B" -> coba setiap nama.
  for (const part of raw.split(ARTIST_SEPARATOR)) {
    const value = part.trim();
    if (value.length >= 2 && value !== raw) variants.add(value);
  }

  // Nama campuran Latin/Jepang: "TK from 凛として時雨" -> "TK",
  // "Official髭男dism" -> "Official".
  const latinTokens = raw
    .split(/\s+/)
    .map((token) => token.match(/[\p{Script=Latin}\p{N}][\p{Script=Latin}\p{N}'’.-]*/u)?.[0])
    .filter(Boolean);
  while (
    latinTokens.length &&
    ARTIST_CONNECTORS.has(latinTokens[latinTokens.length - 1].toLowerCase().replace(/\.$/, ''))
  ) {
    latinTokens.pop();
  }
  if (latinTokens.length) {
    const latin = latinTokens.join(' ').trim();
    if (latin.length >= 2 && latin !== raw) variants.add(latin);
  }

  return [...variants];
}

/** Skor artis dengan bonus bila salah satu nama adalah awalan/bagian nama lainnya. */
function artistSimilarity(variant, indexName) {
  let score = textSimilarity(variant, indexName);
  const left = compact(variant);
  const right = compact(indexName);
  if (!left || !right || left.length < 2) return score;

  const leftTokens = normalizeText(variant).split(' ').filter(Boolean);
  const rightTokens = new Set(normalizeText(indexName).split(' ').filter(Boolean));
  const tokensMatch = leftTokens.length > 0 && leftTokens.every((token) => rightTokens.has(token));
  const prefixMatch =
    (left.length >= 4 && right.startsWith(left)) ||
    (right.length >= 4 && left.startsWith(right));
  if (tokensMatch || prefixMatch) score = Math.max(score, 0.78);
  return score;
}

export function findArtistCandidates(artists, artistName, limit = 3) {
  if (!Array.isArray(artists) || !artists.length) return [];
  const variants = artistNameVariants(artistName);
  if (!variants.length) return [];
  const found = new Map();
  for (const entry of artists) {
    let score = 0;
    for (const variant of variants) {
      score = Math.max(score, artistSimilarity(variant, entry.artistName));
    }
    if (score < 0.6) continue;
    found.set(entry.artistID, { ...entry, score });
  }
  return [...found.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}

async function getJSON(path) {
  const response = await fetch(API_BASE + path, {
    headers: { Accept: 'application/json' },
    credentials: 'omit',
  });
  if (!response.ok) throw new Error(`themes.moe HTTP ${response.status}`);
  return response.json();
}

export function fetchArtistIndex() {
  return getJSON('/api/artists');
}

export function fetchArtistThemes(artistId) {
  return getJSON('/api/artists/' + encodeURIComponent(artistId));
}

export function fetchAnimeThemes(ids) {
  if (!ids?.length) return Promise.resolve([]);
  return fetch(API_BASE + '/api/themes/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    credentials: 'omit',
    body: JSON.stringify(ids),
  }).then((response) => {
    if (!response.ok) throw new Error(`themes.moe HTTP ${response.status}`);
    return response.json();
  });
}

export async function searchAnime(query) {
  const ids = await getJSON('/api/anime/search/' + encodeURIComponent(query));
  if (!Array.isArray(ids) || !ids.length) return [];
  return (await fetchAnimeThemes(ids)) || [];
}

function mapThemes(animeList) {
  const groups = new Map();
  for (const anime of animeList) {
    const themes = (anime.themes || [])
      .filter((theme) => theme?.mirror?.mirrorURL)
      .map((theme) => ({
        videoUrl: theme.mirror.mirrorURL,
        themeName: theme.themeName,
        themeType: theme.themeType,
        anime: anime.name,
        year: anime.year,
        priority: theme.mirror.priority || 0,
      }));
    if (!themes.length) continue;
    const key = `${anime.name}|${anime.year}`;
    if (!groups.has(key)) {
      groups.set(key, {
        kind: 'anime',
        anime: prettyAnime(anime.name),
        year: anime.year,
        themes,
      });
    }
  }
  return [...groups.values()];
}

/**
 * Cari maksimal `limit` kemungkinan video untuk sebuah track.
 * Semua kandidat sudah melewati ambang kemiripan judul.
 */
export async function resolveMatches(track, artistIndex, { limit = 3 } = {}) {
  const title = String(track?.title ?? '');
  if (!normalizeText(title)) return [];

  const candidates = findArtistCandidates(artistIndex, track?.artist, 3);
  if (!candidates.length) return [];

  const settled = await Promise.allSettled(candidates.map((candidate) => fetchArtistThemes(candidate.artistID)));
  const threshold = titleThreshold(title);
  const hits = [];

  for (let index = 0; index < settled.length; index += 1) {
    const result = settled[index];
    if (result.status !== 'fulfilled' || !result.value) continue;
    const artistName = result.value.artistName || candidates[index].artistName || '';
    const artistScore = candidates[index].score || 0;
    for (const anime of result.value.themes || []) {
      for (const theme of anime.themes || []) {
        const videoUrl = theme?.mirror?.mirrorURL;
        if (!videoUrl) continue;
        const score = textSimilarity(title, theme.themeName);
        if (score < threshold) continue;
        hits.push({
          score,
          priority: theme.mirror.priority || 0,
          artistName,
          artistScore,
          anime: anime.name,
          year: anime.year,
          themeName: theme.themeName,
          themeType: theme.themeType,
          videoUrl,
        });
      }
    }
  }

  // Prioritaskan artis yang benar-benar mirip. Kandidat "lemah" (mis. nama
  // Jepang yang hanya cocok lewat awalan Latin) tetap dipakai, tetapi tidak
  // boleh mengalahkan artis yang jelas cocok hanya karena judulnya persis sama.
  const STRONG_ARTIST = 0.9;
  hits.sort((a, b) => {
    const strongA = a.artistScore >= STRONG_ARTIST;
    const strongB = b.artistScore >= STRONG_ARTIST;
    if (strongA !== strongB) return strongA ? -1 : 1;
    return (
      b.score * 0.65 + b.artistScore * 0.35 -
        (a.score * 0.65 + a.artistScore * 0.35) ||
      b.priority - a.priority
    );
  });
  const seen = new Set();
  const matches = [];
  for (const hit of hits) {
    if (seen.has(hit.videoUrl)) continue;
    seen.add(hit.videoUrl);
    matches.push({
      videoUrl: hit.videoUrl,
      themeName: hit.themeName,
      themeType: hit.themeType,
      anime: prettyAnime(hit.anime),
      year: hit.year,
      artist: hit.artistName,
      source: 'themes.moe',
    });
    if (matches.length >= limit) break;
  }
  return matches;
}

/** Pencarian manual: judul anime, atau nama artis (lalu daftar temanya). */
export async function searchLibrary(query, artistIndex) {
  const q = String(query ?? '').trim();
  if (q.length < 2) return { anime: [], artists: [] };

  const [animeResult, artistResult] = await Promise.allSettled([
    searchAnime(q),
    (async () => {
      const candidates = findArtistCandidates(artistIndex, q, 3);
      const settled = await Promise.allSettled(candidates.map((candidate) => fetchArtistThemes(candidate.artistID)));
      const groups = [];
      for (const result of settled) {
        if (result.status !== 'fulfilled' || !result.value?.themes) continue;
        groups.push(...mapThemes(result.value.themes));
      }
      return groups;
    })(),
  ]);

  const animeGroups = animeResult.status === 'fulfilled' ? mapThemes(animeResult.value) : [];
  const artistGroups = artistResult.status === 'fulfilled' ? artistResult.value : [];

  const merged = new Map();
  for (const group of [...animeGroups, ...artistGroups]) {
    const key = group.anime + '|' + group.year;
    if (!merged.has(key)) merged.set(key, group);
  }
  return { anime: animeGroups, artists: [...merged.values()].filter((group) => !animeGroups.some((a) => a.anime === group.anime && a.year === group.year)) };
}

