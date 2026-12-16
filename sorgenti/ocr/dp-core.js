/* Diario pressorio – motore di lettura (browser e node).
   Modulo DP-2S v3: A4 verticale, 21 righe. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.DPCore = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // ---------- geometria del modulo (mm, origine in alto a sinistra) ----------
  const G = (() => {
    const widths = [28, 20, 26, 26, 26, 11, 11, 11, 11, 11];
    const names = ["data", "ora", "sys", "dia", "freq", "prima", "dopo", "colaz", "pranzo", "cena"];
    const xs = [15];
    widths.forEach((w) => xs.push(xs[xs.length - 1] + w));
    const rowH = 209 / 21;
    const y0 = 297 - 230; // fondo intestazione tabella
    return {
      W: 210, H: 297, names, xs, rowH, y0, rows: 21, box: 4.8,
      fid: [[10.5, 10.5], [199.5, 10.5], [199.5, 286.5], [10.5, 286.5]], // TL TR BR BL
      headerBand: [55, 66], // fascia scura intestazione colonne
    };
  })();
  const S = 6; // px per mm nell'immagine raddrizzata
  const CW = Math.round(G.W * S), CH = Math.round(G.H * S);

  // ---------- utilità immagine ----------
  function toGray(rgba, w, h) {
    const g = new Float32Array(w * h);
    for (let i = 0, j = 0; i < g.length; i++, j += 4)
      g[i] = (0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2]) / 255;
    return g;
  }

  function downscale(g, w, h, maxDim) {
    const f = Math.max(1, Math.max(w, h) / maxDim);
    const nw = Math.floor(w / f), nh = Math.floor(h / f);
    const out = new Float32Array(nw * nh);
    for (let y = 0; y < nh; y++)
      for (let x = 0; x < nw; x++) {
        let s = 0, c = 0;
        const sx = Math.floor(x * f), sy = Math.floor(y * f), ex = Math.floor((x + 1) * f), ey = Math.floor((y + 1) * f);
        for (let yy = sy; yy < ey; yy++) for (let xx = sx; xx < ex; xx++) { s += g[yy * w + xx]; c++; }
        out[y * nw + x] = s / c;
      }
    return { g: out, w: nw, h: nh, f };
  }

  function otsu(vals) {
    const hist = new Float64Array(256);
    for (const v of vals) hist[Math.max(0, Math.min(255, Math.round(v * 255)))]++;
    let total = vals.length, sum = 0;
    for (let i = 0; i < 256; i++) sum += i * hist[i];
    let sumB = 0, wB = 0, best = 0, t = 128;
    for (let i = 0; i < 256; i++) {
      wB += hist[i]; if (!wB) continue;
      const wF = total - wB; if (!wF) break;
      sumB += i * hist[i];
      const mB = sumB / wB, mF = (sum - sumB) / wF;
      const v = wB * wF * (mB - mF) * (mB - mF);
      if (v > best) { best = v; t = i; }
    }
    return t / 255;
  }

  // componenti connesse su maschera binaria (Uint8Array), 8-connessione
  function components(mask, w, h, keepPixels) {
    const lab = new Int32Array(w * h).fill(-1);
    const comps = [];
    const stack = new Int32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      if (!mask[i] || lab[i] >= 0) continue;
      const id = comps.length;
      let sp = 0; stack[sp++] = i; lab[i] = id;
      const c = { id, area: 0, x0: w, y0: h, x1: -1, y1: -1, sx: 0, sy: 0, px: keepPixels ? [] : null };
      while (sp) {
        const p = stack[--sp];
        const x = p % w, y = (p / w) | 0;
        c.area++; c.sx += x; c.sy += y;
        if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
        if (keepPixels) c.px.push(p);
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy; if (yy < 0 || yy >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx; if (xx < 0 || xx >= w) continue;
            const q = yy * w + xx;
            if (mask[q] && lab[q] < 0) { lab[q] = id; stack[sp++] = q; }
          }
        }
      }
      c.w = c.x1 - c.x0 + 1; c.h = c.y1 - c.y0 + 1; c.cx = c.sx / c.area; c.cy = c.sy / c.area;
      comps.push(c);
    }
    return comps;
  }

  // ---------- quadrati d'angolo ----------
  // soglia globale (Otsu); se non trova i quattro quadrati riprova con una soglia locale,
  // utile quando un angolo del foglio è in ombra
  function findFiducials(gray, w, h) {
    const d = downscale(gray, w, h, 1000);
    const t = otsu(d.g);
    const mask = new Uint8Array(d.w * d.h);
    for (let i = 0; i < mask.length; i++) mask[i] = d.g[i] < t ? 1 : 0;
    return fiducialsFromMask(d, mask) || fiducialsFromMask(d, localMask(d));
  }
  function localMask(d) {
    const B = Math.max(8, Math.round(Math.max(d.w, d.h) * 0.04));
    const bw = Math.ceil(d.w / B), bh = Math.ceil(d.h / B), blk = new Float32Array(bw * bh);
    for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
      const v = [];
      for (let y = by * B; y < Math.min(d.h, (by + 1) * B); y++) for (let x = bx * B; x < Math.min(d.w, (bx + 1) * B); x++) v.push(d.g[y * d.w + x]);
      v.sort((a, b) => a - b); blk[by * bw + bx] = v[Math.floor(v.length * 0.9)];
    }
    const mask = new Uint8Array(d.w * d.h);
    for (let y = 0; y < d.h; y++) for (let x = 0; x < d.w; x++) {
      const bx = Math.floor(x / B), by = Math.floor(y / B); let bg = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const X = bx + i, Y = by + j; if (X >= 0 && Y >= 0 && X < bw && Y < bh) bg = Math.max(bg, blk[Y * bw + X]); }
      mask[y * d.w + x] = d.g[y * d.w + x] < bg * 0.55 ? 1 : 0;
    }
    return mask;
  }
  function fiducialsFromMask(d, mask) {
    const comps = components(mask, d.w, d.h, false);
    const M = Math.max(d.w, d.h);
    const cands = [];
    for (const c of comps) {
      if (c.w < M * 0.01 || c.w > M * 0.07 || c.h < M * 0.01 || c.h > M * 0.07) continue;
      const ar = c.w / c.h; if (ar < 0.6 || ar > 1.65) continue;
      const fill = c.area / (c.w * c.h); if (fill < 0.72) continue;
      // anello chiaro attorno
      const r = Math.round(Math.max(c.w, c.h) * 0.6);
      let br = 0, n = 0;
      for (let y = c.y0 - r; y <= c.y1 + r; y++) for (let x = c.x0 - r; x <= c.x1 + r; x++) {
        if (x < 0 || y < 0 || x >= d.w || y >= d.h) { n++; continue; }
        if (x >= c.x0 && x <= c.x1 && y >= c.y0 && y <= c.y1) continue;
        n++; if (!mask[y * d.w + x]) br++;
      }
      if (br / n < 0.8) continue;
      cands.push({ x: (c.cx + 0.5) * d.f, y: (c.cy + 0.5) * d.f, s: Math.sqrt(c.area) * d.f });
    }
    if (cands.length < 4) return null;
    // scelta della quaterna: quadrilatero più grande con proporzioni giuste
    const target = (G.fid[1][0] - G.fid[0][0]) / (G.fid[3][1] - G.fid[0][1]);
    let best = null;
    const C = cands.slice(0, 40);
    const n = C.length;
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) for (let e = c + 1; e < n; e++) {
      const pts = order4([C[a], C[b], C[c], C[e]]);
      if (!pts) continue;
      const area = polyArea(pts);
      const s1 = dist(pts[0], pts[1]) + dist(pts[3], pts[2]);
      const s2 = dist(pts[0], pts[3]) + dist(pts[1], pts[2]);
      const ar = Math.min(s1, s2) / Math.max(s1, s2);
      const sizes = [C[a].s, C[b].s, C[c].s, C[e].s];
      const sr = Math.min(...sizes) / Math.max(...sizes);
      if (Math.abs(ar - target) > 0.18 || sr < 0.45) continue;
      const score = area * sr;
      if (!best || score > best.score) best = { score, pts };
    }
    return best ? best.pts : null;
  }

  function dist(p, q) { return Math.hypot(p.x - q.x, p.y - q.y); }
  function polyArea(p) { let s = 0; for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; s += p[i].x * p[j].y - p[j].x * p[i].y; } return Math.abs(s) / 2; }
  // ordina in senso orario partendo dal più vicino all'angolo alto-sinistra (in immagine)
  function order4(ps) {
    const cx = ps.reduce((s, p) => s + p.x, 0) / 4, cy = ps.reduce((s, p) => s + p.y, 0) / 4;
    const o = ps.slice().sort((p, q) => Math.atan2(p.y - cy, p.x - cx) - Math.atan2(q.y - cy, q.x - cx));
    // convessità
    for (let i = 0; i < 4; i++) {
      const a = o[i], b = o[(i + 1) % 4], c = o[(i + 2) % 4];
      if ((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) <= 0) return null;
    }
    let k = 0, m = Infinity;
    o.forEach((p, i) => { if (p.x + p.y < m) { m = p.x + p.y; k = i; } });
    return [0, 1, 2, 3].map((i) => o[(k + i) % 4]);
  }

  // ---------- omografia ----------
  function solve(A, b) {
    const n = b.length;
    for (let i = 0; i < n; i++) {
      let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
      [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
      for (let r = i + 1; r < n; r++) {
        const f = A[r][i] / A[i][i];
        for (let c = i; c < n; c++) A[r][c] -= f * A[i][c];
        b[r] -= f * b[i];
      }
    }
    const x = new Array(n).fill(0);
    for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c]; x[i] = s / A[i][i]; }
    return x;
  }
  function homography(src, dst) { // mappa src -> dst
    const A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = src[i], [u, v] = dst[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
    }
    const hh = solve(A, b); hh.push(1); return hh;
  }

  function warp(gray, w, h, quad) {
    const dst = G.fid.map(([x, y]) => [x * S, y * S]);
    const H = homography(dst, quad.map((p) => [p.x, p.y])); // canonico -> immagine
    const out = new Float32Array(CW * CH);
    for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
      const zz = H[6] * x + H[7] * y + 1;
      const u = (H[0] * x + H[1] * y + H[2]) / zz, v = (H[3] * x + H[4] * y + H[5]) / zz;
      const x0 = Math.floor(u), y0 = Math.floor(v);
      if (x0 < 0 || y0 < 0 || x0 >= w - 1 || y0 >= h - 1) { out[y * CW + x] = 1; continue; }
      const fx = u - x0, fy = v - y0, i = y0 * w + x0;
      out[y * CW + x] = gray[i] * (1 - fx) * (1 - fy) + gray[i + 1] * fx * (1 - fy) + gray[i + w] * (1 - fx) * fy + gray[i + w + 1] * fx * fy;
    }
    return out;
  }

  // normalizzazione della luce: ink = 0 carta, 1 inchiostro pieno
  function inkMap(img) {
    const B = 36, bw = Math.ceil(CW / B), bh = Math.ceil(CH / B);
    const bg = new Float32Array(bw * bh);
    const tmp = [];
    for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
      tmp.length = 0;
      for (let y = by * B; y < Math.min(CH, (by + 1) * B); y += 2) for (let x = bx * B; x < Math.min(CW, (bx + 1) * B); x += 2) tmp.push(img[y * CW + x]);
      tmp.sort((a, b) => a - b);
      bg[by * bw + bx] = tmp[Math.floor(tmp.length * 0.9)];
    }
    // smussa i blocchi (massimo locale 3x3 per ignorare zone piene di inchiostro)
    const bg2 = new Float32Array(bg.length);
    for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
      let m = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const yy = by + dy, xx = bx + dx; if (yy < 0 || xx < 0 || yy >= bh || xx >= bw) continue;
        m = Math.max(m, bg[yy * bw + xx]);
      }
      bg2[by * bw + bx] = m;
    }
    const ink = new Float32Array(CW * CH);
    for (let y = 0; y < CH; y++) {
      const fy = Math.min(bh - 1.001, Math.max(0, y / B - 0.5)), y0 = Math.floor(fy), ty = fy - y0;
      for (let x = 0; x < CW; x++) {
        const fx = Math.min(bw - 1.001, Math.max(0, x / B - 0.5)), x0 = Math.floor(fx), tx = fx - x0;
        const b = bg2[y0 * bw + x0] * (1 - tx) * (1 - ty) + bg2[y0 * bw + x0 + 1] * tx * (1 - ty) + bg2[(y0 + 1) * bw + x0] * (1 - tx) * ty + bg2[(y0 + 1) * bw + x0 + 1] * tx * ty;
        ink[y * CW + x] = Math.max(0, Math.min(1, 1 - img[y * CW + x] / Math.max(0.15, b)));
      }
    }
    return ink;
  }

  function headerScore(ink) {
    let s = 0, n = 0;
    for (let y = G.headerBand[0] * S; y < G.headerBand[1] * S; y += 2) for (let x = 20 * S; x < 190 * S; x += 3) { s += ink[(y | 0) * CW + x]; n++; }
    return s / n;
  }

  // ---------- rifinitura linee della griglia ----------
  function refineLine(ink, horizontal, pos, a, b, rad) {
    // cerca la linea più scura vicino a pos (px), mediando lungo [a,b]
    let best = pos, bv = -1;
    for (let p = Math.round(pos - rad); p <= Math.round(pos + rad); p++) {
      let s = 0, n = 0;
      for (let q = Math.round(a); q < b; q += 1) {
        const v = horizontal ? ink[p * CW + q] : ink[q * CW + p];
        s += v; n++;
      }
      const v = s / n - 0.02 * Math.abs(p - pos) / rad;
      if (v > bv) { bv = v; best = p; }
    }
    return bv > 0.25 ? best : pos;
  }

  function gridLines(ink) {
    // linee orizzontali rifinite per ogni colonna, verticali per ogni riga
    const cols = G.xs.length - 1;
    const hl = []; // hl[r][c] y in px della linea sopra la riga r (r = 0..21)
    for (let r = 0; r <= G.rows; r++) {
      hl.push([]);
      for (let c = 0; c < cols; c++) {
        const y = (G.y0 + r * G.rowH) * S;
        hl[r].push(refineLine(ink, true, y, G.xs[c] * S + 4, G.xs[c + 1] * S - 4, 2.2 * S));
      }
    }
    const vl = []; // vl[r][k] x della linea verticale k nella riga r
    for (let r = 0; r < G.rows; r++) {
      vl.push([]);
      for (let k = 0; k < G.xs.length; k++) {
        const y0 = hl[r][Math.min(k, cols - 1)] + 4, y1 = hl[r + 1][Math.min(k, cols - 1)] - 4;
        vl[r].push(refineLine(ink, false, G.xs[k] * S, y0, y1, 2.2 * S));
      }
    }
    return { hl, vl };
  }

  // ---------- rete neurale cifre ----------
  let NET = null;
  const NOT_DIGIT_W = 0.5; // peso della classe "non è una cifra" (0 = ignorata, 1 = piena)
  let DEBUG = false;
  let LAST = null;
  // dopo la verifica dell'utente: estrae le cifre della riga con i valori giusti
  function learnRow(r, vals) {
    if (!LAST) return [];
    const { ink, lines } = LAST, out = [];
    const spec = [[1, "ora", vals.ora && String(vals.ora).replace(":", "")], [2, "sys", vals.sys], [3, "dia", vals.dia], [4, "freq", vals.freq]];
    for (const [c, k, t] of spec) {
      if (!t) continue;
      const cell = crop(ink, cellRect(lines, r, c, 0.15 * S));
      const seg = segmentCell(cell, k); if (seg.empty) continue;
      const a = alignTarget(cell, seg.units, seg.maxH, String(t)); if (a) out.push(...a);
    }
    if (vals.date && !vals.ditto) {
      const [d, m] = String(vals.date).split("/");
      const cell = crop(ink, cellRect(lines, r, 0, 0.15 * S));
      const seg = segmentCell(cell, "data");
      if (!seg.empty && seg.units.length && seg.maxH >= 0.42 * cell.h) {
        const mid = cell.w / 2;
        const a1 = alignTarget(cell, seg.units.filter((u) => u.cx < mid), seg.maxH, d);
        const a2 = alignTarget(cell, seg.units.filter((u) => u.cx >= mid), seg.maxH, m);
        if (a1) out.push(...a1); if (a2) out.push(...a2);
      }
    }
    return out.map((x) => ({ e: x.e.map((v) => Math.round(v * 1000) / 1000), d: x.d, n: x.n }));
  }
  function f16(h) {
    const s = (h & 0x8000) >> 15, e = (h & 0x7c00) >> 10, f = h & 0x03ff;
    if (e === 0) return (s ? -1 : 1) * Math.pow(2, -14) * (f / 1024);
    if (e === 31) return f ? NaN : (s ? -1 : 1) * Infinity;
    return (s ? -1 : 1) * Math.pow(2, e - 15) * (1 + f / 1024);
  }
  function b64bytes(b64) {
    if (typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(b64, "base64"));
    const bin = atob(b64), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u;
  }
  // identità della rete: i campioni di grafia valgono solo per la rete che li ha prodotti
  let NETID = null;
  function netCompatible(s) { return s.n ? s.n === NETID : NET && NET["f2.bias"] && NET["f2.bias"].d.length === 10; }
  function loadNet(json) {
    NETID = json["f2.bias"] ? json["f2.bias"].b64 : null;
    NET = {};
    for (const k in json) {
      const by = b64bytes(json[k].b64), n = by.length / 2, a = new Float32Array(n);
      for (let i = 0; i < n; i++) a[i] = f16(by[2 * i] | (by[2 * i + 1] << 8));
      NET[k] = { shape: json[k].shape, d: a };
    }
  }
  function conv(x, C, Hh, Ww, wt, bias, O) {
    const out = new Float32Array(O * Hh * Ww);
    for (let o = 0; o < O; o++) for (let y = 0; y < Hh; y++) for (let xx = 0; xx < Ww; xx++) {
      let s = bias[o];
      for (let c = 0; c < C; c++) for (let ky = 0; ky < 3; ky++) {
        const yy = y + ky - 1; if (yy < 0 || yy >= Hh) continue;
        for (let kx = 0; kx < 3; kx++) {
          const xk = xx + kx - 1; if (xk < 0 || xk >= Ww) continue;
          s += x[(c * Hh + yy) * Ww + xk] * wt[((o * C + c) * 3 + ky) * 3 + kx];
        }
      }
      out[(o * Hh + y) * Ww + xx] = s > 0 ? s : 0;
    }
    return out;
  }
  function pool(x, C, Hh, Ww) {
    const h2 = Math.floor(Hh / 2), w2 = Math.floor(Ww / 2), out = new Float32Array(C * h2 * w2);
    for (let c = 0; c < C; c++) for (let y = 0; y < h2; y++) for (let xx = 0; xx < w2; xx++) {
      const i = (c * Hh + 2 * y) * Ww + 2 * xx;
      out[(c * h2 + y) * w2 + xx] = Math.max(x[i], x[i + 1], x[i + Ww], x[i + Ww + 1]);
    }
    return out;
  }
  function classify(img28) {
    let x = conv(img28, 1, 28, 28, NET["c1.weight"].d, NET["c1.bias"].d, 16); x = pool(x, 16, 28, 28);
    x = conv(x, 16, 14, 14, NET["c2.weight"].d, NET["c2.bias"].d, 32); x = pool(x, 32, 14, 14);
    x = conv(x, 32, 7, 7, NET["c3.weight"].d, NET["c3.bias"].d, 48); x = pool(x, 48, 7, 7);
    const W1 = NET["f1.weight"].d, b1 = NET["f1.bias"].d, W2 = NET["f2.weight"].d, b2 = NET["f2.bias"].d;
    const hdn = new Float32Array(96);
    for (let i = 0; i < 96; i++) { let s = b1[i]; for (let j = 0; j < 432; j++) s += W1[i * 432 + j] * x[j]; hdn[i] = s > 0 ? s : 0; }
    // uscite: cifre 0-9 e, nelle reti nuove, la classe 10 "non è una cifra"
    const NO = b2.length;
    const lo = new Float32Array(NO); let m = -Infinity;
    for (let i = 0; i < NO; i++) { let s = b2[i]; for (let j = 0; j < 96; j++) s += W2[i * 96 + j] * hdn[j]; lo[i] = s; m = Math.max(m, s); }
    let z = 0; for (let i = 0; i < NO; i++) { lo[i] = Math.exp(lo[i] - m); z += lo[i]; }
    for (let i = 0; i < NO; i++) lo[i] /= z;
    // le probabilità delle cifre restano non normalizzate: un pezzo o due cifre attaccate
    // hanno probabilità basse per tutte le cifre e la suddivisione viene scartata
    const nd = NO > 10 ? lo[10] : 0, dsum = Math.max(1e-6, 1 - nd);
    const p = new Float32Array(10);
    for (let i = 0; i < 10; i++) p[i] = (lo[i] / dsum) * Math.pow(dsum, NOT_DIGIT_W);
    p.notDigit = nd;
    p.emb = hdn;
    if (PERSONAL.length >= 10) return mixPersonal(p, hdn);
    return p;
  }

  // ---------- campioni personali (la grafia di chi compila) ----------
  let PERSONAL = []; // {e: Float32Array(96) normalizzato, d: cifra}
  function norm(v) { let s = 0; for (const x of v) s += x * x; s = Math.sqrt(s) || 1; return Float32Array.from(v, (x) => x / s); }
  function mixPersonal(p, emb) {
    const e = norm(emb);
    const sims = PERSONAL.map((q) => { let s = 0; for (let i = 0; i < 96; i++) s += q.e[i] * e[i]; return { s, d: q.d }; });
    sims.sort((a, b) => b.s - a.s);
    const k = sims.slice(0, 7);
    const kp = new Float32Array(10).fill(0.01);
    for (const x of k) kp[x.d] += Math.exp((x.s - 1) * 12);
    let z = 0; for (const v of kp) z += v;
    const top = k[0].s;
    const wgt = Math.max(0, Math.min(0.75, (top - 0.5) * 2.5));
    const out = new Float32Array(10);
    const dg = 1 - (p.notDigit || 0);
    for (let i = 0; i < 10; i++) out[i] = (1 - wgt) * p[i] + wgt * dg * kp[i] / z;
    out.emb = emb; out.notDigit = p.notDigit;
    return out;
  }
  function addPersonal(samples) { for (const s of samples) if (netCompatible(s)) PERSONAL.push({ e: norm(s.e), d: s.d }); }
  function setPersonal(list) { PERSONAL = list.filter(netCompatible).map((s) => ({ e: norm(s.e), d: s.d })); }

  // ---------- estrazione cifre da una cella ----------
  function cellRect(lines, r, c, inset) {
    const { hl, vl } = lines;
    return { x0: Math.round(vl[r][c] + inset), x1: Math.round(vl[r][c + 1] - inset), y0: Math.round(hl[r][c] + inset), y1: Math.round(hl[r + 1][c] - inset) };
  }

  function crop(ink, R) {
    const w = R.x1 - R.x0, h = R.y1 - R.y0, a = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) a[y * w + x] = ink[(R.y0 + y) * CW + R.x0 + x];
    return { a, w, h };
  }

  function to28(cell, pixels, bb) {
    // ritaglia la cifra, scala a 20px sul lato lungo, centra per baricentro in 28x28
    const bw = bb.x1 - bb.x0 + 1, bh = bb.y1 - bb.y0 + 1;
    const src = new Float32Array(bw * bh);
    let mx = 0;
    for (const p of pixels) { const x = p % cell.w - bb.x0, y = ((p / cell.w) | 0) - bb.y0; const v = cell.a[p]; src[y * bw + x] = v; if (v > mx) mx = v; }
    // dilatazione leggera per avvicinare lo spessore a MNIST
    const sc = 20 / Math.max(bw, bh), scx = sc;
    const nw = Math.max(1, Math.round(bw * scx)), nh = Math.max(1, Math.round(bh * sc));
    const small = new Float32Array(nw * nh);
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
      // media dell'area sorgente
      const sx0 = x / scx, sy0 = y / sc, sx1 = (x + 1) / scx, sy1 = (y + 1) / sc;
      let s = 0, n = 0, m = 0;
      for (let yy = Math.floor(sy0); yy < Math.ceil(sy1); yy++) for (let xx = Math.floor(sx0); xx < Math.ceil(sx1); xx++) {
        if (xx >= bw || yy >= bh) continue; const v = src[yy * bw + xx]; s += v; n++; if (v > m) m = v;
      }
      small[y * nw + x] = n ? 0.5 * (s / n) + 0.5 * m : 0;
    }
    // normalizza intensità
    let smx = 0; for (const v of small) smx = Math.max(smx, v);
    // contrasto: il tratto pieno (da metà del massimo in su) diventa 1, come in MNIST
    for (let i = 0; i < small.length; i++) small[i] = Math.max(0, Math.min(1, (small[i] / Math.max(0.05, smx) - 0.08) / 0.5));
    // spessore: dilatazione 3x3 se il tratto è sottile
    let on = 0; for (const v of small) if (v > 0.4) on++;
    const thinRatio = on / (nw * nh);
    let img = small;
    if (thinRatio < 0.32) {
      img = new Float32Array(nw * nh);
      for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
        let m = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const yy = y + dy, xx = x + dx; if (yy < 0 || xx < 0 || yy >= nh || xx >= nw) continue;
          const v = small[yy * nw + xx] * (dx && dy ? 0.7 : dx || dy ? 0.9 : 1); if (v > m) m = v;
        }
        img[y * nw + x] = m;
      }
    }
    let sx = 0, sy = 0, st = 0;
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) { const v = img[y * nw + x]; sx += x * v; sy += y * v; st += v; }
    const ox = Math.round(14 - sx / st - 0.5), oy = Math.round(14 - sy / st - 0.5);
    const out = new Float32Array(784);
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
      const X = x + ox, Y = y + oy; if (X < 0 || Y < 0 || X >= 28 || Y >= 28) continue;
      out[Y * 28 + X] = img[y * nw + x];
    }
    return out;
  }

  function segmentCell(cell, kind) {
    const { a, w, h } = cell;
    let mx = 0; for (const v of a) if (v > mx) mx = v;
    if (mx < 0.2) return { glyphs: [], empty: true };
    const vals = Array.from(a).filter((v) => v > 0.06);
    const t = Math.max(0.16, Math.min(0.45, vals.length > 20 ? otsu(vals) * 0.85 : 0.25));
    const mask = new Uint8Array(w * h);
    for (let i = 0; i < a.length; i++) mask[i] = a[i] > t ? 1 : 0;
    // rimozione linee della griglia: righe/colonne quasi piene vicino ai bordi
    for (let y = 0; y < h; y++) {
      if (y > 0.25 * h && y < 0.75 * h) continue;
      let n = 0; for (let x = 0; x < w; x++) n += mask[y * w + x];
      if (n > 0.5 * w) for (let x = 0; x < w; x++) { mask[y * w + x] = 0; a[y * w + x] = 0; }
    }
    for (let x = 0; x < w; x++) {
      if (x > 0.15 * w && x < 0.85 * w) continue;
      let n = 0; for (let y = 0; y < h; y++) n += mask[y * w + x];
      if (n > 0.6 * h) for (let y = 0; y < h; y++) { mask[y * w + x] = 0; a[y * w + x] = 0; }
    }
    // chiusura: collega tratti interrotti (penna chiara, matita)
    const dil = new Uint8Array(w * h);
    const R = 1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue;
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        if (dx * dx + dy * dy > R * R) continue;
        const yy = y + dy, xx = x + dx; if (yy >= 0 && xx >= 0 && yy < h && xx < w) dil[yy * w + xx] = 1;
      }
    }
    let comps = components(dil, w, h, true).map((c) => {
      c.px = c.px.filter((p) => mask[p]); c.area = c.px.length; return c;
    }).filter((c) => c.area >= 12);
    comps.forEach((c) => {
      let x0 = w, x1 = 0, y0 = h, y1 = 0, sx = 0, sy = 0;
      for (const p of c.px) { const x = p % w, y = (p / w) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); sx += x; sy += y; }
      Object.assign(c, { x0, x1, y0, y1, w: x1 - x0 + 1, h: y1 - y0 + 1, cx: sx / c.area, cy: sy / c.area });
    });
    // via residui piatti attaccati ai bordi
    comps = comps.filter((c) => !((c.h < 0.2 * h && (c.y0 < 3 || c.y1 > h - 4)) || (c.w < 0.12 * w && c.h > 0.8 * h && (c.x0 < 3 || c.x1 > w - 4))));
    // via il "/" prestampato della data (al centro, stretto e chiaro)
    if (kind === "data") {
      comps = comps.filter((c) => {
        const mid = Math.abs(c.cx - w / 2) < 2.2 * S;
        if (!mid) return true;
        let s = 0; for (const p of c.px) s += a[p];
        const mean = s / c.area;
        return !(c.w < 3.5 * S && mean < 0.55 && c.h > 0.35 * h && c.x0 > w / 2 - 3 * S && c.x1 < w / 2 + 3 * S && looksSlash(c, w));
      });
    }
    if (!comps.length) return { units: [], empty: true };
    const maxH = Math.max(...comps.map((c) => c.h));
    if (maxH < 0.28 * h) return { units: [], empty: true, noise: true };
    comps = comps.filter((c) => c.h >= 0.35 * maxH);
    // nell'ora i separatori (":", ",", ".") sono segni piccoli: via, così 20,00 si legge come 20:00
    if (kind === "ora") {
      const maxA = Math.max(...comps.map((c) => c.area));
      comps = comps.filter((c) => !(c.h < 0.6 * maxH && c.w < 0.45 * maxH && c.area < 0.25 * maxA));
    }
    comps.sort((p, q) => p.cx - q.cx);
    // unità: componenti, con quelli larghi spezzati nei minimi della proiezione
    const units = [];
    for (const c of comps) {
      if (c.w <= 0.85 * maxH) { units.push(c); continue; }
      const prof = new Float32Array(c.w);
      for (const p of c.px) prof[(p % w) - c.x0]++;
      // nell'ora le cifre attaccate ("00") vanno tagliate di più: la decodifica poi riunisce i pezzi
      const ov = kind === "ora";
      const nmax = ov ? Math.min(6, Math.ceil(c.w / (0.25 * maxH))) : Math.min(4, Math.ceil(c.w / (0.4 * maxH)));
      // massa cumulata: un taglio deve lasciare abbastanza inchiostro da entrambe le parti
      // (evita di tagliare il trattino d'attacco dell'1 o la coda di una cifra)
      const cum = new Float32Array(c.w + 1);
      for (let x = 0; x < c.w; x++) cum[x + 1] = cum[x] + prof[x];
      const peakL = new Float32Array(c.w), peakR = new Float32Array(c.w);
      for (let x = 0; x < c.w; x++) peakL[x] = Math.max(x ? peakL[x - 1] : 0, prof[x]);
      for (let x = c.w - 1; x >= 0; x--) peakR[x] = Math.max(x < c.w - 1 ? peakR[x + 1] : 0, prof[x]);
      const cand = [];
      for (let x = 2; x < c.w - 2; x++) {
        if (!(prof[x] <= prof[x - 1] && prof[x] <= prof[x + 1] && prof[x] <= prof[x - 2] && prof[x] <= prof[x + 2])) continue;
        if (x < 0.25 * maxH || c.w - x < 0.25 * maxH) continue;
        if (cum[x] < 0.12 * c.area || c.area - cum[x] < 0.12 * c.area) continue;
        // profondità della valle rispetto ai picchi a sinistra e a destra
        cand.push({ x, s: prof[x] / Math.max(1, Math.min(peakL[x], peakR[x])) });
      }
      cand.sort((p, q) => p.s - q.s);
      const cuts = [];
      for (const m of cand) {
        if (cuts.length >= nmax - 1) break;
        if (m.s > 0.85) break;
        if (cuts.every((k) => Math.abs(k - m.x) > (ov ? 0.2 : 0.28) * maxH)) cuts.push(m.x);
      }
      cuts.sort((p, q) => p - q);
      const bounds = [0, ...cuts, c.w];
      for (let k = 0; k < bounds.length - 1; k++) {
        const px = c.px.filter((p) => { const x = (p % w) - c.x0; return x >= bounds[k] && x < bounds[k + 1]; });
        if (px.length) units.push(unitFrom(px, w));
      }
    }
    return { units, maxH, h, w };
  }

  function unitFrom(px, w) {
    let x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1, sx = 0;
    for (const p of px) { const x = p % w, y = (p / w) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; sx += x; }
    return { px, x0, x1, y0, y1, w: x1 - x0 + 1, h: y1 - y0 + 1, cx: sx / px.length, area: px.length };
  }

  // prova tutte le suddivisioni delle unità in cifre e sceglie la lettura più probabile e valida
  function decodeUnits(cell, units, maxH, kind, counts) {
    const k = units.length;
    if (!k || k > 9) return [];
    const cache = {};
    const glyph = (i, j) => {
      const key = i + "," + j;
      if (cache[key]) return cache[key];
      const px = [].concat(...units.slice(i, j).map((u) => u.px));
      const u = unitFrom(px, cell.w);
      const pen = -Math.max(0, u.w / maxH - 0.95) * 6 - Math.max(0, 0.6 - u.h / maxH) * 6;
      const img = to28(cell, px, u);
      return (cache[key] = { p: classify(img), pen, u, img });
    };
    const best = new Map();
    const rec = (i, parts) => {
      if (i === k) {
        if (!counts.includes(parts.length)) return;
        const probs = parts.map((g) => g.p);
        const pen = parts.reduce((s, g) => s + g.pen, 0);
        for (const c of validNumbers(probs, kind)) {
          const lp = c.lp + pen;
          const prev = best.get(String(c.v));
          if (!prev || lp > prev.lp) best.set(String(c.v), { v: c.v, lp, n: parts.length, imgs: DEBUG ? parts.map((g) => g.img) : null });
        }
        return;
      }
      if (parts.length >= Math.max(...counts)) return;
      for (let j = i + 1; j <= Math.min(k, i + 3); j++) { parts.push(glyph(i, j)); rec(j, parts); parts.pop(); }
    };
    rec(0, []);
    const list = [...best.values()].sort((a, b) => b.lp - a.lp);
    if (!list.length) return [];
    const m = list[0].lp; let z = 0;
    for (const x of list) { x.p = Math.exp(x.lp - m); z += x.p; }
    for (const x of list) x.conf = (x.p / z) * Math.min(1, Math.exp(x.lp / x.n) * 1.3);
    return list.slice(0, 10);
  }

  function looksSlash(c, w) {
    // il "/" prestampato: pixel distribuiti lungo una diagonale ascendente
    let sxy = 0, sxx = 0, syy = 0;
    for (const p of c.px) { const x = (p % w) - c.cx, y = ((p / w) | 0) - c.cy; sxy += x * y; sxx += x * x; syy += y * y; }
    const corr = sxy / Math.sqrt(sxx * syy + 1e-6);
    return corr < -0.6 || c.w < 0.25 * c.h;
  }

  // ---------- decodifica con vincoli ----------
  const RANGES = { sys: [60, 260], dia: [30, 160], freq: [30, 220] };
  function validNumbers(probs, kind) {
    const n = probs.length;
    const res = [];
    const rec = (i, digits, lp) => {
      if (i === n) { res.push({ digits: digits.slice(), lp }); return; }
      const top = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].sort((a, b) => probs[i][b] - probs[i][a]).slice(0, 4);
      for (const d of top) { const p = probs[i][d]; if (p < 1e-4) continue; digits.push(d); rec(i + 1, digits, lp + Math.log(p)); digits.pop(); }
    };
    if (n === 0 || n > 4) return [];
    rec(0, [], 0);
    const valid = [];
    for (const r of res) {
      const s = r.digits.join("");
      if (kind in RANGES) {
        if (s.length < 2 || s.length > 3 || s[0] === "0") continue;
        const v = +s; if (v < RANGES[kind][0] || v > RANGES[kind][1]) continue;
        valid.push({ v, s, lp: r.lp });
      } else if (kind === "ora") {
        if (s.length < 3) continue;
        const hh = +s.slice(0, -2), mm = +s.slice(-2);
        if (hh > 23 || mm > 59) continue;
        valid.push({ v: `${hh}:${String(mm).padStart(2, "0")}`, s, lp: r.lp + (mm % 5 === 0 ? 0.3 : 0) });
      } else if (kind === "day") {
        const v = +s; if (s.length > 2 || v < 1 || v > 31 || (s.length === 2 && s[0] === "0" && false)) continue;
        valid.push({ v, s, lp: r.lp });
      } else if (kind === "foglio") {
        const v = +s; if (s[0] === "0" || v < 1 || v > 999) continue;
        valid.push({ v, s, lp: r.lp });
      } else if (kind === "month") {
        const v = +s; if (s.length > 2 || v < 1 || v > 12) continue;
        valid.push({ v, s, lp: r.lp });
      }
    }
    return valid;
  }

  function alignTarget(cell, units, maxH, target, withImg) {
    const k = units.length, n = target.length;
    if (!k || k > 9 || !n) return null;
    let best = null;
    const rec = (i, parts) => {
      if (i === k) { if (parts.length !== n) return;
        let lp = 0; parts.forEach((g, t) => (lp += Math.log(g.p[+target[t]] + 1e-6) + g.pen));
        if (!best || lp > best.lp) best = { lp, parts: parts.slice() }; return; }
      if (parts.length >= n) return;
      for (let j = i + 1; j <= Math.min(k, i + 3); j++) {
        const px = [].concat(...units.slice(i, j).map((u) => u.px)); const u = unitFrom(px, cell.w);
        const im = to28(cell, px, u); const g = classifyRaw(im); if (withImg) g.img = im;
        g.pen = -Math.max(0, u.w / maxH - 0.95) * 6 - Math.max(0, 0.6 - u.h / maxH) * 6;
        parts.push(g); rec(j, parts); parts.pop();
      }
    };
    rec(0, []);
    if (!best) return null;
    return best.parts.map((g, t) => (withImg ? { e: Array.from(g.emb), d: +target[t], n: NETID, img: Array.from(g.img, (v) => Math.round(v * 255)) } : { e: Array.from(g.emb), d: +target[t], n: NETID }));
  }
  function classifyRaw(img) { const saved = PERSONAL; PERSONAL = []; const p = classify(img); PERSONAL = saved; return { p, emb: p.emb }; }

  const COUNTS = { sys: [2, 3], dia: [2, 3], freq: [2, 3], ora: [3, 4] };
  function readNumberCell(ink, lines, r, c, kind) {
    const R = cellRect(lines, r, c, 0.15 * S);
    const cell = crop(ink, R);
    const seg = segmentCell(cell, kind);
    if (seg.empty) return { empty: true, rect: R, cands: [] };
    return { empty: false, rect: R, cands: decodeUnits(cell, seg.units, seg.maxH, kind, COUNTS[kind]), nUnits: seg.units.length };
  }

  function readDateCell(ink, lines, r) {
    const R = cellRect(lines, r, 0, 0.15 * S);
    const cell = crop(ink, R);
    const seg = segmentCell(cell, "data");
    if (seg.empty || !seg.units.length) return { empty: true, rect: R };
    if (seg.maxH < 0.42 * cell.h) return { ditto: true, rect: R };
    const mid = cell.w / 2;
    const L = seg.units.filter((u) => u.cx < mid), Rr = seg.units.filter((u) => u.cx >= mid);
    const dL = decodeUnits(cell, L, seg.maxH, "day", [1, 2]);
    const dR = decodeUnits(cell, Rr, seg.maxH, "month", [1, 2]);
    if (!dL.length || !dR.length) return { unread: true, rect: R };
    return { rect: R, day: dL, month: dR };
  }

  function checkScore(ink, lines, r, c) {
    const { vl, hl } = lines;
    const cx = (vl[r][c] + vl[r][c + 1]) / 2, cy = (hl[r][c] + hl[r + 1][c]) / 2;
    const half = (G.box / 2 - 0.75) * S;
    let s = 0, n = 0;
    for (let y = Math.round(cy - half); y <= cy + half; y++) for (let x = Math.round(cx - half); x <= cx + half; x++) { s += ink[y * CW + x] > 0.22 ? 1 : 0; n++; }
    return s / n;
  }

  function argmax(p) { let k = 0; for (let i = 1; i < p.length; i++) if (p[i] > p[k]) k = i; return k; }

  function pickBox(scores, labels) {
    const idx = scores.map((s, i) => i).sort((a, b) => scores[b] - scores[a]);
    const top = scores[idx[0]], sec = scores[idx[1]];
    if (top < 0.06) return { value: null, conf: 0.9 };
    const conf = top > 0.1 && top > 2 * sec + 0.02 ? 0.95 : 0.4;
    return { value: labels[idx[0]], conf };
  }

  // ---------- lettura completa ----------

  // ---------- plausibilità (date in ordine, ora coerente col pasto, valori del foglio) ----------
  const MDAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const lse = (a) => { const m = Math.max(...a); return m + Math.log(a.reduce((s, x) => s + Math.exp(x - m), 0)); };
  // probabilità di passare da una data alla successiva: di solito stesso giorno o il giorno dopo
  function dateTrans(a, b) {
    let d = (b.m * 31 + b.d) - (a.m * 31 + a.d);
    if (d < -200) d += 12 * 31; // dicembre -> gennaio
    if (d === 0) return Math.log(0.45);
    if (d === 1) return Math.log(0.4);
    if (d >= 2 && d <= 3) return Math.log(0.05);
    if (d >= 4 && d <= 10) return Math.log(0.01);
    if (d > 10 && d <= 40) return Math.log(0.002);
    return Math.log(0.0005); // indietro o salto lungo: possibile ma raro
  }
  const COPY_EM = -4;
  function chooseDates(raw) {
    // per ogni riga gli stati possibili; le righe con le virgolette o illeggibili ripetono la data di sopra
    const st = raw.map((x) => {
      const dt = x.dt;
      if (!dt.day) return null;
      const out = [];
      const zd = lse(dt.day.map((c) => c.lp)), zm = lse(dt.month.map((c) => c.lp));
      for (const a of dt.day) for (const b of dt.month) {
        if (a.v > MDAYS[b.v - 1]) continue; // 31/11, 30/2…
        out.push({ d: a.v, m: b.v, em: a.lp - zd + b.lp - zm, conf: Math.min(a.conf, b.conf) });
      }
      if (!out.length) return null;
      out.sort((p, q) => q.em - p.em);
      return out.slice(0, 15);
    });
    // Viterbi: stati delle righe lette; le altre passano la data invariata
    let prev = null; // [{s, score, back}]
    const trail = [];
    raw.forEach((x, i) => {
      const S = st[i];
      if (!S) { trail.push(null); return; }
      const cur = S.map((s) => {
        let best = 0, bk = -1;
        if (prev) { best = -Infinity; prev.forEach((p, j) => { const v = p.score + dateTrans(p.s, s); if (v > best) { best = v; bk = j; } }); }
        return { s, score: best + s.em, back: bk };
      });
      // lettura sbagliata del tutto (virgolette non riconosciute, scarabocchio): stessa data della riga di sopra
      if (prev) prev.forEach((p, j) => cur.push({ s: { d: p.s.d, m: p.s.m, em: COPY_EM, conf: 0.3, copy: true }, score: p.score + Math.log(0.45) + COPY_EM, back: j }));
      trail.push(cur); prev = cur;
    });
    // all'indietro
    const pick = new Array(raw.length).fill(null);
    let k = -1;
    for (let i = raw.length - 1; i >= 0; i--) {
      if (!trail[i]) continue;
      if (k < 0) { k = 0; trail[i].forEach((c, j) => { if (c.score > trail[i][k].score) k = j; }); }
      pick[i] = trail[i][k].s; k = trail[i][k].back;
    }
    const out = [];
    let prevDate = null, prevS = null;
    raw.forEach((x, i) => {
      const dt = x.dt, s = pick[i];
      let date;
      if (s) {
        const top = st[i][0];
        let conf = s.conf;
        if (s.copy) conf = 0.3;
        else if (s !== top) conf = 0.4; // scelta per coerenza con le righe vicine: da controllare
        else if (prevS && dateTrans(prevS, s) < Math.log(0.04)) conf = Math.min(conf, 0.4); // fuori sequenza
        date = { value: `${s.d}/${s.m}`, conf, rect: dt.rect };
        prevS = s;
      } else if (dt.ditto && prevDate) date = { value: prevDate, conf: 0.6, ditto: true, rect: dt.rect };
      else if (prevDate) date = { value: prevDate, conf: 0.15, rect: dt.rect, guessed: true };
      else date = { value: null, conf: 0, rect: dt.rect };
      if (date.value) prevDate = date.value;
      out.push(date);
    });
    return out;
  }

  // fasce orarie dei pasti (ore decimali)
  const MEAL_H = { colazione: [5, 11], pranzo: [11, 15.5], cena: [17, 23.5] };
  function timePrior(min, meal) {
    const h = min / 60;
    if (!meal || !MEAL_H[meal]) return h < 5 ? -1.5 : 0; // di notte si misura di rado
    const [a, b] = MEAL_H[meal];
    if (h >= a && h <= b) return 0;
    const dist = h < a ? a - h : h - b;
    return -1.5 - Math.min(5, dist * 0.8);
  }
  // i minuti scritti a mano sono quasi sempre tondi (00, 15, 30, 45), spesso multipli di 5
  function minutePrior(mm) { return mm % 15 === 0 ? 0 : mm % 5 === 0 ? -0.7 : -2.2; }
  function chooseTime(res, meal, prevMin) {
    if (res.empty || !res.cands || !res.cands.length) return null;
    const list = [];
    for (const c of res.cands) {
      const [hh, mm] = c.v.split(":").map(Number);
      const opts = [{ hh, lp: c.lp }];
      // "8:00" con la cena vuol dire le 20:00
      if (hh < 12 && (meal === "cena" || (meal === "pranzo" && hh <= 3))) opts.push({ hh: hh + 12, lp: c.lp - 0.1 });
      for (const o of opts) {
        const min = o.hh * 60 + mm;
        let lp = o.lp + timePrior(min, meal) + minutePrior(mm);
        if (prevMin != null && min < prevMin) lp -= 2; // nello stesso giorno l'ora cresce
        list.push({ v: `${o.hh}:${String(mm).padStart(2, "0")}`, min, lp, conf: c.conf, base: c });
      }
    }
    list.sort((a, b) => b.lp - a.lp);
    const best = list[0];
    let conf = best.conf;
    if (best.base !== res.cands[0] || best.v !== res.cands[0].v) conf = Math.min(conf, 0.45); // cambiata dal contesto: da controllare
    else if (timePrior(best.min, meal) < -1) conf = Math.min(conf, 0.45); // ora strana per il pasto segnato
    return { v: best.v, min: best.min, conf, lp: best.lp };
  }

  // massima, minima e battiti: vincolo massima > minima + 5 e, debole, i valori abituali del foglio
  const TOL = { sys: 30, dia: 20, freq: 25 };
  // valori molto rari nella popolazione: possibili, ma servono cifre lette con sicurezza
  const POP = {
    sys: (v) => -Math.max(0, v - 180) / 20 - Math.max(0, 85 - v) / 15,
    dia: (v) => -Math.max(0, v - 110) / 15 - Math.max(0, 45 - v) / 10,
    freq: (v) => -Math.max(0, v - 130) / 20 - Math.max(0, 45 - v) / 10,
  };
  const MEDCONF = 0; // mediana su tutte le prime letture del foglio
  function chooseNumbers(raw) {
    const med = {};
    for (const k of ["sys", "dia", "freq"]) {
      const v = raw.map((x) => x[k].cands && x[k].cands[0]).filter((c) => c && c.conf >= MEDCONF).map((c) => c.v).sort((a, b) => a - b);
      med[k] = v.length >= 4 ? v[v.length >> 1] : null;
    }
    const prior = (k, v) => (med[k] == null ? 0 : -Math.max(0, Math.abs(v - med[k]) - TOL[k]) / TOL[k]) + POP[k](v);
    return raw.map((x) => {
      const out = {};
      const top = (k) => (x[k].cands || []);
      const score = (k, c) => c.lp + prior(k, c.v);
      // coppia massima/minima
      const S = top("sys"), D = top("dia");
      let bs = S[0], bd = D[0];
      if (S.length && D.length) {
        let bb = null;
        for (const a of S) for (const b of D) {
          if (a.v <= b.v + 5) continue;
          const v = score("sys", a) + score("dia", b);
          if (!bb || v > bb.v) bb = { a, b, v };
        }
        if (bb) { bs = bb.a; bd = bb.b; }
      } else {
        if (S.length) bs = S.slice().sort((p, q) => score("sys", q) - score("sys", p))[0];
        if (D.length) bd = D.slice().sort((p, q) => score("dia", q) - score("dia", p))[0];
      }
      const F = top("freq");
      const bf = F.length ? F.slice().sort((p, q) => score("freq", q) - score("freq", p))[0] : undefined;
      // se il contesto ha cambiato la lettura, il campo va controllato
      const mark = (c, k) => (c && c !== top(k)[0] ? { ...c, conf: Math.min(c.conf, 0.45) } : c);
      out.sys = mark(bs, "sys"); out.dia = mark(bd, "dia"); out.freq = mark(bf, "freq");
      return out;
    });
  }

  function readSheet(rgba, w, h) {
    const gray = toGray(rgba, w, h);
    const q = findFiducials(gray, w, h);
    if (!q) return { error: "Non trovo i quattro quadrati neri agli angoli. Inquadra tutto il foglio." };
    // prova le 4 rotazioni e tiene quella con l'intestazione scura al posto giusto
    let best = null;
    for (let k = 0; k < 4; k++) {
      const quad = [0, 1, 2, 3].map((i) => q[(i + k) % 4]);
      const img = warp(gray, w, h, quad);
      const ink = inkMap(img);
      const hs = headerScore(ink);
      if (!best || hs > best.hs) best = { hs, ink, img, quad };
      if (hs > 0.5) break;
    }
    if (best.hs < 0.3) return { error: "Il foglio non sembra il modulo del diario pressorio (versione 3)." };
    const ink = best.ink;
    const lines = gridLines(ink);
    // primo passaggio: candidati di ogni cella
    const raw = [];
    for (let r = 0; r < G.rows; r++) {
      const sys = readNumberCell(ink, lines, r, 2, "sys");
      const dia = readNumberCell(ink, lines, r, 3, "dia");
      const freq = readNumberCell(ink, lines, r, 4, "freq");
      if (sys.empty && dia.empty && freq.empty) continue;
      const ora = readNumberCell(ink, lines, r, 1, "ora");
      const dt = readDateCell(ink, lines, r);
      const timing = pickBox([checkScore(ink, lines, r, 5), checkScore(ink, lines, r, 6)], ["prima", "dopo"]);
      const meal = pickBox([7, 8, 9].map((c) => checkScore(ink, lines, r, c)), ["colazione", "pranzo", "cena"]);
      raw.push({ r, sys, dia, freq, ora, dt, timing, meal });
    }
    // secondo passaggio: plausibilità sull'intero foglio
    const dates = chooseDates(raw);
    const nums = chooseNumbers(raw);
    const field = (res, best) => res.empty ? { value: null, conf: 0.6, rect: res.rect } : best ? { value: best.v, conf: best.conf, alt: res.cands.filter((x) => x.v !== best.v).slice(0, 2).map((x) => x.v), rect: res.rect } : { value: null, conf: 0, rect: res.rect, raw: res.raw };
    const rows = [];
    let prevMin = null, prevDate = null;
    raw.forEach((x, i) => {
      const date = dates[i];
      const sameDay = date.value && date.value === prevDate;
      const ora = chooseTime(x.ora, x.meal.value, sameDay ? prevMin : null);
      if (ora && ora.min != null) prevMin = ora.min;
      prevDate = date.value;
      const r = x.r;
      rows.push({
        row: r + 1,
        date, ora: field(x.ora, ora),
        sys: field(x.sys, nums[i].sys), dia: field(x.dia, nums[i].dia), freq: field(x.freq, nums[i].freq),
        timing: x.timing, meal: x.meal,
        rowRect: { x0: lines.vl[r][0], x1: lines.vl[r][10], y0: lines.hl[r][0], y1: lines.hl[r + 1][0] },
        boxRect: { x0: lines.vl[r][5], x1: lines.vl[r][10], y0: lines.hl[r][5], y1: lines.hl[r + 1][5] },
      });
    });
    LAST = { ink, lines };
    // numero del foglio (riquadro in alto a destra)
    let foglio = { value: null, conf: 0 };
    try {
      const R = { x0: Math.round(175 * S + 4), x1: Math.round(196 * S - 4), y0: Math.round(41.5 * S + 4), y1: Math.round(51.5 * S - 4) };
      const cell = crop(ink, R);
      const seg = segmentCell(cell, "foglio");
      if (!seg.empty) { const c = decodeUnits(cell, seg.units, seg.maxH, "foglio", [1, 2, 3]); if (c[0]) foglio = { value: c[0].v, conf: c[0].conf, cands: c.slice(0, 6).map((x) => ({ v: x.v, conf: x.conf })) }; }
    } catch (e) {}
    return { rows, foglio, warped: best.img, CW, CH, S };
  }

  return { learnRow, addPersonal, setPersonal, alignTarget, setDebug: (v) => (DEBUG = v), readSheet, loadNet, G, S, CW, CH, _internal: { to28, unitFrom, decodeUnits, findFiducials, warp, inkMap, segmentCell, classify, crop, cellRect, gridLines, toGray } };
});
