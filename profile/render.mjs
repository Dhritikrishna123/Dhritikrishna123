import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import * as simpleIcons from "simple-icons";
import subsetFont from "subset-font";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CONFIG_PATH = path.join(ROOT, "profile", "config.json");
const DATA_PATH = path.join(ROOT, "profile", "data", "github.json");
const CARDS_DIR = path.join(ROOT, "profile", "cards");
const README_PATH = path.join(ROOT, "README.md");
const PREVIEW_PATH = path.join(ROOT, "profile", "preview.html");

const FONT_DIR = path.join(ROOT, "node_modules", "@fontsource", "jetbrains-mono", "files");
const FONT_400_PATH = path.join(FONT_DIR, "jetbrains-mono-latin-400-normal.woff2");
const FONT_700_PATH = path.join(FONT_DIR, "jetbrains-mono-latin-700-normal.woff2");

// ── Utilities ────────────────────────────────────────────────────────────────

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function shortHash(text) {
  return crypto.createHash("sha1").update(String(text)).digest("hex").slice(0, 7);
}

function seededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function formatNumber(n) {
  return Number(n || 0).toLocaleString("en-US");
}

function formatShortDate(iso) {
  if (!iso) return "—";
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

function wrapText(text, maxChars, maxLines = 2) {
  const words = String(text ?? "").trim().split(/\s+/);
  const lines = [];
  let line = "";
  for (const w of words) {
    const candidate = line ? `${line} ${w}` : w;
    if (candidate.length <= maxChars) {
      line = candidate;
    } else {
      if (line) lines.push(line);
      line = w;
      if (lines.length === maxLines - 1) break;
    }
  }
  const usedWords = lines.join(" ").split(/\s+/).filter(Boolean).length;
  const remaining = words.slice(usedWords).join(" ");
  if (remaining) {
    let last = remaining;
    if (last.length > maxChars) last = `${last.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
    lines.push(last);
  } else if (line && lines.length < maxLines) {
    lines.push(line);
  }
  return lines.slice(0, maxLines);
}

function normalizeChars(text) {
  const set = new Set(" .,:-_/()[]<>|+*@•✓$#&%!=0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz".split(""));
  for (const ch of String(text ?? "")) set.add(ch);
  return [...set].join("");
}

// ── Font subsetting ──────────────────────────────────────────────────────────

let font400Buf = null;
let font700Buf = null;

async function loadFonts() {
  font400Buf = await fs.readFile(FONT_400_PATH);
  font700Buf = await fs.readFile(FONT_700_PATH);
}

async function fontFaceCss(textUsed, weights = [400, 700]) {
  const chars = [...new Set(String(textUsed ?? "") + " ")].join("");
  const rules = [];
  for (const w of weights) {
    const src = w === 700 ? font700Buf : font400Buf;
    const subset = await subsetFont(src, chars, { targetFormat: "woff2" });
    const b64 = Buffer.from(subset).toString("base64");
    rules.push(
      `@font-face{font-family:'JBMono';font-style:normal;font-weight:${w};font-display:block;src:url('data:font/woff2;base64,${b64}') format('woff2');}`
    );
  }
  return rules.join("\n");
}

// ── Icons ────────────────────────────────────────────────────────────────────

const iconBySlug = new Map();
for (const value of Object.values(simpleIcons)) {
  if (value && typeof value === "object" && value.slug && value.path) {
    iconBySlug.set(value.slug, value);
  }
}

const FALLBACK_ICONS = {
  linkedin:
    '<path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-4 0v7h-4v-7a6 6 0 0 1 6-6z" fill="none" stroke="COLOR" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><rect x="2" y="9" width="4" height="12" fill="none" stroke="COLOR" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="4" cy="4" r="2" fill="COLOR"/>',
  css3:
    '<path d="M4 3h16l-1.6 15.2L12 21l-6.4-2.8L4 3z" fill="none" stroke="COLOR" stroke-width="2" stroke-linejoin="round"/><path d="M8 8h8l-.5 4H9l.4 3 2.6 1 2.6-1 .2-2" fill="none" stroke="COLOR" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  email:
    '<rect x="3" y="5" width="18" height="14" rx="2" fill="none" stroke="COLOR" stroke-width="2"/><path d="m3 7 9 6 9-6" fill="none" stroke="COLOR" stroke-width="2" stroke-linejoin="round"/>',
  code:
    '<path d="m8 7-5 5 5 5m8-10 5 5-5 5m-3-12-2 14" fill="none" stroke="COLOR" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
};

function renderIcon(slug, color, size = 24, x = 0, y = 0) {
  const icon = iconBySlug.get(slug) || iconBySlug.get(slug === "css3" ? "css" : slug);
  if (icon) {
    return `<g transform="translate(${x} ${y}) scale(${(size / 24).toFixed(4)})"><path d="${icon.path}" fill="${color}"/></g>`;
  }
  const fallback = FALLBACK_ICONS[slug] || FALLBACK_ICONS.code;
  return `<g transform="translate(${x} ${y}) scale(${(size / 24).toFixed(4)})">${fallback.replaceAll("COLOR", color)}</g>`;
}

// ── 5x7 Pixel Font ───────────────────────────────────────────────────────────

const FONT_5X7 = {
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
  D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  G: ["01110", "10001", "10000", "10111", "10001", "10001", "01110"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
  J: ["00111", "00010", "00010", "00010", "10010", "10010", "01100"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
  "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "10000", "11110", "00001", "00001", "11110"],
  "6": ["01110", "10000", "10000", "11110", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00001", "01110"],
  "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
  ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
  " ": ["000", "000", "000", "000", "000", "000", "000"],
};

function textToPixelMatrix(text) {
  const chars = String(text).toUpperCase().split("");
  const rows = Array.from({ length: 7 }, () => []);
  chars.forEach((ch, idx) => {
    const glyph = FONT_5X7[ch] || FONT_5X7[" "];
    for (let r = 0; r < 7; r++) {
      for (const bit of glyph[r]) rows[r].push(bit === "1");
      if (idx < chars.length - 1) rows[r].push(false);
    }
  });
  return rows;
}

// ── Sample data (clearly marked when no github.json exists) ──────────────────

function makeSampleData() {
  const rand = seededRand(420123);
  const weeks = [];
  const today = new Date("2026-12-21T00:00:00Z");
  const start = new Date(today);
  start.setUTCDate(start.getUTCDate() - 52 * 7 - start.getUTCDay());

  let total = 0;
  let longest = 0;
  let longestStart = null;
  let longestEnd = null;
  let run = 0;
  let runStart = null;
  let current = 0;
  let currentStart = null;
  let currentEnd = null;

  for (let w = 0; w < 53; w++) {
    const days = [];
    for (let d = 0; d < 7; d++) {
      const dt = new Date(start);
      dt.setUTCDate(start.getUTCDate() + w * 7 + d);
      if (dt > today) continue;
      const iso = dt.toISOString().slice(0, 10);
      const isHighlight = w >= 24 && w <= 26;
      const roll = rand();
      let count = 0;
      if (isHighlight || roll > 0.42) {
        count = isHighlight ? Math.floor(3 + rand() * 8) : Math.floor(1 + rand() * 7);
      }
      if (w === 52 && d >= today.getUTCDay() - 4) count = Math.max(count, 2);
      const level = count === 0 ? 0 : count <= 2 ? 1 : count <= 4 ? 2 : count <= 7 ? 3 : 4;
      total += count;
      if (count > 0) {
        if (run === 0) runStart = iso;
        run++;
        if (run > longest) {
          longest = run;
          longestStart = runStart;
          longestEnd = iso;
        }
      } else {
        run = 0;
        runStart = null;
      }
      days.push({ date: iso, count, level });
    }
    if (days.length) weeks.push(days);
  }

  const flat = weeks.flat();
  for (let i = flat.length - 1; i >= 0; i--) {
    if (flat[i].count > 0) {
      if (!currentEnd) currentEnd = flat[i].date;
      currentStart = flat[i].date;
      current++;
    } else break;
  }

  return {
    isSample: true,
    stats: {
      commits: 642,
      prs: 28,
      issues: 19,
      stars: 14,
      repos: 30,
      followers: 12,
    },
    languages: [
      { name: "Python", color: "#3572A5", size: 62000, percent: 62 },
      { name: "TypeScript", color: "#3178C6", size: 14000, percent: 14 },
      { name: "JavaScript", color: "#F1E05A", size: 10000, percent: 10 },
      { name: "C", color: "#555555", size: 8000, percent: 8 },
      { name: "HTML", color: "#E34C26", size: 4000, percent: 4 },
      { name: "CSS", color: "#563D7C", size: 2000, percent: 2 },
    ],
    calendar: {
      totalContributions: total,
      weeks,
      streaks: { current, currentStart, currentEnd, longest, longestStart, longestEnd },
    },
    repoStars: { DexiDoc: 1 },
    recentRepos: [
      { name: "map_lead", language: "Python", pushedAt: "2026-12-08", stars: 0 },
      { name: "neetcode-submissions", language: "Python", pushedAt: "2026-11-30", stars: 0 },
      { name: "GEO-data-pipeline", language: "Python", pushedAt: "2026-11-12", stars: 0 },
      { name: "ULPF", language: "Python", pushedAt: "2026-11-12", stars: 0 },
    ],
  };
}

// ── Avatar quantization (40x40 rounded squares) ──────────────────────────────

async function buildAvatarGrid(avatarConfig) {
  const SIZE = 40;
  const imgPath = path.join(ROOT, avatarConfig.path);
  const meta = await sharp(imgPath).metadata();
  const crop = avatarConfig.crop || { left: 0.2, top: 0.14, width: 0.6, height: 0.6 };

  const extractLeft = Math.max(0, Math.round(meta.width * crop.left));
  const extractTop = Math.max(0, Math.round(meta.height * crop.top));
  const extractWidth = Math.min(meta.width - extractLeft, Math.round(meta.width * crop.width));
  const extractHeight = Math.min(meta.height - extractTop, Math.round(meta.height * crop.height));

  const { data, info } = await sharp(imgPath)
    .extract({ left: extractLeft, top: extractTop, width: extractWidth, height: extractHeight })
    .resize(SIZE, SIZE, { fit: "cover", position: "attention" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const px = (x, y) => {
    const idx = (y * info.width + x) * info.channels;
    return [data[idx], data[idx + 1], data[idx + 2]];
  };

  // Sample corner regions to estimate smooth backdrop gradient
  const avgRegion = (x0, y0, w, h) => {
    let r = 0, g = 0, b = 0, n = 0;
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) {
        const [pr, pg, pb] = px(x, y);
        r += pr; g += pg; b += pb; n++;
      }
    }
    return [r / n, g / n, b / n];
  };

  const cTL = avgRegion(0, 0, 5, 5);
  const cTR = avgRegion(SIZE - 5, 0, 5, 5);
  const cBL = avgRegion(0, SIZE - 12, 3, 5);
  const cBR = avgRegion(SIZE - 3, SIZE - 12, 3, 5);

  const bgDist = (x, y) => {
    const tx = x / (SIZE - 1);
    const ty = y / (SIZE - 1);
    const top = [0, 1, 2].map((i) => cTL[i] * (1 - tx) + cTR[i] * tx);
    const bot = [0, 1, 2].map((i) => cBL[i] * (1 - tx) + cBR[i] * tx);
    const ref = [0, 1, 2].map((i) => top[i] * (1 - ty) + bot[i] * ty);
    const [r, g, b] = px(x, y);
    const dr = r - ref[0], dg = g - ref[1], db = b - ref[2];
    return Math.sqrt(dr * dr + dg * dg + db * db) / 441.67;
  };

  const tolerance = avatarConfig.bgTolerance ?? 0.19;
  const fgLum = [];
  const raw = [];

  for (let y = 0; y < SIZE; y++) {
    const row = [];
    for (let x = 0; x < SIZE; x++) {
      const [r, g, b] = px(x, y);
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const dist = bgDist(x, y);
      // Center oval bias so facial skin never gets mistakenly dropped as background
      const nx = (x - 19.0) / 11.8;
      const ny = (y - 21.5) / 14.5;
      const insideFace = nx * nx + ny * ny < 1.0;
      const isBg = !insideFace && dist < tolerance;
      row.push({ lum, isBg });
      if (!isBg) fgLum.push(lum);
    }
    raw.push(row);
  }

  // Contrast stretch foreground luminances
  fgLum.sort((a, b) => a - b);
  const lo = fgLum[Math.floor(fgLum.length * 0.04)] ?? 0.05;
  const hi = fgLum[Math.floor(fgLum.length * 0.96)] ?? 0.95;
  const span = Math.max(0.18, hi - lo);

  // Returns grid of integers: -1 = empty background, 0..6 = light->dark intensity
  return raw.map((row) =>
    row.map((cell) => {
      if (cell.isBg) return -1;
      const norm = Math.max(0, Math.min(1, (cell.lum - lo) / span));
      // Gamma slightly lifts midtones so facial features read crisply
      const curved = Math.pow(norm, 0.9);
      return Math.min(6, Math.floor(curved * 7));
    })
  );
}

// ── SVG Shell Helper ─────────────────────────────────────────────────────────

async function wrapSvg({ width, height, title, css, body, textForFont, theme, weights = [400, 700] }) {
  const fontCss = await fontFaceCss(textForFont, weights);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}">
  <title>${esc(title)}</title>
  <style>
    ${fontCss}
    svg { font-family: 'JBMono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    text { font-family: 'JBMono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    .mono { font-family: 'JBMono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    ${css}
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        animation: none !important;
        transition: none !important;
        opacity: 1 !important;
        transform: none !important;
        stroke-dashoffset: 0 !important;
      }
      .anim-ghost { opacity: 0 !important; }
    }
  </style>
  <rect x="0.75" y="0.75" width="${width - 1.5}" height="${height - 1.5}" rx="18" fill="${theme.bg}" stroke="${theme.border}" stroke-width="1.5"/>
  ${body}
</svg>
`;
}

function sampleBadge(isSample, x, y, theme) {
  if (!isSample) return "";
  return `
  <g transform="translate(${x} ${y})">
    <rect x="0" y="0" width="92" height="22" rx="6" fill="${theme.surface}" stroke="${theme.border}" stroke-width="1"/>
    <text x="46" y="14.5" text-anchor="middle" font-size="10.5" font-weight="700" fill="${theme.muted}">Sample data</text>
  </g>`;
}

// ── Card 1: Header (1280x420) ────────────────────────────────────────────────

async function renderHeader(config, avatarGrid, theme, mode) {
  const W = 1280, H = 420;
  const isDark = mode === "dark";
  const scale = theme.avatarScale;

  // Left: 40x40 rounded-square avatar portrait
  const cellSize = 8;
  const gap = 1.25;
  const step = cellSize + gap;
  const gridPx = 40 * step - gap; // ~369
  const avX = 38;
  const avY = Math.round((H - gridPx) / 2);

  const avRects = [];
  for (let r = 0; r < 40; r++) {
    for (let c = 0; c < 40; c++) {
      const val = avatarGrid[r][c];
      const x = (avX + c * step).toFixed(1);
      const y = (avY + r * step).toFixed(1);
      if (val === -1) {
        avRects.push(
          `<rect x="${x}" y="${y}" width="${cellSize}" height="${cellSize}" rx="2" fill="${scale[0]}" opacity="0.55"/>`
        );
      } else {
        // Light mode: low luminance (0) -> darkest blue (6)
        // Dark mode: high luminance (6) -> brightest icy blue (6), low luminance -> dark navy (0)
        const shadeIdx = isDark ? val : 6 - val;
        const fill = scale[shadeIdx];
        // Radial ripple delay bucketed into 10 groups for compact CSS
        const dist = Math.hypot(c - 19.5, r - 19.5) / 28;
        const bucket = Math.min(9, Math.floor(dist * 10));
        avRects.push(
          `<rect class="av av-${bucket}" x="${x}" y="${y}" width="${cellSize}" height="${cellSize}" rx="2" fill="${fill}"/>`
        );
      }
    }
  }

  // Right: 5x7 pixel font name on a contribution-style matrix
  const matrix = textToPixelMatrix(config.shortName);
  const nameCols = matrix[0].length;
  const padCols = 2;
  const totalCols = nameCols + padCols * 2;
  const totalRows = 7 + 2; // 1 row padding top & bottom
  const rightAreaX = 448;
  const rightAreaW = W - rightAreaX - 42; // 790
  const mGap = 4;
  const mCell = Math.min(18, Math.floor((rightAreaW - (totalCols - 1) * mGap) / totalCols));
  const mStep = mCell + mGap;
  const mGridW = totalCols * mStep - mGap;
  const mGridH = totalRows * mStep - mGap;
  const mX = rightAreaX + Math.round((rightAreaW - mGridW) / 2);
  const mY = 76;

  const rand = seededRand(777);
  const mRects = [];
  const nameHighlightRects = [];

  for (let r = 0; r < totalRows; r++) {
    for (let c = 0; c < totalCols; c++) {
      const x = mX + c * mStep;
      const y = mY + r * mStep;
      const nr = r - 1;
      const nc = c - padCols;
      const isNamePixel = nr >= 0 && nr < 7 && nc >= 0 && nc < nameCols && matrix[nr][nc];

      // Background random contribution level
      const bgLevel = rand() > 0.45 ? 1 + Math.floor(rand() * 3) : 0;
      const bgColor = theme.scale[bgLevel];
      const bucket = Math.min(11, Math.floor((c / totalCols) * 12));

      if (isNamePixel) {
        const litFill = isDark ? theme.scale[4] : theme.scale[4];
        const dimFill = isDark ? theme.scale[1] : theme.scale[1];
        mRects.push(
          `<rect class="nm nm-${bucket}" x="${x}" y="${y}" width="${mCell}" height="${mCell}" rx="3.5" fill="${litFill}" style="--bg:${bgColor}"/>`
        );
        nameHighlightRects.push(
          `<rect class="sh sh-${bucket}" x="${x}" y="${y}" width="${mCell}" height="${mCell}" rx="3.5" fill="${isDark ? "#EAF4FF" : "#60A5FA"}" opacity="0"/>`
        );
      } else {
        mRects.push(
          `<rect class="bgc" x="${x}" y="${y}" width="${mCell}" height="${mCell}" rx="3.5" fill="${bgColor}" opacity="${isDark ? 0.55 : 0.7}"/>`
        );
      }
    }
  }

  // Subtle decorative horizontal divider made of small squares
  const lineY = mY + mGridH + 28;
  const lineSquares = [];
  for (let i = 0; i < 48; i++) {
    const lx = mX + i * 16;
    if (lx + 10 > mX + mGridW) break;
    const lv = i < 12 ? 3 : i < 20 ? 2 : i < 28 ? 1 : 0;
    lineSquares.push(
      `<rect x="${lx}" y="${lineY}" width="10" height="4" rx="1.5" fill="${theme.scale[lv]}" opacity="0.9"/>`
    );
  }

  const labelText = `${config.fullName} · ${config.shortName} · ${config.role} · ${config.location} · "${config.motto}" · @${config.username}`;

  const avAnimRules = Array.from({ length: 10 }, (_, b) => {
    const delay = (b * 0.06).toFixed(2);
    return `.av-${b}{animation:avPop 12s cubic-bezier(.2,.8,.2,1) ${delay}s infinite both;}`;
  }).join("\n");

  const nmAnimRules = Array.from({ length: 12 }, (_, b) => {
    const t0 = 6 + b * 1.1;
    const t1 = t0 + 3.5;
    const s0 = 24 + b * 1.0;
    const s1 = s0 + 5.5;
    const s2 = s1 + 5.5;
    return `
      @keyframes nm_${b}{
        0%,52%{fill:${theme.scale[4]};opacity:1;}
        58%,${(60 + b * 0.9).toFixed(1)}%{fill:${theme.scale[1]};opacity:0.42;}
        ${(64 + b * 0.9).toFixed(1)}%,100%{fill:${theme.scale[4]};opacity:1;}
      }
      .nm-${b}{animation:nm_${b} 12s ease-in-out infinite both;}
      @keyframes sh_${b}{
        0%,${(76 + b * 0.9).toFixed(1)}%{opacity:0;}
        ${(81 + b * 0.9).toFixed(1)}%{opacity:${isDark ? 0.85 : 0.65};}
        ${(86 + b * 0.9).toFixed(1)}%,100%{opacity:0;}
      }
      .sh-${b}{animation:sh_${b} 12s ease-in-out infinite both;}
    `;
  }).join("\n");

  const css = `
    @keyframes avPop {
      0% { opacity: 0; }
      10%, 84% { opacity: 1; }
      92%, 100% { opacity: 0; }
    }
    @keyframes bgFade {
      0%, 8% { opacity: 0.9; }
      20%, 84% { opacity: ${isDark ? 0.34 : 0.48}; }
      92%, 100% { opacity: 0.9; }
    }
    @keyframes fadeText {
      0%, 10% { opacity: 0; }
      20%, 84% { opacity: 1; }
      92%, 100% { opacity: 0; }
    }
    .bgc { animation: bgFade 12s ease-in-out infinite both; }
    .hdr-meta { animation: fadeText 12s ease-out infinite both; }
    ${avAnimRules}
    ${nmAnimRules}
  `;

  const body = `
    <!-- Avatar backdrop frame -->
    <rect x="${avX - 10}" y="${avY - 10}" width="${gridPx + 20}" height="${gridPx + 20}" rx="14" fill="${theme.surface}" stroke="${theme.border}" stroke-width="1"/>
    ${avRects.join("")}

    <!-- Subtle vertical separator -->
    <line x1="428" y1="44" x2="428" y2="${H - 44}" stroke="${theme.border}" stroke-width="1" stroke-dasharray="4 6"/>

    <!-- Top eyebrow tag -->
    <g class="hdr-meta">
      <rect x="${mX}" y="38" width="12" height="12" rx="3" fill="${theme.scale[3]}"/>
      <text x="${mX + 20}" y="48.5" font-size="13" font-weight="700" fill="${theme.muted}" letter-spacing="0.06em">@${esc(config.username)}</text>
      <text x="${mX + mGridW}" y="48.5" text-anchor="end" font-size="12" fill="${theme.muted}">profile / ${esc(config.branch || "main")}</text>
    </g>

    <!-- Pixel name matrix -->
    ${mRects.join("")}
    ${nameHighlightRects.join("")}

    <!-- Accent divider -->
    ${lineSquares.join("")}

    <!-- Identity & role -->
    <g class="hdr-meta">
      <text x="${mX}" y="${lineY + 34}" font-size="23" font-weight="700" fill="${theme.text}">${esc(config.fullName)}</text>
      <text x="${mX}" y="${lineY + 62}" font-size="15.5" font-weight="400" fill="${theme.muted}">${esc(config.role)}  ·  ${esc(config.location)}</text>
      <text x="${mX}" y="${lineY + 94}" font-size="13.5" font-weight="400" fill="${isDark ? theme.scale[4] : theme.scale[3]}">"${esc(config.motto)}"</text>
    </g>
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `${config.fullName} — GitHub Profile Header`,
    css,
    body,
    textForFont: labelText,
    theme,
  });
}

// ── Card 2: About (git log --graph, 1280x286) ────────────────────────────────

async function renderAbout(config, theme, mode) {
  const W = 1280, H = 286;
  const isDark = mode === "dark";
  const entries = config.about || [];
  const startY = 104;
  const rowH = 42;
  const lineX = 56;
  const lineEndY = startY + (entries.length - 1) * rowH;
  const lineLen = Math.max(10, lineEndY - startY);

  const rows = [];
  let textUsed = "git log --graph --oneline --decorate (HEAD -> main) About";

  entries.forEach((item, idx) => {
    const y = startY + idx * rowH;
    const hash = shortHash(item.message + item.date);
    const isHead = idx === 0;
    const msg = item.message;
    const date = item.date || "";
    textUsed += `${hash} ${msg} ${date}`;

    const headBadge = isHead
      ? `<text x="166" y="${y + 4}" font-size="13.5" font-weight="700" fill="${isDark ? theme.scale[4] : theme.scale[3]}">(HEAD -&gt; ${esc(config.branch || "main")})</text>`
      : "";
    const msgX = isHead ? 304 : 166;

    rows.push(`
      <g class="commit c-${idx}">
        <circle cx="${lineX}" cy="${y}" r="${isHead ? 7 : 5.5}" fill="${isHead ? theme.scale[3] : theme.bg}" stroke="${isHead ? (isDark ? theme.scale[4] : theme.scale[4]) : theme.scale[3]}" stroke-width="2.5"/>
        <rect x="82" y="${y - 11}" width="72" height="22" rx="5" fill="${theme.surface}" stroke="${theme.border}" stroke-width="1"/>
        <text x="118" y="${y + 4}" text-anchor="middle" font-size="12.5" font-weight="700" fill="${isDark ? theme.scale[4] : theme.scale[3]}">${hash}</text>
        ${headBadge}
        <text x="${msgX}" y="${y + 4}" font-size="14.5" font-weight="${isHead ? 700 : 400}" fill="${theme.text}">${esc(msg)}</text>
        <text x="${W - 42}" y="${y + 4}" text-anchor="end" font-size="12.5" fill="${theme.muted}">${esc(date)}</text>
      </g>
    `);
  });

  const commitRules = entries
    .map((_, i) => {
      const start = 8 + i * 7;
      const end = start + 8;
      return `
        @keyframes c_${i} {
          0%, ${start}% { opacity: 0; }
          ${end}%, 84% { opacity: 1; }
          92%, 100% { opacity: 0; }
        }
        .c-${i} { animation: c_${i} 11s ease-out infinite both; }
      `;
    })
    .join("\n");

  const css = `
    @keyframes drawLine {
      0%, 6% { stroke-dashoffset: ${lineLen}; }
      32%, 84% { stroke-dashoffset: 0; }
      92%, 100% { stroke-dashoffset: ${lineLen}; }
    }
    .branch-line {
      stroke-dasharray: ${lineLen};
      stroke-dashoffset: 0;
      animation: drawLine 11s ease-in-out infinite both;
    }
    ${commitRules}
  `;

  const body = `
    <!-- Terminal header bar -->
    <rect x="1.5" y="1.5" width="${W - 3}" height="46" rx="16.5" fill="${theme.surface}"/>
    <rect x="1.5" y="32" width="${W - 3}" height="15.5" fill="${theme.surface}"/>
    <line x1="1.5" y1="47.5" x2="${W - 1.5}" y2="47.5" stroke="${theme.border}" stroke-width="1"/>
    <rect x="28" y="19" width="10" height="10" rx="2.5" fill="${theme.scale[1]}"/>
    <rect x="44" y="19" width="10" height="10" rx="2.5" fill="${theme.scale[2]}"/>
    <rect x="60" y="19" width="10" height="10" rx="2.5" fill="${theme.scale[3]}"/>
    <text x="90" y="29" font-size="13.5" font-weight="700" fill="${theme.text}">$ git log --graph --oneline --decorate</text>
    <text x="${W - 32}" y="29" text-anchor="end" font-size="12" fill="${theme.muted}">about</text>

    <!-- Branch line -->
    <line class="branch-line" x1="${lineX}" y1="${startY}" x2="${lineX}" y2="${lineEndY}" stroke="${theme.scale[2]}" stroke-width="2.5" stroke-linecap="round"/>

    <!-- Commits -->
    ${rows.join("")}
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `About ${config.fullName} — git log`,
    css,
    body,
    textForFont: textUsed,
    theme,
  });
}

// ── Card 3: Stack (8x2 tiles, 1280x316) ──────────────────────────────────────

async function renderStack(config, theme, mode) {
  const W = 1280, H = 316;
  const isDark = mode === "dark";
  const items = (config.stack || []).slice(0, 16);
  const cols = 8;
  const padX = 36;
  const gap = 14;
  const tileW = Math.floor((W - padX * 2 - gap * (cols - 1)) / cols);
  const tileH = 104;
  const startY = 74;

  const tiles = [];
  let textUsed = "TECH STACK TOOLS 16";

  items.forEach((item, i) => {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const x = padX + c * (tileW + gap);
    const y = startY + r * (tileH + gap);
    const cx = x + tileW / 2;
    textUsed += ` ${item.name}`;

    const accentBg = isDark ? theme.surface : theme.surface;
    const iconColor = isDark ? theme.scale[4] : theme.scale[3];

    tiles.push(`
      <g class="tile t-${i}" transform="translate(${x} ${y})">
        <g class="tile-inner ti-${i}">
          <rect x="0" y="0" width="${tileW}" height="${tileH}" rx="12" fill="${accentBg}" stroke="${theme.border}" stroke-width="1.2"/>
          <rect x="10" y="10" width="8" height="8" rx="2" fill="${theme.scale[(i % 3) + 1]}"/>
          ${renderIcon(item.slug, iconColor, 34, Math.round(tileW / 2 - 17), 24)}
          <text x="${tileW / 2}" y="82" text-anchor="middle" font-size="12.5" font-weight="700" fill="${theme.text}">${esc(item.name)}</text>
        </g>
      </g>
    `);
  });

  const tileRules = items
    .map((_, i) => {
      const s = 3 + i * 2.1;
      const e = s + 6.5;
      return `
        @keyframes tf_${i} {
          0%, ${s.toFixed(1)}% { opacity: 0; transform: scaleX(0.15); }
          ${e.toFixed(1)}%, 84% { opacity: 1; transform: scaleX(1); }
          92%, 100% { opacity: 0; transform: scaleX(0.15); }
        }
        .ti-${i} {
          transform-box: fill-box;
          transform-origin: center;
          animation: tf_${i} 11.5s cubic-bezier(.22,.8,.22,1) infinite both;
        }
      `;
    })
    .join("\n");

  const body = `
    <rect x="36" y="30" width="12" height="12" rx="3" fill="${theme.scale[3]}"/>
    <text x="58" y="40.5" font-size="14" font-weight="700" fill="${theme.text}" letter-spacing="0.06em">TECH STACK</text>
    <text x="${W - 36}" y="40.5" text-anchor="end" font-size="12" fill="${theme.muted}">${items.length} tools</text>
    ${tiles.join("")}
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `${config.fullName} — Tech Stack`,
    css: tileRules,
    body,
    textForFont: textUsed,
    theme,
  });
}

// ── Card 4: Stats (half width, 630x360) ──────────────────────────────────────

async function renderStats(config, data, theme, mode) {
  const W = 630, H = 360;
  const isDark = mode === "dark";
  const s = data.stats;
  const metrics = [
    { label: "Commits", value: s.commits },
    { label: "PRs", value: s.prs },
    { label: "Issues", value: s.issues },
    { label: "Stars", value: s.stars },
    { label: "Repos", value: s.repos },
  ];

  const maxLog = Math.max(1, ...metrics.map((m) => Math.log10(m.value + 1)));
  const maxBlocks = 11;
  const baseLineY = 294;
  const blockW = 58;
  const blockH = 14;
  const blockGap = 4;
  const colSpan = (W - 72) / metrics.length;

  let textUsed = "STATS Commits PRs Issues Stars Repos Sample data 0123456789, log scale";
  const cols = [];
  const rules = [];

  metrics.forEach((m, mi) => {
    const cx = 36 + colSpan * mi + colSpan / 2;
    const x = Math.round(cx - blockW / 2);
    const ratio = m.value > 0 ? Math.log10(m.value + 1) / maxLog : 0;
    const count = m.value > 0 ? Math.max(1, Math.round(ratio * maxBlocks)) : 0;
    const valStr = formatNumber(m.value);
    textUsed += ` ${m.label} ${valStr}`;

    const blocks = [];
    for (let bi = 0; bi < count; bi++) {
      const y = baseLineY - (bi + 1) * (blockH + blockGap);
      const shadeIdx = Math.min(4, Math.max(1, Math.ceil(((bi + 1) / maxBlocks) * 4)));
      const cls = `sb-${mi}-${bi}`;
      blocks.push(
        `<rect class="${cls}" x="${x}" y="${y}" width="${blockW}" height="${blockH}" rx="3.5" fill="${theme.scale[shadeIdx]}"/>`
      );
      const start = 5 + mi * 4.5 + bi * 1.4;
      const end = start + 5.5;
      rules.push(`
        @keyframes ${cls} {
          0%, ${start.toFixed(1)}% { opacity: 0; transform: translateY(-18px); }
          ${end.toFixed(1)}%, 84% { opacity: 1; transform: translateY(0); }
          92%, 100% { opacity: 0; transform: translateY(-12px); }
        }
        .${cls} { animation: ${cls} 11s cubic-bezier(.2,.85,.25,1) infinite both; }
      `);
    }

    const numY = baseLineY - count * (blockH + blockGap) - 10;
    const nCls = `sn-${mi}`;
    const nStart = 12 + mi * 5;
    rules.push(`
      @keyframes ${nCls} {
        0%, ${nStart}% { opacity: 0; }
        ${nStart + 8}%, 84% { opacity: 1; }
        92%, 100% { opacity: 0; }
      }
      .${nCls} { animation: ${nCls} 11s ease-out infinite both; }
    `);

    cols.push(`
      <g>
        <text class="${nCls}" x="${cx}" y="${numY}" text-anchor="middle" font-size="16" font-weight="700" fill="${theme.text}">${valStr}</text>
        ${blocks.join("")}
        <rect x="${x}" y="${baseLineY + 2}" width="${blockW}" height="3" rx="1.5" fill="${theme.border}"/>
        <text x="${cx}" y="${baseLineY + 28}" text-anchor="middle" font-size="12.5" font-weight="700" fill="${theme.muted}">${m.label}</text>
      </g>
    `);
  });

  const body = `
    <rect x="30" y="28" width="12" height="12" rx="3" fill="${theme.scale[3]}"/>
    <text x="50" y="38.5" font-size="14" font-weight="700" fill="${theme.text}" letter-spacing="0.06em">STATS</text>
    ${sampleBadge(data.isSample, W - 122, 22, theme)}
    ${!data.isSample ? `<text x="${W - 30}" y="38.5" text-anchor="end" font-size="11.5" fill="${theme.muted}">log scale</text>` : ""}
    ${cols.join("")}
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `${config.fullName} — GitHub Stats`,
    css: rules.join("\n"),
    body,
    textForFont: textUsed,
    theme,
  });
}

// ── Card 5: Languages (10x10 grid, half width, 630x360) ──────────────────────

async function renderLanguages(config, data, theme, mode) {
  const W = 630, H = 360;
  const isDark = mode === "dark";
  const rawLangs = (data.languages || []).slice(0, 6);

  // Harmonious distinct blue/cyan/indigo/slate palette for clear separation
  const palette = isDark
    ? ["#3B82F6", "#7CC0FF", "#6366F1", "#22D3EE", "#93A8C8", "#475569"]
    : ["#2563EB", "#0EA5E9", "#4F46E5", "#1E40AF", "#64748B", "#94A3B8"];

  // Allocate exactly 100 squares proportionally (largest remainder method)
  const totalPct = rawLangs.reduce((s, l) => s + l.percent, 0) || 1;
  const scaled = rawLangs.map((l, i) => {
    const exact = (l.percent / totalPct) * 100;
    return { ...l, color: palette[i % palette.length], base: Math.floor(exact), rem: exact - Math.floor(exact), squares: 0 };
  });
  let used = scaled.reduce((s, l) => s + l.base, 0);
  scaled.forEach((l) => (l.squares = l.base));
  const sortedByRem = [...scaled].sort((a, b) => b.rem - a.rem);
  let rIdx = 0;
  while (used < 100 && sortedByRem.length > 0) {
    sortedByRem[rIdx % sortedByRem.length].squares += 1;
    used++;
    rIdx++;
  }

  const cells = [];
  for (const lang of scaled) {
    for (let i = 0; i < lang.squares; i++) {
      cells.push(lang.color);
    }
  }
  while (cells.length < 100) cells.push(theme.scale[0]);

  const gSize = 21;
  const gGap = 4;
  const gStep = gSize + gGap;
  const gX = 32;
  const gY = 76;

  const rects = [];
  for (let i = 0; i < 100; i++) {
    const r = Math.floor(i / 10);
    const c = i % 10;
    const x = gX + c * gStep;
    const y = gY + r * gStep;
    const bucket = Math.min(19, Math.floor(i / 5));
    rects.push(
      `<rect class="lg lg-${bucket}" x="${x}" y="${y}" width="${gSize}" height="${gSize}" rx="4" fill="${cells[i]}"/>`
    );
  }

  const legendX = 312;
  let legendY = 92;
  let textUsed = "LANGUAGES 1 square = 1% Sample data 0123456789.";
  const legend = [];

  for (const lang of scaled) {
    if (lang.squares === 0 && lang.percent < 0.5) continue;
    const pctStr = `${Math.round(lang.squares)}%`;
    textUsed += ` ${lang.name} ${pctStr}`;
    legend.push(`
      <g>
        <rect x="${legendX}" y="${legendY - 11}" width="14" height="14" rx="3.5" fill="${lang.color}"/>
        <text x="${legendX + 24}" y="${legendY}" font-size="14" font-weight="700" fill="${theme.text}">${esc(lang.name)}</text>
        <text x="${W - 32}" y="${legendY}" text-anchor="end" font-size="13.5" font-weight="700" fill="${theme.muted}">${pctStr}</text>
      </g>
    `);
    legendY += 38;
  }

  const rules = Array.from({ length: 20 }, (_, b) => {
    const s = 4 + b * 1.6;
    const e = s + 4.5;
    return `
      @keyframes lg_${b} {
        0%, ${s.toFixed(1)}% { opacity: 0.14; }
        ${e.toFixed(1)}%, 84% { opacity: 1; }
        92%, 100% { opacity: 0.14; }
      }
      .lg-${b} { animation: lg_${b} 11.5s ease-out infinite both; }
    `;
  }).join("\n");

  const body = `
    <rect x="30" y="28" width="12" height="12" rx="3" fill="${theme.scale[3]}"/>
    <text x="50" y="38.5" font-size="14" font-weight="700" fill="${theme.text}" letter-spacing="0.06em">LANGUAGES</text>
    ${sampleBadge(data.isSample, W - 122, 22, theme)}
    ${!data.isSample ? `<text x="${W - 30}" y="38.5" text-anchor="end" font-size="11.5" fill="${theme.muted}">1 square = 1%</text>` : ""}
    ${rects.join("")}
    ${legend.join("")}
    <text x="${legendX}" y="322" font-size="11.5" fill="${theme.muted}">each square = 1% of public code</text>
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `${config.fullName} — Languages`,
    css: rules,
    body,
    textForFont: textUsed,
    theme,
  });
}

// ── Card 6: Streak (1280x310) ────────────────────────────────────────────────

async function renderStreak(config, data, theme, mode) {
  const W = 1280, H = 310;
  const isDark = mode === "dark";
  const cal = data.calendar;
  const weeks = cal.weeks || [];
  const streaks = cal.streaks || { current: 0, longest: 0 };

  const cell = 13.5;
  const gap = 3;
  const step = cell + gap;
  const startX = 36;
  const startY = 82;

  const monthLabels = [];
  const seenMonths = new Set();
  let lastMonthWi = -10;
  const squares = [];
  const streakOverlay = [];

  let longestIdx = 0;
  const longestLen = Math.max(1, streaks.longest || 1);

  weeks.forEach((week, wi) => {
    const first = week[0];
    if (first) {
      const m = new Date(`${first.date}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
      const key = `${first.date.slice(0, 7)}`;
      if (!seenMonths.has(key) && wi < 52 && wi - lastMonthWi >= 3) {
        seenMonths.add(key);
        lastMonthWi = wi;
        monthLabels.push(
          `<text x="${(startX + wi * step).toFixed(1)}" y="${startY - 12}" font-size="11" fill="${theme.muted}">${m}</text>`
        );
      }
    }

    week.forEach((day, di) => {
      const x = (startX + wi * step).toFixed(1);
      const y = (startY + di * step).toFixed(1);
      const fill = theme.scale[day.level] || theme.scale[0];
      const bucket = Math.min(13, Math.floor((wi / Math.max(1, weeks.length)) * 14));
      squares.push(
        `<rect class="wk wk-${bucket}" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="2.8" fill="${fill}"/>`
      );

      const inLongest =
        streaks.longest > 0 &&
        streaks.longestStart &&
        streaks.longestEnd &&
        day.date >= streaks.longestStart &&
        day.date <= streaks.longestEnd;

      if (inLongest) {
        const sBucket = Math.min(19, Math.floor((longestIdx / longestLen) * 20));
        streakOverlay.push(
          `<rect class="st st-${sBucket}" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="2.8" fill="none" stroke="${isDark ? "#FFFFFF" : "#10327A"}" stroke-width="2"/>`
        );
        longestIdx++;
      }
    });
  });

  // Stats panel on the right
  const panelX = 950;
  const totalStr = formatNumber(cal.totalContributions);
  const curStr = `${formatNumber(streaks.current)} days`;
  const longStr = `${formatNumber(streaks.longest)} days`;
  const curDates = streaks.current > 0 ? `${formatShortDate(streaks.currentStart)} – ${formatShortDate(streaks.currentEnd)}` : "No active streak";
  const longDates = streaks.longest > 0 ? `${formatShortDate(streaks.longestStart)} – ${formatShortDate(streaks.longestEnd)}` : "—";

  const textUsed = `STREAK CONTRIBUTION YEAR TOTAL CURRENT LONGEST Sample data Less More ${totalStr} ${curStr} ${longStr} ${curDates} ${longDates} Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec`;

  const wkRules = Array.from({ length: 14 }, (_, b) => {
    const s = 2 + b * 1.4;
    const e = s + 5;
    return `
      @keyframes wk_${b} {
        0%, ${s.toFixed(1)}% { opacity: 0.15; }
        ${e.toFixed(1)}%, 84% { opacity: 1; }
        92%, 100% { opacity: 0.15; }
      }
      .wk-${b} { animation: wk_${b} 13s ease-out infinite both; }
    `;
  }).join("\n");

  const stRules = Array.from({ length: 20 }, (_, b) => {
    const s = 26 + b * 1.1;
    const e = s + 3.5;
    return `
      @keyframes st_${b} {
        0%, ${s.toFixed(1)}% { opacity: 0; }
        ${e.toFixed(1)}%, 84% { opacity: 0.95; }
        92%, 100% { opacity: 0; }
      }
      .st-${b} { animation: st_${b} 13s ease-out infinite both; }
    `;
  }).join("\n");

  // Legend row under heatmap
  const legY = startY + 7 * step + 18;
  const legSquares = theme.scale
    .map((c, i) => `<rect x="${startX + 42 + i * 16}" y="${legY}" width="12" height="12" rx="2.5" fill="${c}"/>`)
    .join("");

  const body = `
    <rect x="36" y="28" width="12" height="12" rx="3" fill="${theme.scale[3]}"/>
    <text x="56" y="38.5" font-size="14" font-weight="700" fill="${theme.text}" letter-spacing="0.06em">CONTRIBUTION STREAK</text>
    ${sampleBadge(data.isSample, panelX - 110, 22, theme)}

    <!-- Heatmap -->
    ${monthLabels.join("")}
    ${squares.join("")}
    ${streakOverlay.join("")}

    <!-- Legend -->
    <text x="${startX}" y="${legY + 10}" font-size="11" fill="${theme.muted}">Less</text>
    ${legSquares}
    <text x="${startX + 128}" y="${legY + 10}" font-size="11" fill="${theme.muted}">More</text>
    <rect x="${startX + 206}" y="${legY + 1}" width="10" height="10" rx="2" fill="none" stroke="${isDark ? "#FFFFFF" : "#10327A"}" stroke-width="1.8"/>
    <text x="${startX + 224}" y="${legY + 10}" font-size="11" fill="${theme.muted}">Longest streak</text>

    <!-- Vertical divider -->
    <line x1="${panelX - 24}" y1="36" x2="${panelX - 24}" y2="${H - 36}" stroke="${theme.border}" stroke-width="1" stroke-dasharray="4 6"/>

    <!-- Stat boxes -->
    <g>
      <text x="${panelX}" y="82" font-size="11.5" font-weight="700" fill="${theme.muted}" letter-spacing="0.06em">TOTAL CONTRIBUTIONS</text>
      <text x="${panelX}" y="114" font-size="28" font-weight="700" fill="${theme.text}">${totalStr}</text>

      <line x1="${panelX}" y1="132" x2="${W - 36}" y2="132" stroke="${theme.border}" stroke-width="1"/>

      <text x="${panelX}" y="158" font-size="11.5" font-weight="700" fill="${theme.muted}" letter-spacing="0.06em">CURRENT STREAK</text>
      <text x="${panelX}" y="186" font-size="22" font-weight="700" fill="${isDark ? theme.scale[4] : theme.scale[3]}">${curStr}</text>
      <text x="${panelX}" y="204" font-size="11" fill="${theme.muted}">${esc(curDates)}</text>

      <line x1="${panelX}" y1="218" x2="${W - 36}" y2="218" stroke="${theme.border}" stroke-width="1"/>

      <text x="${panelX}" y="244" font-size="11.5" font-weight="700" fill="${theme.muted}" letter-spacing="0.06em">LONGEST STREAK</text>
      <text x="${panelX}" y="272" font-size="22" font-weight="700" fill="${theme.text}">${longStr}</text>
      <text x="${panelX}" y="290" font-size="11" fill="${theme.muted}">${esc(longDates)}</text>
    </g>
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `${config.fullName} — Contribution Streak`,
    css: `${wkRules}\n${stRules}`,
    body,
    textForFont: textUsed,
    theme,
  });
}

// ── Card 7: Projects heading + 4 half-width cards ────────────────────────────

async function renderProjectsHeading(config, theme) {
  const W = 1280, H = 76;
  const textUsed = "SELECTED PROJECTS 4 repositories · click any card to open";

  const dots = Array.from({ length: 5 }, (_, i) => {
    return `<rect class="ph-${i}" x="${W - 108 + i * 16}" y="32" width="10" height="10" rx="2.5" fill="${theme.scale[Math.min(4, i)]}"/>`;
  }).join("");

  const css = Array.from({ length: 5 }, (_, i) => `
    @keyframes ph_${i} {
      0%, ${i * 6}% { opacity: 0.25; }
      ${i * 6 + 10}%, 84% { opacity: 1; }
      92%, 100% { opacity: 0.25; }
    }
    .ph-${i} { animation: ph_${i} 10s ease-in-out infinite both; }
  `).join("\n");

  const body = `
    <rect x="34" y="31" width="14" height="14" rx="3.5" fill="${theme.scale[3]}"/>
    <text x="60" y="43" font-size="16" font-weight="700" fill="${theme.text}" letter-spacing="0.06em">SELECTED PROJECTS</text>
    <text x="276" y="43" font-size="12.5" fill="${theme.muted}">click any card to open repository</text>
    ${dots}
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: "Selected Projects",
    css,
    body,
    textForFont: textUsed,
    theme,
  });
}

async function renderProjectCard(project, index, theme, mode, stars = 0) {
  const W = 630, H = 208;
  const isDark = mode === "dark";
  const descLines = wrapText(project.description, 58, 2);
  const langColor = isDark ? theme.scale[4] : theme.scale[3];

  const tags = (project.tags || []).slice(0, 3);
  let tagX = 128;
  const tagSvgs = tags.map((tag) => {
    const w = Math.max(54, tag.length * 8.2 + 22);
    const svg = `
      <rect x="${tagX}" y="156" width="${w.toFixed(0)}" height="24" rx="6" fill="${theme.surface}" stroke="${theme.border}" stroke-width="1"/>
      <text x="${(tagX + w / 2).toFixed(1)}" y="172" text-anchor="middle" font-size="11.5" font-weight="700" fill="${theme.muted}">${esc(tag)}</text>
    `;
    tagX += w + 8;
    return svg;
  });

  // Optional star pill when real data has stars > 0
  const starBadge = stars > 0
    ? `<g transform="translate(${W - 148} 30)">
        <rect x="0" y="0" width="56" height="22" rx="6" fill="${theme.surface}" stroke="${theme.border}" stroke-width="1"/>
        <text x="28" y="15" text-anchor="middle" font-size="11.5" font-weight="700" fill="${isDark ? theme.scale[4] : theme.scale[3]}">★ ${stars}</text>
      </g>`
    : "";

  // Decorative 3x3 square motif in top-right
  const motif = [];
  const pattern = [1, 3, 2, 0, 4, 1, 2, 1, 3];
  for (let i = 0; i < 9; i++) {
    const r = Math.floor(i / 3);
    const c = i % 3;
    motif.push(
      `<rect class="pm pm-${i}" x="${W - 76 + c * 14}" y="${28 + r * 14}" width="10" height="10" rx="2.5" fill="${theme.scale[pattern[i]]}"/>`
    );
  }

  const delay = index * 0.18;
  const css = `
    @keyframes pmPop {
      0%, 8% { opacity: 0.2; }
      20%, 84% { opacity: 1; }
      92%, 100% { opacity: 0.2; }
    }
    .pm { animation: pmPop 12s ease-in-out ${delay}s infinite both; }
  `;

  const textUsed = `${project.name} ${project.description} ${project.language} ${tags.join(" ")} ★ 0123456789`;

  const body = `
    <!-- Motif -->
    ${motif.join("")}
    ${starBadge}

    <!-- Title -->
    <rect x="30" y="34" width="12" height="12" rx="3" fill="${theme.scale[3]}"/>
    <text x="52" y="45" font-size="20" font-weight="700" fill="${theme.text}">${esc(project.name)}</text>

    <!-- Description -->
    ${descLines
      .map((line, li) => `<text x="30" y="${88 + li * 25}" font-size="14" fill="${theme.muted}">${esc(line)}</text>`)
      .join("")}

    <!-- Bottom bar -->
    <line x1="30" y1="140" x2="${W - 30}" y2="140" stroke="${theme.border}" stroke-width="1"/>
    <circle cx="38" cy="168" r="5" fill="${langColor}"/>
    <text x="50" y="172" font-size="12.5" font-weight="700" fill="${theme.text}">${esc(project.language)}</text>
    ${tagSvgs.join("")}
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `${project.name} — ${project.description}`,
    css,
    body,
    textForFont: textUsed,
    theme,
  });
}

// ── Card 8: Link buttons (296x86 each) ───────────────────────────────────────

async function renderLinkCard(link, index, theme, mode) {
  const W = 296, H = 86;
  const isDark = mode === "dark";
  const iconColor = isDark ? theme.scale[4] : theme.scale[3];

  const css = `
    @keyframes lkPulse {
      0%, ${index * 6}% { opacity: 0.45; }
      ${index * 6 + 10}%, 84% { opacity: 1; }
      92%, 100% { opacity: 0.45; }
    }
    .lk-dot { animation: lkPulse 10s ease-in-out infinite both; }
  `;

  const body = `
    <rect x="20" y="21" width="44" height="44" rx="11" fill="${theme.surface}" stroke="${theme.border}" stroke-width="1"/>
    ${renderIcon(link.slug, iconColor, 22, 31, 32)}
    <text x="78" y="39" font-size="16" font-weight="700" fill="${theme.text}">${esc(link.label)}</text>
    <text x="78" y="59" font-size="11.5" fill="${theme.muted}">${esc(link.handle)}</text>
    <rect class="lk-dot" x="${W - 26}" y="38" width="10" height="10" rx="2.5" fill="${theme.scale[3]}"/>
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `${link.label} — ${link.handle}`,
    css,
    body,
    textForFont: `${link.label} ${link.handle}`,
    theme,
  });
}

// ── Fun Divider: Conway's Game of Life Glider Strip (1280x42) ────────────────

async function renderDivider(theme, mode) {
  const W = 1280, H = 42;
  const isDark = mode === "dark";
  const cols = 78;
  const rows = 3;
  const cell = 10;
  const gap = 6;
  const startX = 20;
  const startY = 3;

  const rects = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      rects.push(
        `<rect x="${startX + c * (cell + gap)}" y="${startY + r * (cell + gap)}" width="${cell}" height="${cell}" rx="2.5" fill="${theme.scale[0]}" opacity="${isDark ? 0.5 : 0.7}"/>`
      );
    }
  }

  // Animated glider pattern (5 squares) drifting smoothly across the grid
  const gliderShape = [
    [1, 0],
    [2, 1],
    [0, 2],
    [1, 2],
    [2, 2],
  ];
  const gliderSvg = (cls, tx = 0) =>
    `<g class="${cls}" transform="translate(${tx} ${startY})">${gliderShape
      .map(
        ([dx, dy]) =>
          `<rect x="${dx * (cell + gap)}" y="${dy * (cell + gap)}" width="${cell}" height="${cell}" rx="2.5" fill="${theme.scale[dy === 2 ? 4 : 3]}"/>`
      )
      .join("")}</g>`;

  const css = `
    @keyframes glideA {
      0% { transform: translateX(-80px) translateY(${startY}px); opacity: 0; }
      8%, 90% { opacity: 1; }
      100% { transform: translateX(${W + 20}px) translateY(${startY}px); opacity: 0; }
    }
    @keyframes glideB {
      0% { transform: translateX(${W + 20}px) translateY(${startY}px); opacity: 0; }
      8%, 90% { opacity: 0.9; }
      100% { transform: translateX(-80px) translateY(${startY}px); opacity: 0; }
    }
    .glider-a { animation: glideA 14s linear infinite; }
    .glider-b { animation: glideB 18s linear -6s infinite; }
  `;

  const body = `
    <clipPath id="divClip"><rect x="12" y="1" width="${W - 24}" height="${H - 2}" rx="12"/></clipPath>
    <g clip-path="url(#divClip)">
      ${rects.join("")}
      ${gliderSvg("glider-a", 240)}
      ${gliderSvg("glider-b", 960)}
    </g>
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: "Contribution square glider divider",
    css,
    body,
    textForFont: " ",
    theme,
    weights: [400],
  });
}

// ── Card 7b: Live Latest Activity Radar (half width, 630x228) ──────────────

async function renderActivity(config, data, theme, mode) {
  const W = 630, H = 228;
  const isDark = mode === "dark";
  const repos = (data.recentRepos || []).slice(0, 4);
  let textUsed = "LATEST ACTIVITY Sample data recent pushes 0123456789-";

  const rows = repos.map((r, i) => {
    const y = 84 + i * 34;
    const name = r.name.length > 26 ? `${r.name.slice(0, 25)}…` : r.name;
    const date = r.pushedAt || "—";
    textUsed += ` ${name} ${r.language} ${date}`;
    return `
      <g class="act act-${i}">
        <rect x="30" y="${y - 9}" width="9" height="9" rx="2" fill="${theme.scale[Math.max(1, 4 - i)]}"/>
        <text x="50" y="${y}" font-size="14" font-weight="700" fill="${theme.text}">${esc(name)}</text>
        <text x="415" y="${y}" font-size="12" font-weight="700" fill="${isDark ? theme.scale[4] : theme.scale[3]}">${esc(r.language)}</text>
        <text x="${W - 30}" y="${y}" text-anchor="end" font-size="12" fill="${theme.muted}">${esc(date)}</text>
      </g>
    `;
  });

  const actRules = repos
    .map((_, i) => {
      const s = 6 + i * 6;
      return `
        @keyframes act_${i} {
          0%, ${s}% { opacity: 0.25; }
          ${s + 8}%, 86% { opacity: 1; }
          94%, 100% { opacity: 0.25; }
        }
        .act-${i} { animation: act_${i} 11s ease-out infinite both; }
      `;
    })
    .join("\n");

  const css = `
    @keyframes radar {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.35; transform: scale(1.45); }
    }
    .radar-ring {
      transform-box: fill-box;
      transform-origin: center;
      animation: radar 2.4s ease-in-out infinite;
    }
    ${actRules}
  `;

  const body = `
    <rect class="radar-ring" x="30" y="28" width="12" height="12" rx="3" fill="${theme.scale[3]}" opacity="0.5"/>
    <rect x="32" y="30" width="8" height="8" rx="2" fill="${isDark ? theme.scale[4] : theme.scale[3]}"/>
    <text x="52" y="38.5" font-size="14" font-weight="700" fill="${theme.text}" letter-spacing="0.06em">LATEST ACTIVITY</text>
    ${sampleBadge(data.isSample, W - 122, 22, theme)}
    ${!data.isSample ? `<text x="${W - 30}" y="38.5" text-anchor="end" font-size="11.5" fill="${theme.muted}">recent pushes</text>` : ""}
    <line x1="30" y1="54" x2="${W - 30}" y2="54" stroke="${theme.border}" stroke-width="1"/>
    ${rows.join("")}
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `${config.fullName} — Latest Activity`,
    css,
    body,
    textForFont: textUsed,
    theme,
  });
}

// ── Card 7c: Coding Pulse / Day-of-Week Rhythm (half width, 630x228) ─────────

async function renderRhythm(config, data, theme, mode) {
  const W = 630, H = 228;
  const isDark = mode === "dark";
  const labels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const counts = [0, 0, 0, 0, 0, 0, 0];

  for (const week of data.calendar?.weeks || []) {
    for (const day of week) {
      const dow = new Date(`${day.date}T00:00:00Z`).getUTCDay();
      if (!Number.isNaN(dow)) counts[dow] += day.count || 0;
    }
  }

  const maxVal = Math.max(1, ...counts);
  const peakDow = counts.indexOf(maxVal);
  const maxBlocks = 7;
  const baseLineY = 178;
  const blockW = 48;
  const blockH = 12;
  const blockGap = 4;
  const span = (W - 64) / 7;

  let textUsed = `CODING PULSE peak ${labels[peakDow]} Sample data 0123456789 Sun Mon Tue Wed Thu Fri Sat`;
  const cols = [];
  const rules = [];

  labels.forEach((lbl, i) => {
    const cx = 32 + span * i + span / 2;
    const x = Math.round(cx - blockW / 2);
    const val = counts[i];
    const nBlocks = val > 0 ? Math.max(1, Math.round((val / maxVal) * maxBlocks)) : 0;
    const isPeak = i === peakDow && val > 0;
    textUsed += ` ${val}`;

    const blocks = [];
    for (let bi = 0; bi < nBlocks; bi++) {
      const y = baseLineY - (bi + 1) * (blockH + blockGap);
      const fill = isPeak ? (isDark ? theme.scale[4] : theme.scale[4]) : theme.scale[Math.min(3, Math.max(1, Math.ceil(((bi + 1) / maxBlocks) * 3)))];
      const cls = `rh-${i}-${bi}`;
      blocks.push(
        `<rect class="${cls}" x="${x}" y="${y}" width="${blockW}" height="${blockH}" rx="3" fill="${fill}"/>`
      );
      const s = 4 + i * 3 + bi * 1.3;
      rules.push(`
        @keyframes ${cls} {
          0%, ${s.toFixed(1)}% { opacity: 0.12; }
          ${(s + 5).toFixed(1)}%, 84% { opacity: 1; }
          92%, 100% { opacity: 0.12; }
        }
        .${cls} { animation: ${cls} 11.5s ease-out infinite both; }
      `);
    }

    const numY = baseLineY - nBlocks * (blockH + blockGap) - 7;
    cols.push(`
      <g>
        <text x="${cx}" y="${numY}" text-anchor="middle" font-size="11.5" font-weight="700" fill="${isPeak ? theme.text : theme.muted}">${val}</text>
        ${blocks.join("")}
        <text x="${cx}" y="${baseLineY + 20}" text-anchor="middle" font-size="12" font-weight="${isPeak ? 700 : 400}" fill="${isPeak ? (isDark ? theme.scale[4] : theme.scale[3]) : theme.muted}">${lbl}</text>
      </g>
    `);
  });

  const body = `
    <rect x="30" y="28" width="12" height="12" rx="3" fill="${theme.scale[3]}"/>
    <text x="50" y="38.5" font-size="14" font-weight="700" fill="${theme.text}" letter-spacing="0.06em">CODING PULSE</text>
    ${sampleBadge(data.isSample, W - 122, 22, theme)}
    ${!data.isSample ? `<text x="${W - 30}" y="38.5" text-anchor="end" font-size="11.5" fill="${theme.muted}">peak ${labels[peakDow]}</text>` : ""}
    ${cols.join("")}
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `${config.fullName} — Coding Pulse by day of week`,
    css: rules.join("\n"),
    body,
    textForFont: textUsed,
    theme,
  });
}

// ── Card 9: Footer (git push origin main, 1280x118) ──────────────────────────

async function renderFooter(config, theme, mode) {
  const W = 1280, H = 132;
  const isDark = mode === "dark";
  const branch = config.branch || "main";
  const totalSq = 36;
  const sqW = 18;
  const sqGap = 5;
  const barX = 36;
  const barY = 82;
  const barWidth = totalSq * (sqW + sqGap) - sqGap;

  const squares = [];
  const rules = [];
  for (let i = 0; i < totalSq; i++) {
    const shade = i === totalSq - 1 ? 4 : i > totalSq - 8 ? 3 : 2;
    squares.push(
      `<rect class="ft ft-${i}" x="${barX + i * (sqW + sqGap)}" y="${barY}" width="${sqW}" height="14" rx="3" fill="${theme.scale[shade]}"/>`
    );
    const s = 4 + i * 1.1;
    const e = s + 3.5;
    rules.push(`
      @keyframes ft_${i} {
        0%, ${s.toFixed(1)}% { opacity: 0.16; }
        ${e.toFixed(1)}%, 84% { opacity: 1; }
        92%, 100% { opacity: 0.16; }
      }
      .ft-${i} { animation: ft_${i} 11s ease-out infinite both; }
    `);
  }

  // Cute tiny pixel cat sprite hopping across the top of the progress bar
  const catColor = isDark ? theme.scale[4] : theme.scale[4];
  const catSvg = `
    <g class="pixel-cat" transform="translate(${barX + Math.round(barWidth * 0.48)} ${barY - 16})">
      <rect x="2" y="0" width="3" height="3" rx="0.5" fill="${catColor}"/>
      <rect x="11" y="0" width="3" height="3" rx="0.5" fill="${catColor}"/>
      <rect x="2" y="3" width="12" height="7" rx="1.5" fill="${catColor}"/>
      <rect x="5" y="5" width="2" height="2" fill="${theme.bg}"/>
      <rect x="10" y="5" width="2" height="2" fill="${theme.bg}"/>
      <rect x="0" y="6" width="3" height="2.5" rx="0.8" fill="${theme.scale[3]}"/>
      <rect x="3" y="10" width="3" height="3" rx="0.5" fill="${theme.scale[3]}"/>
      <rect x="10" y="10" width="3" height="3" rx="0.5" fill="${theme.scale[3]}"/>
    </g>
  `;

  rules.push(`
    @keyframes ftOk {
      0%, 46% { opacity: 0; }
      52%, 84% { opacity: 1; }
      92%, 100% { opacity: 0; }
    }
    @keyframes blinkCur {
      0%, 49% { opacity: 1; }
      50%, 100% { opacity: 0; }
    }
    @keyframes catRun {
      0%, 3% { transform: translate(${barX}px, ${barY - 16}px); }
      23% { transform: translate(${barX + Math.round(barWidth * 0.48)}px, ${barY - 22}px); }
      44%, 84% { transform: translate(${barX + barWidth - 16}px, ${barY - 16}px); }
      92%, 100% { transform: translate(${barX}px, ${barY - 16}px); }
    }
    .ft-ok { animation: ftOk 11s ease-out infinite both; }
    .ft-cur { animation: blinkCur 1.1s steps(1) infinite; }
    .pixel-cat { animation: catRun 11s ease-in-out infinite both; }
  `);

  const textUsed = `$ git push origin ${branch} Everything up-to-date ${config.motto} ✓`;

  const body = `
    <text x="36" y="44" font-size="16" font-weight="700" fill="${theme.text}">$ git push origin ${esc(branch)}</text>
    <rect class="ft-cur" x="258" y="30" width="9" height="17" rx="1.5" fill="${isDark ? theme.scale[4] : theme.scale[3]}"/>
    <text x="${W - 36}" y="44" text-anchor="end" font-size="12.5" fill="${theme.muted}">${esc(config.motto)}</text>
    ${catSvg}
    ${squares.join("")}
    <g class="ft-ok">
      <text x="${barX + totalSq * (sqW + sqGap) + 18}" y="${barY + 11.5}" font-size="14.5" font-weight="700" fill="${isDark ? theme.scale[4] : theme.scale[3]}">✓ Everything up-to-date</text>
    </g>
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `Footer — git push origin ${branch}`,
    css: rules.join("\n"),
    body,
    textForFont: textUsed,
    theme,
  });
}

// ── README.md & Local Preview ────────────────────────────────────────────────

function pictureBlock(name, alt, width) {
  return `<picture>
  <source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="profile/cards/${name}-light.svg" />
  <img alt="${esc(alt)}" src="profile/cards/${name}-light.svg" width="${width}" />
</picture>`;
}

function buildReadme(config) {
  const projLinks = (config.projects || []).slice(0, 4).map((p, i) => {
    return `<a href="${esc(p.url)}">${pictureBlock(`project-${i}`, `${p.name}: ${p.description}`, "49%")}</a>`;
  });

  const socialLinks = (config.links || []).slice(0, 4).map((l, i) => {
    return `<a href="${esc(l.url)}">${pictureBlock(`link-${i}`, `${l.label} (${l.handle})`, "23%")}</a>`;
  });

  return `<div align="center">

${pictureBlock("header", `${config.fullName} — ${config.role}`, "100%")}

<br/>

${pictureBlock("about", `About ${config.fullName} as git log commits`, "100%")}

<br/>

${pictureBlock("stack", `${config.fullName} tech stack`, "100%")}

<br/>

${pictureBlock("stats", `${config.fullName} GitHub statistics`, "49%")}
${pictureBlock("languages", `${config.fullName} top programming languages`, "49%")}

<br/>

${pictureBlock("streak", `${config.fullName} contribution graph and streak`, "100%")}

<br/>

${pictureBlock("activity", `${config.fullName} latest repository activity`, "49%")}
${pictureBlock("rhythm", `${config.fullName} weekly coding pulse`, "49%")}

<br/>

${pictureBlock("divider", "Animated square glider divider", "100%")}

<br/>

${pictureBlock("projects-heading", "Selected Projects", "100%")}

${projLinks[0] || ""}
${projLinks[1] || ""}

${projLinks[2] || ""}
${projLinks[3] || ""}

<br/>

${socialLinks.join("\n")}

<br/>

${pictureBlock("footer", `git push origin ${config.branch || "main"} — Everything up-to-date`, "100%")}

</div>
`;
}

function buildPreviewHtml(config) {
  const card = (name, width = "100%") =>
    `<img data-card="${name}" src="cards/${name}-dark.svg" style="width:${width};display:block;" alt="${esc(name)}"/>`;

  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>${esc(config.fullName)} — Profile Cards Preview</title>
  <style>
    :root { --page-bg: #0d1117; --page-fg: #e6edf3; --bar-bg: #161b22; --bar-bd: #30363d; }
    [data-theme="light"] { --page-bg: #ffffff; --page-fg: #1f2328; --bar-bg: #f6f8fa; --bar-bd: #d0d7de; }
    * { box-sizing: border-box; }
    body { margin: 0; background: var(--page-bg); color: var(--page-fg); font-family: ui-sans-serif, system-ui, sans-serif; transition: background 0.2s; }
    header { position: sticky; top: 0; z-index: 10; background: var(--bar-bg); border-bottom: 1px solid var(--bar-bd); padding: 12px 24px; display: flex; justify-content: space-between; align-items: center; }
    button { background: #2563EB; color: #fff; border: 0; padding: 8px 16px; border-radius: 8px; font-weight: 600; cursor: pointer; font-size: 13px; }
    button:hover { background: #1d4ed8; }
    main { max-width: 896px; margin: 28px auto 64px; padding: 0 16px; display: flex; flex-direction: column; gap: 12px; }
    .pair { display: flex; gap: 12px; justify-content: space-between; }
    .pair > img { width: calc(50% - 6px) !important; }
    .links { display: flex; gap: 12px; justify-content: space-between; }
    .links > img { width: calc(25% - 9px) !important; }
    @media (max-width: 640px) {
      .pair { flex-direction: column; }
      .pair > img { width: 100% !important; }
      .links { flex-wrap: wrap; }
      .links > img { width: calc(50% - 6px) !important; }
    }
  </style>
</head>
<body>
  <header>
    <strong>${esc(config.username)} / README.md — Local Preview</strong>
    <button id="toggle">Switch to Light Mode</button>
  </header>
  <main>
    ${card("header")}
    ${card("about")}
    ${card("stack")}
    <div class="pair">
      ${card("stats", "49%")}
      ${card("languages", "49%")}
    </div>
    ${card("streak")}
    <div class="pair">
      ${card("activity", "49%")}
      ${card("rhythm", "49%")}
    </div>
    ${card("divider")}
    ${card("projects-heading")}
    <div class="pair">
      ${card("project-0", "49%")}
      ${card("project-1", "49%")}
    </div>
    <div class="pair">
      ${card("project-2", "49%")}
      ${card("project-3", "49%")}
    </div>
    <div class="links">
      ${card("link-0", "23%")}
      ${card("link-1", "23%")}
      ${card("link-2", "23%")}
      ${card("link-3", "23%")}
    </div>
    ${card("footer")}
  </main>
  <script>
    const btn = document.getElementById("toggle");
    let mode = "dark";
    btn.addEventListener("click", () => {
      mode = mode === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", mode);
      btn.textContent = mode === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode";
      document.querySelectorAll("img[data-card]").forEach((img) => {
        img.src = "cards/" + img.dataset.card + "-" + mode + ".svg";
      });
    });
  </script>
</body>
</html>
`;
}

// ── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  await loadFonts();
  const config = JSON.parse(await fs.readFile(CONFIG_PATH, "utf8"));

  let data;
  try {
    const raw = await fs.readFile(DATA_PATH, "utf8");
    data = JSON.parse(raw);
    console.log(`Loaded real GitHub data from profile/data/github.json (fetched ${data.fetchedAt}).`);
  } catch {
    data = makeSampleData();
    console.log("No profile/data/github.json found — rendering with clearly labeled Sample data.");
  }

  const avatarGrid = await buildAvatarGrid(config.avatar);
  await fs.mkdir(CARDS_DIR, { recursive: true });

  const written = [];
  for (const mode of ["light", "dark"]) {
    const theme = config.theme[mode];
    const outputs = [
      ["header", await renderHeader(config, avatarGrid, theme, mode)],
      ["about", await renderAbout(config, theme, mode)],
      ["stack", await renderStack(config, theme, mode)],
      ["stats", await renderStats(config, data, theme, mode)],
      ["languages", await renderLanguages(config, data, theme, mode)],
      ["streak", await renderStreak(config, data, theme, mode)],
      ["activity", await renderActivity(config, data, theme, mode)],
      ["rhythm", await renderRhythm(config, data, theme, mode)],
      ["divider", await renderDivider(theme, mode)],
      ["projects-heading", await renderProjectsHeading(config, theme)],
      ["footer", await renderFooter(config, theme, mode)],
    ];

    for (const [i, p] of (config.projects || []).slice(0, 4).entries()) {
      const stars = data.repoStars?.[p.name] || 0;
      outputs.push([`project-${i}`, await renderProjectCard(p, i, theme, mode, stars)]);
    }
    for (const [i, l] of (config.links || []).slice(0, 4).entries()) {
      outputs.push([`link-${i}`, await renderLinkCard(l, i, theme, mode)]);
    }

    for (const [name, svg] of outputs) {
      const file = path.join(CARDS_DIR, `${name}-${mode}.svg`);
      await fs.writeFile(file, svg, "utf8");
      written.push(`${name}-${mode}.svg`);
    }
  }

  await fs.writeFile(README_PATH, buildReadme(config), "utf8");
  await fs.writeFile(PREVIEW_PATH, buildPreviewHtml(config), "utf8");

  console.log(`Rendered ${written.length} SVG cards to profile/cards/, updated README.md and profile/preview.html.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
