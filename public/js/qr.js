// Pure-JS Standards-Compliant QR Code Generator (ISO/IEC 18004, Byte Mode, ECC-L, Versions 1–6)
// Produces genuinely scannable SVG QR codes with zero external dependencies.

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], GF_EXP[i]);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ res[0];
    for (let j = 0; j < ecCount - 1; j++) res[j] = res[j + 1];
    res[ecCount - 1] = 0;
    for (let j = 0; j < ecCount; j++) {
      res[j] ^= gfMul(gen[j + 1], factor);
    }
  }
  return res;
}

// Single-block ECC-L specs for versions 1..6 (version 5 & 6 have 2 blocks for ECC-L)
const VERSION_SPECS = {
  1: { size: 21, totalData: 19, ecPerBlock: 7, blocks: [19], align: [] },
  2: { size: 25, totalData: 34, ecPerBlock: 10, blocks: [34], align: [6, 18] },
  3: { size: 29, totalData: 55, ecPerBlock: 15, blocks: [55], align: [6, 22] },
  4: { size: 33, totalData: 80, ecPerBlock: 20, blocks: [80], align: [6, 26] },
  5: { size: 37, totalData: 108, ecPerBlock: 26, blocks: [108], align: [6, 30] },
  6: { size: 41, totalData: 136, ecPerBlock: 18, blocks: [68, 68], align: [6, 34] },
};

function chooseVersion(byteLen) {
  for (let v = 1; v <= 6; v++) {
    // 4-bit mode + 8-bit count + byteLen*8 bits <= totalData*8
    if (byteLen + 2 <= VERSION_SPECS[v].totalData) return v;
  }
  return 6;
}

function encodeData(text, spec) {
  const bytes = new TextEncoder().encode(text).slice(0, spec.totalData - 2);
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };
  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);

  const maxBits = spec.totalData * 8;
  const term = Math.min(4, maxBits - bits.length);
  pushBits(0, term);
  while (bits.length % 8 !== 0) bits.push(0);

  const data = [];
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let j = 0; j < 8; j++) val = (val << 1) | bits[i + j];
    data.push(val);
  }
  let padIdx = 0;
  const pads = [0xec, 0x11];
  while (data.length < spec.totalData) {
    data.push(pads[padIdx++ % 2]);
  }

  // Split blocks & compute ECC
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (const blen of spec.blocks) {
    const blk = Uint8Array.from(data.slice(offset, offset + blen));
    offset += blen;
    dataBlocks.push(blk);
    ecBlocks.push(rsEncode(blk, spec.ecPerBlock));
  }

  const out = [];
  const maxD = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxD; i++) {
    for (const blk of dataBlocks) if (i < blk.length) out.push(blk[i]);
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const eb of ecBlocks) out.push(eb[i]);
  }
  return out;
}

function makeFormatBits(mask) {
  // ECC Level L = 01
  const data = (0b01 << 3) | mask;
  let d = data << 10;
  for (let i = 14; i >= 10; i--) {
    if (d & (1 << i)) d ^= 0b10100110111 << (i - 10);
  }
  return ((data << 10) | d) ^ 0b101010000010010;
}

function buildMatrix(codewords, spec, mask) {
  const n = spec.size;
  const m = Array.from({ length: n }, () => new Int8Array(n).fill(-1));
  const reserved = Array.from({ length: n }, () => new Uint8Array(n));

  const setFixed = (r, c, v) => {
    if (r >= 0 && r < n && c >= 0 && c < n) {
      m[r][c] = v ? 1 : 0;
      reserved[r][c] = 1;
    }
  };

  // Finder patterns + separators
  const drawFinder = (r0, c0) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr;
        const c = c0 + dc;
        if (r < 0 || r >= n || c < 0 || c >= n) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        let dark = 0;
        if (inOuter) {
          if (dr === 0 || dr === 6 || dc === 0 || dc === 6) dark = 1;
          else if (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4) dark = 1;
        }
        setFixed(r, c, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, n - 7);
  drawFinder(n - 7, 0);

  // Alignment patterns
  const align = spec.align;
  if (align.length > 0) {
    for (const ar of align) {
      for (const ac of align) {
        if ((ar <= 8 && ac <= 8) || (ar <= 8 && ac >= n - 9) || (ar >= n - 9 && ac <= 8)) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dist = Math.max(Math.abs(dr), Math.abs(dc));
            setFixed(ar + dr, ac + dc, dist === 2 || dist === 0 ? 1 : 0);
          }
        }
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < n - 8; i++) {
    setFixed(6, i, i % 2 === 0 ? 1 : 0);
    setFixed(i, 6, i % 2 === 0 ? 1 : 0);
  }
  // Dark module
  setFixed(n - 8, 8, 1);

  // Reserve format info cells
  for (let i = 0; i <= 8; i++) {
    if (!reserved[8][i]) setFixed(8, i, 0);
    if (!reserved[i][8]) setFixed(i, 8, 0);
  }
  for (let i = 0; i < 8; i++) {
    if (!reserved[8][n - 1 - i]) setFixed(8, n - 1 - i, 0);
    if (!reserved[n - 1 - i][8]) setFixed(n - 1 - i, 8, 0);
  }

  // Place data bits in zig-zag columns
  const bitStream = [];
  for (const cw of codewords) {
    for (let b = 7; b >= 0; b--) bitStream.push((cw >> b) & 1);
  }
  let bitIdx = 0;
  let up = true;
  for (let col = n - 1; col >= 1; col -= 2) {
    if (col === 6) col = 5;
    for (let step = 0; step < n; step++) {
      const r = up ? n - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (reserved[r][c]) continue;
        let bit = bitIdx < bitStream.length ? bitStream[bitIdx++] : 0;
        let invert = false;
        if (mask === 0) invert = (r + c) % 2 === 0;
        else if (mask === 1) invert = r % 2 === 0;
        else if (mask === 2) invert = c % 3 === 0;
        else if (mask === 3) invert = (r + c) % 3 === 0;
        else if (mask === 4) invert = (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
        else if (mask === 5) invert = ((r * c) % 2) + ((r * c) % 3) === 0;
        else if (mask === 6) invert = (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
        else if (mask === 7) invert = (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
        m[r][c] = invert ? bit ^ 1 : bit;
      }
    }
    up = !up;
  }

  // Write format info
  const fmt = makeFormatBits(mask);
  const fbit = (i) => (fmt >> i) & 1;
  // Top-left horizontal & vertical
  const topLeftCoords = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  ];
  for (let i = 0; i < 15; i++) {
    const [r, c] = topLeftCoords[i];
    m[r][c] = fbit(14 - i);
  }
  // Bottom-left vertical & top-right horizontal
  for (let i = 0; i < 7; i++) m[n - 1 - i][8] = fbit(14 - i);
  for (let i = 0; i < 8; i++) m[8][n - 8 + i] = fbit(7 - i);

  return m;
}

function penaltyScore(m) {
  const n = m.length;
  let score = 0;
  for (let r = 0; r < n; r++) {
    let run = 1;
    for (let c = 1; c < n; c++) {
      if (m[r][c] === m[r][c - 1]) {
        run++;
      } else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  }
  for (let c = 0; c < n; c++) {
    let run = 1;
    for (let r = 1; r < n; r++) {
      if (m[r][c] === m[r - 1][c]) {
        run++;
      } else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  }
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const s = m[r][c] + m[r][c + 1] + m[r + 1][c] + m[r + 1][c + 1];
      if (s === 0 || s === 4) score += 3;
    }
  }
  return score;
}

export function generateQrMatrix(text) {
  const bytesLen = new TextEncoder().encode(text).length;
  const version = chooseVersion(bytesLen);
  const spec = VERSION_SPECS[version];
  const codewords = encodeData(text, spec);
  let best = null;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const mat = buildMatrix(codewords, spec, mask);
    const sc = penaltyScore(mat);
    if (sc < bestScore) {
      bestScore = sc;
      best = mat;
    }
  }
  return best;
}

export function renderQrSvg(text, { size = 180, color = '#14532d', bg = '#ffffff', margin = 3 } = {}) {
  const mat = generateQrMatrix(String(text || 'SMARTCANTEEN'));
  const n = mat.length;
  const total = n + margin * 2;
  let rects = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (mat[r][c] === 1) {
        rects += `<rect x="${c + margin}" y="${r + margin}" width="1.02" height="1.02" />`;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${size}" height="${size}" class="qr-svg" role="img" aria-label="Pickup QR Code for ${text.replace(/"/g, '')}"><rect width="${total}" height="${total}" fill="${bg}" rx="1.2"/><g fill="${color}">${rects}</g></svg>`;
}
