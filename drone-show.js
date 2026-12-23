(() => {
  "use strict";

  const canvas = document.getElementById("show");
  const ctx = canvas.getContext("2d", { alpha: false });
  const welcome = document.getElementById("welcome");
  const nameInput = document.getElementById("welcome-name");
  const fileInput = document.getElementById("photo-input");
  const controls = document.getElementById("controls");
  const TAU = Math.PI * 2;
  const LOOP = 27;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const smooth = v => {
    const x = clamp(v, 0, 1);
    return x * x * x * (x * (x * 6 - 15) + 10);
  };
  const rand = (a, b) => a + Math.random() * (b - a);
  const mix = (a, b, t) => a + (b - a) * t;
  const rgb = c => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;

  let width = 1, height = 1, dpr = 1, horizon = 1, skyline = null;
  let portrait = null, drones = [], name = localStorage.getItem("drone-show-portrait-name");
  let startTime = performance.now(), showTimeOffset = 0, lastFrame = 0;
  let lastActivity = performance.now(), photoReady = false, audio = null, soundOn = false;
  let fireworks = [], nextFirework = 0, rafId = 0;
  let frameBudget = 1, frameAverage = 16, qualitySampleAt = 0;

  const query = new URLSearchParams(location.search);
  if (query.has("name")) name = query.get("name");
  else if (name === null) name = "INSAF";
  name = String(name).slice(0, 24).toUpperCase();
  nameInput.value = name;

  function showTime(now) {
    return ((now - startTime) / 1000 + showTimeOffset) % LOOP;
  }

  function resize() {
    const oldW = width, oldH = height;
    width = Math.max(1, innerWidth);
    height = Math.max(1, innerHeight);
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    horizon = height * 0.965;
    buildSkyline();
    if (portrait && (oldW !== width || oldH !== height)) buildDrones();
  }

  function buildSkyline() {
    const off = document.createElement("canvas");
    off.width = Math.round(width * dpr);
    off.height = Math.round(height * dpr);
    const c = off.getContext("2d");
    c.scale(dpr, dpr);
    const glow = c.createLinearGradient(0, height * 0.8, 0, horizon);
    glow.addColorStop(0, "rgba(70,35,90,0)");
    glow.addColorStop(1, "rgba(90,45,80,.45)");
    c.fillStyle = glow;
    c.fillRect(0, height * 0.8, width, height * 0.2);
    const base = horizon;
    const factor = clamp(width / 1100, 0.45, 1);
    let x = 0;
    while (x < width + 10) {
      const bw = (18 + Math.random() * 55) * factor;
      const bh = height * (0.03 + Math.random() * Math.random() * (width > height ? 0.10 : 0.07));
      const top = base - bh;
      c.fillStyle = "#030306";
      c.fillRect(x, top, bw, bh);
      if (Math.random() < 0.12) {
        c.fillRect(x + bw * 0.5 - 1, top - height * 0.025, 2, height * 0.025);
      }
      for (let wx = x + 5; wx < x + bw - 3; wx += 6) {
        for (let wy = top + 6; wy < base - 4; wy += 7) {
          if (Math.random() < 0.06) {
            c.fillStyle = `rgba(255,${190 + Math.random() * 50 | 0},120,${rand(.25, .6)})`;
            c.fillRect(wx, wy, 2, 2);
          }
        }
      }
      x += bw;
    }
    c.fillStyle = "#000";
    c.fillRect(0, base, width, height - base);
    skyline = off;
  }

  function hsl(h, s, l) {
    h = ((h % 360) + 360) % 360 / 360;
    s /= 100; l /= 100;
    const f = n => {
      const k = (n + h * 12) % 12;
      return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    };
    return `rgb(${Math.round(f(0) * 255)},${Math.round(f(8) * 255)},${Math.round(f(4) * 255)})`;
  }

  function drawBackground(target) {
    const sky = target.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, "#010207");
    sky.addColorStop(1, "#0a0b1a");
    target.fillStyle = sky;
    target.fillRect(0, 0, width, height);
  }

  function sampleImage(image) {
    const sourceWidth = image.naturalWidth || image.videoWidth || image.width;
    const sourceHeight = image.naturalHeight || image.videoHeight || image.height;
    const factor = Math.min(1, 1080 / Math.max(sourceWidth, sourceHeight));
    const w = Math.max(1, Math.round(sourceWidth * factor));
    const h = Math.max(1, Math.round(sourceHeight * factor));
    const small = document.createElement("canvas");
    small.width = w; small.height = h;
    const sctx = small.getContext("2d", { willReadFrequently: true });
    sctx.drawImage(image, 0, 0, w, h);
    return { canvas: small, ctx: sctx, w, h, data: sctx.getImageData(0, 0, w, h).data };
  }

  function removeBackground(photo) {
    const { w, h, data } = photo;
    const samples = [];
    for (let y = 0; y < Math.min(3, h); y++) {
      for (let x = 0; x < w; x++) samples.push([x, y]);
    }
    const upper = Math.floor(h * .62);
    for (let y = 0; y < upper; y++) {
      for (let x = 0; x < 3; x++) samples.push([x, y], [w - 1 - x, y]);
    }
    const colorAt = (x, y) => {
      const i = (y * w + x) * 4;
      return [data[i], data[i + 1], data[i + 2]];
    };
    const centers = [];
    for (let k = 0; k < 4; k++) centers.push(colorAt(...samples[Math.floor(k * (samples.length - 1) / 3)]));
    const counts = [0, 0, 0, 0];
    for (let iter = 0; iter < 10; iter++) {
      const sums = centers.map(() => [0, 0, 0]);
      counts.fill(0);
      for (const [x, y] of samples) {
        const c = colorAt(x, y);
        let best = 0, dist = Infinity;
        for (let k = 0; k < 4; k++) {
          const d = (c[0] - centers[k][0]) ** 2 + (c[1] - centers[k][1]) ** 2 + (c[2] - centers[k][2]) ** 2;
          if (d < dist) { best = k; dist = d; }
        }
        counts[best]++;
        for (let ch = 0; ch < 3; ch++) sums[best][ch] += c[ch];
      }
      for (let k = 0; k < 4; k++) if (counts[k]) centers[k] = sums[k].map(v => v / counts[k]);
    }
    const active = centers.filter((_, k) => counts[k] >= samples.length * .1);
    const distances = samples.map(([x, y]) => {
      const c = colorAt(x, y);
      return Math.sqrt(Math.min(...active.map(b => (c[0] - b[0]) ** 2 + (c[1] - b[1]) ** 2 + (c[2] - b[2]) ** 2)));
    }).sort((a, b) => a - b);
    const spread = distances[Math.floor((distances.length - 1) * .85)] || 0;
    const tol = clamp(spread * 1.6 + 16, 24, 72);
    const bg = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    let head = 0, tail = 0;
    const protectedAt = (x, y, scale) => {
      const dx = (x - w * .5) / (w * .13 * scale);
      const dy = (y - h * .42) / (h * .18 * scale);
      return dx * dx + dy * dy < 1;
    };
    const isBackground = (idx, pass) => {
      const x = idx % w, y = (idx / w) | 0;
      const p = idx * 4;
      if (data[p + 3] < 128) return true;
      if (pass === 1 && protectedAt(x, y, 1)) return false;
      const c = [data[p], data[p + 1], data[p + 2]];
      const d = Math.sqrt(Math.min(...active.map(b => (c[0] - b[0]) ** 2 + (c[1] - b[1]) ** 2 + (c[2] - b[2]) ** 2)));
      return d < tol;
    };
    const flood = pass => {
      bg.fill(0); head = 0; tail = 0;
      const add = idx => {
        if (!bg[idx] && isBackground(idx, pass)) { bg[idx] = 1; queue[tail++] = idx; }
      };
      for (let x = 0; x < w; x++) { add(x); add((h - 1) * w + x); }
      for (let y = 1; y < h - 1; y++) { add(y * w); add(y * w + w - 1); }
      while (head < tail) {
        const i = queue[head++], x = i % w, y = (i / w) | 0;
        if (x > 0) add(i - 1);
        if (x + 1 < w) add(i + 1);
        if (y > 0) add(i - w);
        if (y + 1 < h) add(i + w);
      }
    };
    flood(1);
    let subjectCount = w * h - tail;
    if (subjectCount < w * h * .05 || subjectCount > w * h * .92) {
      flood(0);
      subjectCount = w * h - tail;
    }
    const subject = new Uint8Array(w * h);
    for (let i = 0; i < subject.length; i++) subject[i] = bg[i] ? 0 : 1;
    // Keep only the largest connected foreground component.
    const seen = new Uint8Array(w * h), work = new Int32Array(w * h);
    let best = [];
    for (let i = 0; i < subject.length; i++) {
      if (!subject[i] || seen[i]) continue;
      let n = 0, qh = 0, qt = 0;
      work[qt++] = i; seen[i] = 1;
      while (qh < qt) {
        const j = work[qh++]; n++;
        const x = j % w, y = (j / w) | 0;
        const neighbors = [x ? j - 1 : -1, x + 1 < w ? j + 1 : -1, y ? j - w : -1, y + 1 < h ? j + w : -1];
        for (const k of neighbors) if (k >= 0 && subject[k] && !seen[k]) { seen[k] = 1; work[qt++] = k; }
      }
      if (n > best.length) best = Array.from(work.subarray(0, qt));
    }
    const largest = new Uint8Array(w * h);
    for (const i of best) largest[i] = 1;
    const ratio = best.length / (w * h);
    if (ratio < .05 || ratio > .92) return { mask: subject, fallback: true };
    return { mask: largest, fallback: false };
  }

  function findFace(photo, mask) {
    const { w, h, data } = photo;
    const skin = new Uint8Array(w * h);
    const skinYs = [];
    let grayTotal = 0, grayN = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, p = i * 4;
      if (!mask[i]) continue;
      const r = data[p], g = data[p + 1], b = data[p + 2];
      grayTotal += Math.max(r, g, b) - Math.min(r, g, b); grayN++;
      const Y = .299 * r + .587 * g + .114 * b;
      const Cb = 128 - .1687 * r - .3313 * g + .5 * b;
      const Cr = 128 + .5 * r - .4187 * g - .0813 * b;
      if (Y > 30 && Cr > 136 && Cr < 178 && Cb > 80 && Cb < 132 && r > b) {
        skin[i] = 1; skinYs.push(Y);
      }
    }
    const gray = grayN ? grayTotal / grayN < 16 : false;
    if (skinYs.length > 10 && !gray) {
      const sorted = skinYs.slice().sort((a, b) => a - b);
      const cutoff = sorted[Math.floor(sorted.length * .9)] * .55;
      for (let i = 0; i < skin.length; i++) {
        const p = i * 4, Y = .299 * data[p] + .587 * data[p + 1] + .114 * data[p + 2];
        if (Y < cutoff) skin[i] = 0;
      }
    } else {
      const vals = [];
      for (let y = 0; y < h * .7; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x, p = i * 4;
        if (mask[i]) vals.push(.299 * data[p] + .587 * data[p + 1] + .114 * data[p + 2]);
      }
      vals.sort((a, b) => a - b);
      const cutoff = vals[Math.floor(vals.length * .62)] || 0;
      skin.fill(0);
      for (let y = 0; y < h * .7; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x, p = i * 4;
        if (mask[i] && .299 * data[p] + .587 * data[p + 1] + .114 * data[p + 2] >= cutoff) skin[i] = 1;
      }
    }
    const seen = new Uint8Array(w * h), queue = new Int32Array(w * h);
    let best = null, bestScore = -1;
    for (let i = 0; i < skin.length; i++) {
      if (!skin[i] || seen[i]) continue;
      let head = 0, tail = 0, minX = w, maxX = 0, minY = h, maxY = 0, edge = false;
      queue[tail++] = i; seen[i] = 1;
      while (head < tail) {
        const j = queue[head++], x = j % w, y = (j / w) | 0;
        minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
        if (!x || !y || x === w - 1 || y === h - 1) edge = true;
        const ns = [x ? j - 1 : -1, x + 1 < w ? j + 1 : -1, y ? j - w : -1, y + 1 < h ? j + w : -1];
        for (const k of ns) if (k >= 0 && skin[k] && !seen[k]) { seen[k] = 1; queue[tail++] = k; }
      }
      if (tail < Math.max(30, w * h * .0004)) continue;
      const bw = maxX - minX + 1, bh = maxY - minY + 1, aspect = bh / Math.max(1, bw);
      const fill = tail / (bw * bh);
      const shape = (aspect >= .7 && aspect <= 3 ? 1 : .35) * (fill > .4 ? 1 : fill > .25 ? .6 : .3);
      const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
      const centrality = Math.max(.1, 1 - Math.abs(cx - w / 2) / w);
      const topness = Math.max(.1, 1 - minY / h * .75);
      const score = Math.sqrt(tail) * shape * (edge ? .12 : 1) * (tail > w * h * .25 ? .1 : 1) * centrality * topness;
      if (score > bestScore) { bestScore = score; best = { minX, maxX, minY, maxY, cx, cy, pixels: tail }; }
    }
    if (!best) {
      const bounds = boundsOf(mask, w, h);
      const fw = Math.max(22, (bounds.maxX - bounds.minX) * .42);
      const fh = fw * 1.32;
      return { x: clamp((bounds.minX + bounds.maxX) / 2, 0, w), y: clamp(bounds.minY + (bounds.maxY - bounds.minY) * .2, 0, h), w: fw, h: fh, skin, fallback: true };
    }
    const widths = [];
    const cutY = best.minY + Math.max(1, (best.maxY - best.minY + 1) * .45);
    for (let y = best.minY; y <= cutY; y++) {
      let min = w, max = -1;
      for (let x = best.minX; x <= best.maxX; x++) if (skin[y * w + x]) { min = Math.min(min, x); max = Math.max(max, x); }
      if (max >= min) widths.push(max - min + 1);
    }
    widths.sort((a, b) => a - b);
    const fw = Math.max(14, widths[Math.floor(widths.length * .7)] || best.maxX - best.minX + 1);
    const fh = fw * 1.32;
    return { x: best.cx, y: best.minY + fw * .08 + fh / 2, w: fw, h: fh, skin, fallback: false };
  }

  function boundsOf(mask, w, h) {
    let minX = w, maxX = 0, minY = h, maxY = 0;
    for (let i = 0; i < mask.length; i++) if (mask[i]) {
      const x = i % w, y = (i / w) | 0;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    if (minX === w) return { minX: w * .2, maxX: w * .8, minY: h * .08, maxY: h * .95 };
    return { minX, maxX, minY, maxY };
  }

  function makeSoftPortraitMask(photo, face) {
    const { w, h, data } = photo;
    const mask = new Uint8Array(w * h);
    const centerY = face.y + face.h * .82;
    const radiusX = Math.max(face.w * 1.8, w * .12);
    const radiusY = Math.max(face.h * 1.55, h * .12);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const distance = Math.sqrt(((x - face.x) / radiusX) ** 2 + ((y - centerY) / radiusY) ** 2);
      const alphaIndex = (y * w + x) * 4 + 3;
      if (distance >= 1) {
        data[alphaIndex] = 0;
        continue;
      }
      const edge = clamp((1 - distance) / .12, 0, 1);
      const coverage = edge * edge * (3 - 2 * edge);
      data[alphaIndex] = Math.round(data[alphaIndex] * coverage);
      if (data[alphaIndex] > 12) mask[y * w + x] = 1;
    }
    return { mask, fallback: true };
  }

  function preparePortrait(image, metadata = {}) {
    const fullImage = metadata.fullImage === true;
    let photo = sampleImage(image);
    let separated;
    if (fullImage || metadata.segmentationApplied || metadata.removeBackground === false) {
      const mask = new Uint8Array(photo.w * photo.h);
      for (let i = 0; i < mask.length; i++) mask[i] = photo.data[i * 4 + 3] > 12 ? 1 : 0;
      separated = { mask, fallback: false };
    } else {
      separated = removeBackground(photo);
      for (let i = 0; i < separated.mask.length; i++) {
        if (photo.data[i * 4 + 3] <= 12) separated.mask[i] = 0;
      }
    }
    let face = findFace(photo, separated.mask);
    if (metadata.faceBounds) {
      const box = metadata.faceBounds;
      face = {
        x: box.x + box.width / 2,
        y: box.y + box.height / 2,
        w: Math.max(12, box.width),
        h: Math.max(16, box.height),
        skin: face.skin,
        fallback: false
      };
    }
    if (!fullImage && !metadata.faceBounds && face.w < photo.w * .26 && face.h < photo.h * .24) {
      const cropW = Math.min(photo.w, face.w * 3.6);
      const cropH = Math.min(photo.h, face.h * 3.3);
      const sx = clamp(face.x - cropW / 2, 0, photo.w - cropW);
      const sy = clamp(face.y - face.h * .75, 0, photo.h - cropH);
      const cropped = document.createElement("canvas");
      cropped.width = 360;
      cropped.height = Math.max(1, Math.round(360 * cropH / cropW));
      const cctx = cropped.getContext("2d", { willReadFrequently: true });
      cctx.drawImage(photo.canvas, sx, sy, cropW, cropH, 0, 0, cropped.width, cropped.height);
      photo = { canvas: cropped, ctx: cctx, w: cropped.width, h: cropped.height, data: cctx.getImageData(0, 0, cropped.width, cropped.height).data };
      separated = removeBackground(photo);
      face = findFace(photo, separated.mask);
    }
    if (separated.fallback && !fullImage) separated = makeSoftPortraitMask(photo, face);
    const bounds = boundsOf(separated.mask, photo.w, photo.h);
    const mask = separated.mask;
    const { data } = photo, w = photo.w, h = photo.h;
    const fx0 = Math.floor(face.x - face.w * .25), fx1 = Math.ceil(face.x + face.w * .25);
    const fy0 = Math.floor(face.y - face.h * .25), fy1 = Math.ceil(face.y + face.h * .25);
    const skinMap = face.skin;
    let skinCount = 0;
    for (let i = 0; i < mask.length; i++) if (mask[i] && (skinMap[i] || (i % w - face.x) ** 2 / (face.w * .53) ** 2 + ((i / w | 0) - face.y) ** 2 / (face.h * .53) ** 2 < 1)) skinCount++;
    // Stretch subject exposure so both dim and bright photos produce visible points.
    const luminance = [];
    for (let i = 0; i < mask.length; i++) if (mask[i]) {
      const p = i * 4;
      luminance.push(.299 * data[p] + .587 * data[p + 1] + .114 * data[p + 2]);
    }
    luminance.sort((a, b) => a - b);
    const low = luminance[Math.floor(luminance.length * .02)] || 0;
    const high = luminance[Math.floor(luminance.length * .985)] || 255;
    const faceBrightness = luminance[Math.floor(luminance.length * .6)] || 120;
    const gamma = Math.log(.66) / Math.log(Math.max(.05, (faceBrightness - low) / Math.max(1, high - low)));
    const blurred = document.createElement("canvas");
    blurred.width = w; blurred.height = h;
    const blurContext = blurred.getContext("2d", { willReadFrequently: true });
    blurContext.filter = "blur(0.35px)";
    blurContext.drawImage(photo.canvas, 0, 0);
    const softened = blurContext.getImageData(0, 0, w, h).data;
    const enhanced = photo.ctx.createImageData(w, h);
    for (let i = 0; i < mask.length; i++) {
      const p = i * 4;
      if (!mask[i]) { enhanced.data[p + 3] = 0; continue; }
      const old = .299 * data[p] + .587 * data[p + 1] + .114 * data[p + 2];
      const normalized = clamp((old - low) / Math.max(1, high - low), 0, 1);
      const next = Math.pow(normalized, gamma) * 255;
      const ratio = next / Math.max(1, old);
      const sharpenAmount = old < 50 ? -.08 : .16;
      for (let channel = 0; channel < 3; channel++) {
        const detail = data[p + channel] - softened[p + channel];
        enhanced.data[p + channel] = clamp((data[p + channel] + detail * sharpenAmount) * ratio, 0, 255);
      }
      enhanced.data[p + 3] = data[p + 3];
    }
    const enhancedCanvas = document.createElement("canvas");
    enhancedCanvas.width = w; enhancedCanvas.height = h;
    enhancedCanvas.getContext("2d").putImageData(enhanced, 0, 0);
    let faceColor = [0, 0, 0], faceL = 0, faceSamples = 0;
    for (let y = Math.max(0, fy0); y < Math.min(h, fy1); y++) for (let x = Math.max(0, fx0); x < Math.min(w, fx1); x++) {
      const i = y * w + x, p = i * 4;
      if (!mask[i]) continue;
      faceColor[0] += enhanced.data[p];
      faceColor[1] += enhanced.data[p + 1];
      faceColor[2] += enhanced.data[p + 2];
      faceL += (.299 * enhanced.data[p] + .587 * enhanced.data[p + 1] + .114 * enhanced.data[p + 2]) / 255;
      faceSamples++;
    }
    if (faceSamples) {
      faceColor = faceColor.map(channel => channel / faceSamples);
      faceL = Math.max(.3, faceL / faceSamples);
    } else {
      faceColor = [180, 145, 125];
      faceL = .3;
    }
    return {
      imageCanvas: enhancedCanvas, rgba: enhanced.data, w, h, mask, skinMap, bounds, face, faceColor,
      faceL: Math.max(.3, faceL), skinArea: Math.max(skinCount, w * h * .08),
      featurePoints: metadata.featurePoints || [], density: metadata.density || 2400,
      backgroundFallback: separated.fallback,
      fullImage
    };
  }

  function glyphs() {
    const g = {
      A: [[[0,6],[2,0],[4,6]], [[.7,4],[3.3,4]]],
      B: [[[0,6],[0,0],[3,0],[4,1],[4,2],[3,3],[0,3]], [[3,3],[4,4],[4,5],[3,6],[0,6]]],
      C: [[[4,1],[3,0],[1,0],[0,1],[0,5],[1,6],[3,6],[4,5]]],
      D: [[[0,0],[0,6],[2.5,6],[4,4.5],[4,1.5],[2.5,0],[0,0]]],
      E: [[[4,0],[0,0],[0,6],[4,6]], [[0,3],[3,3]]], F: [[[4,0],[0,0],[0,6]], [[0,3],[3,3]]],
      G: [[[4,1],[3,0],[1,0],[0,1],[0,5],[1,6],[3,6],[4,5],[4,3.5],[2.5,3.5]]],
      H: [[[0,0],[0,6]], [[4,0],[4,6]], [[0,3],[4,3]]],
      I: [[[1,0],[3,0]], [[2,0],[2,6]], [[1,6],[3,6]]],
      J: [[[4,0],[4,5],[3,6],[1,6],[0,5]]],
      K: [[[0,0],[0,6]], [[4,0],[0,3.5]], [[1.3,2.6],[4,6]]], L: [[[0,0],[0,6],[4,6]]],
      M: [[[0,6],[0,0],[2,3],[4,0],[4,6]]], N: [[[0,6],[0,0],[4,6],[4,0]]],
      O: [[[1,0],[3,0],[4,1],[4,5],[3,6],[1,6],[0,5],[0,1],[1,0]]],
      P: [[[0,6],[0,0],[3,0],[4,1],[4,2],[3,3],[0,3]]],
      Q: [[[1,0],[3,0],[4,1],[4,5],[3,6],[1,6],[0,5],[0,1],[1,0]], [[2.5,4.5],[4,6]]],
      R: [[[0,6],[0,0],[3,0],[4,1],[4,2],[3,3],[0,3]], [[2,3],[4,6]]],
      S: [[[4,1],[3,0],[1,0],[0,1],[0,2],[1,3],[3,3],[4,4],[4,5],[3,6],[1,6],[0,5]]],
      T: [[[0,0],[4,0]], [[2,0],[2,6]]], U: [[[0,0],[0,5],[1,6],[3,6],[4,5],[4,0]]],
      V: [[[0,0],[2,6],[4,0]]], W: [[[0,0],[1,6],[2,3],[3,6],[4,0]]],
      X: [[[0,0],[4,6]], [[4,0],[0,6]]], Y: [[[0,0],[2,3],[4,0]], [[2,3],[2,6]]],
      Z: [[[0,0],[4,0],[0,6],[4,6]]],
      "0": [[[1,0],[3,0],[4,1],[4,5],[3,6],[1,6],[0,5],[0,1],[1,0]]],
      "1": [[[1,1],[2,0],[2,6]], [[1,6],[3,6]]],
      "2": [[[0,1],[1,0],[3,0],[4,1],[4,2],[0,6],[4,6]]],
      "3": [[[0,1],[1,0],[3,0],[4,1],[4,2],[3,3],[1.5,3]], [[3,3],[4,4],[4,5],[3,6],[1,6],[0,5]]],
      "4": [[[3,6],[3,0],[0,4],[4,4]]],
      "5": [[[4,0],[0,0],[0,3],[3,3],[4,4],[4,5],[3,6],[0,6]]],
      "6": [[[4,.5],[3,0],[1,0],[0,1],[0,5],[1,6],[3,6],[4,5],[4,4],[3,3],[0,3]]],
      "7": [[[0,0],[4,0],[1.5,6]]],
      "8": [[[1,3],[0,2],[0,1],[1,0],[3,0],[4,1],[4,2],[3,3],[1,3],[0,4],[0,5],[1,6],[3,6],[4,5],[4,4],[3,3]]],
      "9": [[[4,3],[1,3],[0,2],[0,1],[1,0],[3,0],[4,1],[4,5],[3,6],[1,6]]],
      "-": [[[1,3],[3,3]]], "!": [[[2,0],[2,4.2]], [[2,6],[2,6]]],
      ".": [[[2,6],[2,6]]], "♥": [[[2,6],[0,3],[0,1],[1,0],[2,1],[3,0],[4,1],[4,3],[2,6]]]
    };
    return g;
  }
  const FONT = glyphs();

  function makeNameTargets(text, textH, cx, y) {
    if (!text) return [];
    const unit = textH / 6, advance = 5.6 * unit;
    const scale = Math.min(1, width * .82 / Math.max(1, text.length * advance));
    const step = .78 * unit * scale;
    const scaledUnit = unit * scale;
    const total = text.length * 5.6 * scaledUnit - .6 * scaledUnit;
    let x0 = cx - total / 2;
    const pts = [];
    for (let ci = 0; ci < text.length; ci++) {
      const strokes = FONT[text[ci]] || [];
      for (const stroke of strokes) {
        let length = 0;
        for (let i = 1; i < stroke.length; i++) length += Math.hypot(stroke[i][0] - stroke[i - 1][0], stroke[i][1] - stroke[i - 1][1]) * scaledUnit;
        const count = Math.max(1, Math.floor(length / step));
        let traveled = 0, seg = 1, prev = null;
        for (let n = 0; n <= count; n++) {
          const d = Math.min(length, n * step);
          while (seg < stroke.length - 1) {
            const segLen = Math.hypot(stroke[seg][0] - stroke[seg - 1][0], stroke[seg][1] - stroke[seg - 1][1]) * scaledUnit;
            if (traveled + segLen >= d) break;
            traveled += segLen; seg++;
          }
          const a = stroke[seg - 1], b = stroke[seg];
          const segLen = Math.max(.001, Math.hypot(b[0] - a[0], b[1] - a[1]) * scaledUnit);
          const f = clamp((d - traveled) / segLen, 0, 1);
          const point = [x0 + (ci * 5.6 + mix(a[0], b[0], f)) * scaledUnit, y + mix(a[1], b[1], f) * scaledUnit];
          if (!prev || Math.hypot(point[0] - prev[0], point[1] - prev[1]) > step * .7) pts.push(point);
          prev = point;
        }
      }
    }
    return pts;
  }

  function patchColor(photo, x, y, rad, isLine) {
    const { w, h, rgba: data } = photo;
    let r = 0, g = 0, b = 0, n = 0;
    for (let yy = Math.max(0, Math.floor(y - rad)); yy <= Math.min(h - 1, Math.ceil(y + rad)); yy++) {
      for (let xx = Math.max(0, Math.floor(x - rad)); xx <= Math.min(w - 1, Math.ceil(x + rad)); xx++) {
        if ((xx - x) ** 2 + (yy - y) ** 2 > rad * rad) continue;
        const i = (yy * w + xx) * 4;
        r += data[i]; g += data[i + 1]; b += data[i + 2]; n++;
      }
    }
    if (!n) return [255, 255, 255];
    r /= n; g /= n; b /= n;
    if (isLine) return [r * .62 + 76.5, g * .62 + 76.5, b * .62 + 76.5];
    let c = [r * 1.35 + 30, g * 1.35 + 20, b * 1.35 + 25];
    const mean = (c[0] + c[1] + c[2]) / 3;
    c = c.map(v => Math.max(0, mean + (v - mean) * 1.45));
    const max = Math.max(...c, 1);
    return c.map(v => v * 255 / max * .92);
  }

  function buildDrones() {
    if (!portrait) return;
    const p = portrait, { w, h, bounds, face, fullImage } = p;
    const textH = name ? Math.min(height * .06, width * .1) : 0;
    const gap = name ? height * .02 : 0;
    const room = horizon - height * (width > height ? .14 : .11);
    const scale = Math.min(width * .9 / w, (room - textH - gap) / h);
    const pw = w * scale, ph = h * scale;
    const spare = room - ph - gap - textH;
    const top = fullImage
      ? Math.max(height * .025, (room - ph - gap - textH) / 2)
      : width > height ? spare - height * .04 : spare * .45;
    const x0 = (width - pw) / 2;
    const y0 = Math.max(height * .025, top);
    p.layout = { x: x0, y: y0, w: pw, h: ph, scale, nameY: y0 + ph + gap, textH, cx: width / 2, blockH: ph + gap + textH };

    const pixels = p.rgba;
    const skinCount = Math.max(1, fullImage ? w * h : p.skinArea);
    const sp = Math.max(3, Math.sqrt(skinCount * scale * scale / (p.density * .62 * clamp(pw / 900, .6, 1))));
    const step = sp / scale, rad = Math.max(1, Math.round(step * .4));
    const list = [], occupancy = new Map(), cell = sp * .62;
    const featurePoints = p.featurePoints || [];
    const featureCellSize = Math.max(2, step * 2.7);
    const featureBuckets = new Map();
    for (const point of featurePoints) {
      const key = `${Math.floor(point.x / featureCellSize)},${Math.floor(point.y / featureCellSize)}`;
      if (!featureBuckets.has(key)) featureBuckets.set(key, []);
      featureBuckets.get(key).push(point);
    }
    const featureAt = (x, y) => {
      const maxDistance = step * 1.35;
      const gx = Math.floor(x / featureCellSize), gy = Math.floor(y / featureCellSize);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const bucket = featureBuckets.get(`${gx + dx},${gy + dy}`);
        if (!bucket) continue;
        for (const point of bucket) {
          if ((point.x - x) ** 2 + (point.y - y) ** 2 < maxDistance * maxDistance) return point.kind;
        }
      }
      return "";
    };
    const occupied = (sx, sy, minDist) => {
      const gx = Math.floor(sx / cell), gy = Math.floor(sy / cell);
      for (let yy = gy - 2; yy <= gy + 2; yy++) for (let xx = gx - 2; xx <= gx + 2; xx++) {
        const bucket = occupancy.get(`${xx},${yy}`);
        if (bucket) for (const d of bucket) if (Math.hypot(d.x - sx, d.y - sy) < minDist) return true;
      }
      return false;
    };
    const add = (ix, iy, type, color, faceDot, featureKind = "") => {
      const sx = x0 + ix * scale, sy = y0 + iy * scale;
      const spacing = featureKind ? .48 * sp : type === "edge" ? .92 * sp : type === "line" ? .98 * sp : type === "fill" ? .62 * sp : .7 * sp;
      if (occupied(sx, sy, spacing)) return;
      let eye = false;
      if (faceDot && type === "fill" && iy >= face.y + face.h * .12 && iy <= face.y + face.h * .5) {
        let dark = 0, light = 0, samples = 0;
        for (let py = Math.max(0, Math.floor(iy - rad)); py <= Math.min(h - 1, Math.ceil(iy + rad)); py++) {
          for (let px = Math.max(0, Math.floor(ix - rad)); px <= Math.min(w - 1, Math.ceil(ix + rad)); px++) {
            if ((px - ix) ** 2 + (py - iy) ** 2 > rad * rad) continue;
            const at = (py * w + px) * 4;
            const l = (.299 * pixels[at] + .587 * pixels[at + 1] + .114 * pixels[at + 2]) / 255;
            if (l < p.faceL * .38) dark++;
            if (l > p.faceL * .8) light++;
            samples++;
          }
        }
        eye = samples > 0 && dark > 0 && light > 0;
      }
      const d = { x: sx, y: sy, ix, iy, color, type, face: !!faceDot, eye, feature: featureKind, launch: [0, 0], globe: [0, 0], phase: Math.random() * .22 };
      list.push(d);
      const key = `${Math.floor(sx / cell)},${Math.floor(sy / cell)}`;
      if (!occupancy.has(key)) occupancy.set(key, []);
      occupancy.get(key).push(d);
    };
    const faceInside = (ix, iy) => {
      const dx = (ix - face.x) / (face.w * .53), dy = (iy - face.y) / (face.h * .53);
      return dx * dx + dy * dy <= 1;
    };
    const isSubject = (x, y) => {
      if (x < 0 || y < 0 || x >= w || y >= h || !p.mask[Math.floor(y) * w + Math.floor(x)]) return false;
      if (fullImage) return true;
      const dx = (x - face.x) / (w / 2);
      return y < h * .985 - h * .06 * dx * dx;
    };

    // Trace the actual silhouette by sampling subject pixels with a background neighbor.
    const edgeCandidates = [];
    for (let y = Math.max(0, bounds.minY); y <= Math.min(h - 1, bounds.maxY); y += Math.max(1, step * .55)) {
      for (let x = Math.max(0, bounds.minX); x <= Math.min(w - 1, bounds.maxX); x += Math.max(1, step * .55)) {
        if (!isSubject(x, y)) continue;
        const edge = !isSubject(x - step, y) || !isSubject(x + step, y) || !isSubject(x, y - step) || !isSubject(x, y + step);
        if (edge) edgeCandidates.push([x, y]);
      }
    }
    const edgeStride = Math.max(1, Math.floor(sp / Math.max(1, step * .55)));
    for (let i = 0; i < edgeCandidates.length; i += edgeStride) {
      const [x, y] = edgeCandidates[i], color = patchColor(p, x - Math.sign(x - face.x) * rad * 2.2, y - Math.sign(y - face.y) * rad * 2.2, rad, false);
      add(x, y, "edge", color, faceInside(x, y));
    }
    // An even hex fill keeps facial detail crisp while allowing gaps in darker features.
    const rowStep = step * .866;
    for (let row = 0, y = bounds.minY; y <= bounds.maxY; row++, y += rowStep) {
      for (let x = bounds.minX + (row % 2) * step / 2; x <= bounds.maxX; x += step) {
        if (!isSubject(x, y)) continue;
        const ix = Math.floor(x), iy = Math.floor(y), idx = iy * w + ix;
        const insideFace = faceInside(x, y);
        const featureKind = featureAt(x, y);
        if (!fullImage && !insideFace && !p.skinMap[idx] && !featureKind) continue;
        const px = idx * 4, L = (.299 * pixels[px] + .587 * pixels[px + 1] + .114 * pixels[px + 2]) / 255;
        if (!fullImage && insideFace && L < p.faceL * .6) continue;
        const color = patchColor(p, x, y, rad, false).map(v => v * Math.min(1, .5 + .7 * L ** .9));
        add(x, y, "fill", color, insideFace, featureKind);
      }
    }
    const featureOffsets = [[-.45, 0], [.45, 0], [0, -.45], [0, .45]];
    for (const point of featurePoints) {
      for (const [ox, oy] of featureOffsets) {
        const x = point.x + ox * step, y = point.y + oy * step;
        if (!isSubject(x, y)) continue;
        const ix = Math.floor(x), iy = Math.floor(y), idx = iy * w + ix;
        const insideFace = faceInside(x, y);
        const px = idx * 4, L = (.299 * pixels[px] + .587 * pixels[px + 1] + .114 * pixels[px + 2]) / 255;
        if (insideFace && L < p.faceL * .6) continue;
        const color = patchColor(p, x, y, rad, false).map(v => v * Math.min(1, .5 + .7 * L ** .9));
        add(x, y, "fill", color, insideFace, point.kind);
      }
    }
    // Use strong local luminance gradients to describe hair and clothing as linework.
    const gradients = [];
    for (let y = bounds.minY + 1; y < bounds.maxY - 1; y += Math.max(1, step * .7)) {
      for (let x = bounds.minX + 1; x < bounds.maxX - 1; x += Math.max(1, step * .7)) {
        const ix = Math.floor(x), iy = Math.floor(y), idx = iy * w + ix;
        if (!isSubject(x, y) || p.skinMap[idx] || faceInside(x, y)) continue;
        const lum = (xx, yy) => {
          const q = (yy * w + xx) * 4;
          return .299 * pixels[q] + .587 * pixels[q + 1] + .114 * pixels[q + 2];
        };
        const gx = lum(ix + 1, iy) - lum(ix - 1, iy), gy = lum(ix, iy + 1) - lum(ix, iy - 1);
        gradients.push([Math.hypot(gx, gy), x, y]);
      }
    }
    gradients.sort((a, b) => b[0] - a[0]);
    const lineLimit = gradients[Math.floor(gradients.length * .38)]?.[0] || Infinity;
    for (const [strength, x, y] of gradients) {
      if (strength < lineLimit) break;
      add(x, y, "line", patchColor(p, x, y, rad, true), false);
    }

    const namePoints = makeNameTargets(name, textH, width / 2, p.layout.nameY);
    for (const [x, y] of namePoints) {
      list.push({ x, y, ix: null, iy: null, color: [255, 196, 140], type: "name", face: false, feature: "", phase: Math.random() * .22 });
    }
    const importance = drone => drone.feature ? 5 : drone.face ? 4 : drone.type === "edge" ? 3 : drone.type === "name" ? 2 : drone.type === "fill" ? 1 : 0;
    list.sort((a, b) => importance(b) - importance(a));
    if (list.length > p.density) list.length = p.density;
    p.droneSpacing = sp;
    p.droneRadius = Math.max(1.4, sp * .2);
    const count = list.length;
    const cols = Math.max(1, Math.ceil(count / 10));
    const sortedX = list.map((d, i) => ({ d, i })).sort((a, b) => a.d.x - b.d.x);
    sortedX.forEach(({ d }, i) => {
      const col = i % cols, row = Math.floor(i / cols);
      d.launch = [width * (.06 + col / Math.max(1, cols - 1) * .88), height * .975 + row * height * .0016];
    });
    // Assign points on a Fibonacci sphere by pairing bands in the same portrait order.
    const points = [];
    for (let i = 0; i < count; i++) {
      const yy = 1 - 2 * (i + .5) / count;
      const r = Math.sqrt(Math.max(0, 1 - yy * yy));
      const theta = Math.PI * (3 - Math.sqrt(5)) * i;
      points.push({ x: Math.cos(theta) * r, y: yy, z: Math.sin(theta) * r });
    }
    const targetOrder = list.map((d, i) => ({ d, i })).sort((a, b) => a.d.y - b.d.y);
    const pointOrder = points.map((p, i) => ({ p, i })).sort((a, b) => a.p.y - b.p.y);
    const bands = Math.max(1, Math.round(Math.sqrt(count) / 1.4));
    const bandSize = Math.ceil(count / bands);
    for (let bi = 0; bi < bands; bi++) {
      const ts = targetOrder.slice(bi * bandSize, (bi + 1) * bandSize).sort((a, b) => a.d.x - b.d.x);
      const ps = pointOrder.slice(bi * bandSize, (bi + 1) * bandSize).sort((a, b) => a.p.x - b.p.x);
      for (let i = 0; i < ts.length; i++) {
        const d = ts[i].d, spoint = ps[Math.min(i, ps.length - 1)]?.p || { x: 0, y: 0, z: 0 };
        d.sphere = spoint;
      }
    }
    drones = list;
  }

  async function loadPhoto(src) {
    const image = new Image();
    image.onload = () => {
      try {
        const previous = { portrait, drones, photoReady };
        window.PortraitEditor.open(image, {
          onGenerate: async options => {
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            portrait = preparePortrait(options.canvas, options);
            options.backgroundFallback = portrait.backgroundFallback;
            photoReady = true;
            buildDrones();
            frameBudget = deviceFrameBudget();
          },
          drawDronePreview: drawEditorDronePreview,
          onStart: () => {
            welcome.classList.add("is-hidden");
            startTime = performance.now();
            showTimeOffset = 0;
            fireworks = [];
          },
          onCancel: () => {
            portrait = previous.portrait;
            drones = previous.drones;
            photoReady = previous.photoReady;
          }
        });
      } catch (error) {
        console.error("Could not process this photo:", error);
        window.alert("This photo could not be processed. Please choose another image.");
      }
    };
    image.onerror = () => {
      console.error("Could not load the selected photo.");
      window.alert("That image could not be opened. Please choose a different photo.");
    };
    if (/^https?:/i.test(src)) image.crossOrigin = "anonymous";
    image.src = src;
  }

  function portraitPosition(d, t) {
    const p = d.sphere || { x: 0, y: 0, z: 0 };
    const angle = TAU * (smooth((t - 1.5) / 6.5) + smooth((t - 19.6) / 6.5));
    const rx = p.x * Math.cos(angle) - p.z * Math.sin(angle);
    const rz = p.x * Math.sin(angle) + p.z * Math.cos(angle);
    const perspective = 1 / (1.6 - rz * .5);
    const block = portrait.layout;
    const radius = .4 * Math.min(block.w, block.blockH);
    return [block.cx + rx * radius * 1.25 * perspective, block.y + block.blockH * .47 + p.y * radius * 1.25 * perspective];
  }

  function dronePosition(d, t) {
    if (d.type === "name") {
      const inPortrait = smooth((t - 4.8 - d.phase) / (8.3 - 4.8));
      const toGlobe = smooth((t - 19.3 - d.phase) / (22.8 - 19.3));
      const toLaunch = smooth((t - 22.8 - d.phase) / (26.2 - 22.8));
      const gp = portraitPosition(d, t);
      if (t < 1.2) return d.launch;
      if (t < 4.8) return [mix(d.launch[0], gp[0], smooth((t - 1.2) / 3.6)), mix(d.launch[1], gp[1], smooth((t - 1.2) / 3.6))];
      if (t < 8.3) return [mix(gp[0], d.x, inPortrait), mix(gp[1], d.y, inPortrait)];
      if (t < 19.3) return [d.x, d.y];
      if (t < 22.8) return [mix(d.x, gp[0], toGlobe), mix(d.y, gp[1], toGlobe)];
      return [mix(gp[0], d.launch[0], toLaunch), mix(gp[1], d.launch[1], toLaunch)];
    }
    const globe = portraitPosition(d, t);
    let x, y;
    if (t < 1.2) return d.launch;
    if (t < 4.8) {
      const q = smooth((t - 1.2 - d.phase) / (4.8 - 1.2));
      return [mix(d.launch[0], globe[0], q), mix(d.launch[1], globe[1], q)];
    }
    if (t < 8.3) {
      const q = smooth((t - 4.8 - d.phase) / (8.3 - 4.8));
      return [mix(globe[0], d.x, q), mix(globe[1], d.y, q)];
    }
    if (t < 19.3) {
      x = d.x; y = d.y;
      const block = portrait.layout;
      const breathing = 1 + .007 * Math.sin(TAU * t / 4.8);
      const bottomX = block.cx, bottomY = block.y + block.h;
      x = bottomX + (x - bottomX) * breathing;
      y = bottomY - height * .003 + (y - bottomY) * breathing;
      if (!d.face && d.type === "line") {
        const w = clamp((d.iy - portrait.bounds.minY) / Math.max(1, portrait.bounds.maxY - portrait.bounds.minY), 0, 1);
        const outside = Math.max(0, Math.sqrt(((d.ix - portrait.face.x) / portrait.face.w) ** 2 + ((d.iy - portrait.face.y) / portrait.face.h) ** 2) - 1);
        const sway = w * smooth(outside) * .22;
        x += sway * (3.4 * Math.sin(1.1 * t - d.iy * .011) + Math.sin(2.3 * t + d.iy * .03));
        y += sway * .6 * Math.sin(1.1 * t - d.iy * .011 + 1.3);
      }
      return [x, y];
    }
    if (t < 22.8) {
      const q = smooth((t - 19.3 - d.phase) / 3.5);
      return [mix(d.x, globe[0], q), mix(d.y, globe[1], q)];
    }
    const q = smooth((t - 22.8 - d.phase) / 3.4);
    return [mix(globe[0], d.launch[0], q), mix(globe[1], d.launch[1], q)];
  }

  function droneAlpha(d, t) {
    if (t < 1.2) return .5 * smooth((t - d.phase * 2.5) / .5);
    if (t < 4.8) return .5 + .5 * smooth((t - 1.2) / 3.6);
    if (t > 22.8 && t < 26) return 1 - .5 * smooth((t - 22.8) / 3.2);
    if (t >= 26) return .5 * (1 - smooth((t - 26) / 1));
    if (t >= 8.3 && t < 19.3 && d.iy != null) {
      const { h } = portrait;
      return .12 + .88 * smooth((h * .985 - d.iy) / (h * .2));
    }
    return 1;
  }

  function blinkAmount(t) {
    const cycle = ((t % 15.5) + 15.5) % 15.5;
    for (const start of [1.2, 5.1, 5.45, 9.6, 13.4]) {
      const u = (cycle - start) / .26;
      if (u >= 0 && u <= 1) return Math.pow(Math.sin(Math.PI * u), .7);
    }
    return 0;
  }

  function drawDrone(target, d, x, y, alpha, t) {
    if (alpha <= .005) return;
    const p = portrait;
    const radius = p ? p.droneRadius : 1.4;
    let color = d.color;
    if (d.eye && p) {
      const blink = blinkAmount(t);
      if (blink) color = color.map((v, i) => mix(v, p.faceColor[i], blink));
    }
    target.globalAlpha = alpha;
    target.fillStyle = rgb(color);
    target.beginPath(); target.arc(x, y, radius, 0, TAU); target.fill();
    target.fillStyle = `rgba(255,255,255,.7)`;
    target.beginPath(); target.arc(x, y, radius * .58, 0, TAU); target.fill();
    target.globalAlpha = 1;
  }

  function drawEditorDronePreview(target) {
    const context = target.getContext("2d");
    const previewWidth = target.width, previewHeight = target.height;
    context.clearRect(0, 0, previewWidth, previewHeight);
    context.fillStyle = "#03050b";
    context.fillRect(0, 0, previewWidth, previewHeight);
    if (!portrait || !portrait.layout) return;
    const block = portrait.layout;
    const scale = Math.min(previewWidth * .84 / Math.max(1, block.w), previewHeight * .84 / Math.max(1, block.blockH));
    const left = (previewWidth - block.w * scale) / 2;
    const top = (previewHeight - block.blockH * scale) / 2;
    const dotRadius = Math.max(.85, portrait.droneRadius * scale);
    for (const drone of drones) {
      const x = left + (drone.x - block.x) * scale;
      const y = top + (drone.y - block.y) * scale;
      context.fillStyle = rgb(drone.color);
      context.beginPath();
      context.arc(x, y, dotRadius, 0, TAU);
      context.fill();
      context.fillStyle = "rgba(255,255,255,.62)";
      context.beginPath();
      context.arc(x, y, dotRadius * .48, 0, TAU);
      context.fill();
    }
  }

  function deviceFrameBudget() {
    let budget = 1;
    const cores = navigator.hardwareConcurrency || 8;
    const memory = navigator.deviceMemory || 8;
    if (cores <= 2 || memory <= 2) budget = .42;
    else if (cores <= 4 || memory <= 4) budget = .72;
    return budget;
  }

  function fireworkBurst(x, y, silent, atTime) {
    const hueGroups = [[0, 30], [45, 55], [120, 160], [190, 210], [280, 320], [330, 350]];
    const group = hueGroups[Math.floor(Math.random() * hueGroups.length)];
    const hue = rand(group[0], group[1]);
    const willow = Math.random() < .18;
    const ring = !willow && Math.random() < .3;
    const count = Math.floor(rand(110, 191));
    const sparks = [];
    const baseSpeed = Math.min(width, height) * rand(.2, .32);
    for (let i = 0; i < count; i++) {
      const angle = ring ? TAU * i / count : Math.random() * TAU;
      const speed = ring ? baseSpeed : baseSpeed * rand(.35, 1);
      sparks.push({
        x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
        life: 0, max: willow ? rand(2.6, 3.6) : rand(1.3, 2.2),
        color: willow ? "rgb(255,200,120)" : hsl(hue, 100, 64),
        drag: willow ? 1.6 : 1.1
      });
    }
    const burst = { x, y, sparks, age: 0, born: atTime || 0, flash: .6 };
    if (!silent) fireworks.push(burst);
    if (!silent && soundOn) soundBurst(x / width, willow);
    return burst;
  }

  function drawBurst(target, burst, dt, advance) {
    burst.age += advance;
    const flash = Math.max(0, 1 - burst.age / .6) * .22;
    if (flash > 0) {
      const gradient = target.createRadialGradient(burst.x, burst.y, 0, burst.x, burst.y, Math.min(width, height) * .32);
      gradient.addColorStop(0, `rgba(255,235,195,${flash})`);
      gradient.addColorStop(1, "rgba(255,210,150,0)");
      target.fillStyle = gradient;
      target.fillRect(burst.x - width, burst.y - height, width * 2, height * 2);
    }
    for (const spark of burst.sparks) {
      const previousX = spark.x, previousY = spark.y;
      spark.life += advance;
      spark.vx *= Math.exp(-spark.drag * advance);
      spark.vy = spark.vy * Math.exp(-spark.drag * advance) + height * .09 * advance;
      spark.x += spark.vx * advance; spark.y += spark.vy * advance;
      const fraction = spark.life / spark.max;
      let alpha = Math.pow(Math.max(0, 1 - fraction), 1.5);
      if (fraction > .6) alpha *= .6 + .4 * Math.sin(40 * spark.life);
      if (alpha <= .01) continue;
      target.globalAlpha = alpha;
      target.strokeStyle = spark.color;
      target.lineWidth = 1.8;
      target.lineCap = "round";
      target.beginPath();
      target.moveTo(spark.x - spark.vx * .07, spark.y - spark.vy * .07);
      target.lineTo(spark.x, spark.y);
      target.stroke();
      if (spark.life === advance) { spark.x = previousX + spark.vx * dt; spark.y = previousY + spark.vy * dt; }
    }
    target.globalAlpha = 1;
    burst.sparks = burst.sparks.filter(s => s.life < s.max);
  }

  function pointOutsidePortrait(x, y) {
    if (!portrait) return true;
    const b = portrait.layout, pad = Math.min(width, height) * .1;
    return x < b.x - pad || x > b.x + b.w + pad || y < b.y - pad || y > b.y + b.h + b.textH + pad;
  }

  function launchFirework(now, t) {
    let x = width * rand(.04, .96), y = horizon * rand(.08, .8), tries = 0;
    while (!pointOutsidePortrait(x, y) && tries++ < 30) { x = width * rand(.04, .96); y = horizon * rand(.08, .8); }
    const flight = rand(.9, 1.5);
    const burstX = x, burstY = y;
    const rocket = { x, y: horizon, targetY: y, duration: flight, age: 0, born: now, burstX, burstY };
    fireworks.push({ rocket, age: 0, sparks: null });
    if (soundOn) soundLaunch(x / width, flight);
  }

  function stepFireworks(target, dt, t, now) {
    if (now >= nextFirework) {
      launchFirework(now, t);
      nextFirework = now + (t > 6 && t < 20 ? rand(.3, .8) : rand(.9, 2.2));
      if (t > 6 && t < 20 && Math.random() < .18) nextFirework -= rand(.08, .2);
    }
    const keep = [];
    for (const item of fireworks) {
      if (item.rocket) {
        item.age += dt;
        const q = clamp(item.age / item.rocket.duration, 0, 1);
        const y = horizon + (item.rocket.targetY - horizon) * (1 - (1 - q) ** 2);
        target.strokeStyle = "rgba(255,220,180,.8)";
        target.lineWidth = 1.5;
        target.beginPath(); target.moveTo(item.rocket.x, y + 12); target.lineTo(item.rocket.x, y); target.stroke();
        if (q >= 1) {
          const burst = fireworkBurst(item.rocket.burstX, item.rocket.burstY, false, now);
          drawBurst(target, burst, 0, 0);
          keep.push(burst);
        } else keep.push(item);
      } else {
        drawBurst(target, item, dt, dt);
        if (item.sparks.length) keep.push(item);
      }
    }
    fireworks = keep;
  }

  function drawScene(target, t, now, options = {}) {
    drawBackground(target);
    const elapsed = Math.min(.05, Math.max(0, (now - lastFrame) / 1000));
    if (options.live !== false) stepFireworks(target, elapsed, t, now / 1000);
    if (options.extraBursts) {
      const b = portrait?.layout;
      if (b) {
        for (let i = 0; i < 6; i++) {
          const a = i * TAU / 6;
          const x = b.cx + Math.cos(a) * (b.w * .62 + 36);
          const y = b.y + b.h * .48 + Math.sin(a) * (b.h * .55 + 28);
          const burst = fireworkBurst(x, y, true, 0);
          drawBurst(target, burst, 0, .55);
        }
      }
    }
    if (portrait) {
      for (let i = 0; i < drones.length; i++) {
        if (!options.fullDrones && (i * .61803398875) % 1 >= frameBudget) continue;
        const d = drones[i];
        const [x, y] = dronePosition(d, t);
        drawDrone(target, d, x, y, droneAlpha(d, t), t);
      }
    }
    target.drawImage(skyline, 0, 0, width, height);
  }

  function animate(now) {
    rafId = requestAnimationFrame(animate);
    if (now - lastFrame < 12) return;
    const frameDuration = lastFrame ? now - lastFrame : 16;
    frameAverage += (frameDuration - frameAverage) * .08;
    if (now - qualitySampleAt > 1000) {
      if (frameAverage > 23) frameBudget = Math.max(.3, frameBudget * .88);
      else if (frameAverage < 18) frameBudget = Math.min(deviceFrameBudget(), frameBudget + .04);
      qualitySampleAt = now;
    }
    const t = showTime(now);
    drawScene(ctx, t, now);
    lastFrame = now;
    if (now - lastActivity > 2800) controls.classList.add("is-idle");
  }

  function activity() {
    lastActivity = performance.now();
    controls.classList.remove("is-idle");
  }

  function chooseFile() { fileInput.click(); }
  function setName(value) {
    name = String(value || "").trim().slice(0, 24).toUpperCase();
    localStorage.setItem("drone-show-portrait-name", name);
    nameInput.value = name;
    if (portrait) buildDrones();
  }

  function soundIcon() {
    const button = document.getElementById("sound-button");
    button.classList.toggle("is-muted", !soundOn);
    button.title = soundOn ? "Turn sound off (M)" : "Turn sound on (M)";
    button.setAttribute("aria-label", button.title);
    if (!soundOn) {
      button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z"/></svg>';
    } else {
      button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/></svg>';
    }
  }

  function ensureAudio() {
    if (audio) return audio;
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return null;
    const ac = new AudioContext();
    const master = ac.createGain(); master.gain.value = .7;
    const compressor = ac.createDynamicsCompressor();
    compressor.threshold.value = -16; compressor.ratio.value = 6;
    master.connect(compressor); compressor.connect(ac.destination);
    const buffer = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    audio = { ac, master, buffer };
    return audio;
  }

  function panNode(ac, x) {
    const p = ac.createStereoPanner ? ac.createStereoPanner() : null;
    if (p) { p.pan.value = clamp(x * 2 - 1, -1, 1); return p; }
    return ac.createGain();
  }

  function noiseSound(x, duration, low, high, gainValue) {
    const a = ensureAudio(); if (!a || !soundOn) return;
    const { ac, master, buffer } = a, t = ac.currentTime;
    const src = ac.createBufferSource(); src.buffer = buffer;
    const filter = ac.createBiquadFilter(); filter.type = low ? "bandpass" : "highpass";
    filter.frequency.setValueAtTime(low || high, t); filter.frequency.linearRampToValueAtTime(high, t + duration);
    const gain = ac.createGain(); gain.gain.setValueAtTime(gainValue, t); gain.gain.exponentialRampToValueAtTime(.001, t + duration);
    const pan = panNode(ac, x);
    src.connect(filter); filter.connect(gain); gain.connect(pan); pan.connect(master);
    src.start(t); src.stop(t + duration);
  }

  function soundLaunch(x, flight) {
    const a = ensureAudio(); if (!a || !soundOn) return;
    const { ac, master } = a, t = ac.currentTime, pan = panNode(ac, x);
    if (Math.random() < .55) {
      const osc = ac.createOscillator(), gain = ac.createGain();
      osc.type = "sine"; osc.frequency.setValueAtTime(rand(700, 1000), t); osc.frequency.linearRampToValueAtTime(rand(1800, 2700), t + flight);
      gain.gain.setValueAtTime(.035, t); gain.gain.exponentialRampToValueAtTime(.001, t + flight);
      osc.connect(gain); gain.connect(pan); pan.connect(master); osc.start(t); osc.stop(t + flight);
    }
    noiseSound(x, flight, 2500, 5000, .05);
  }

  function soundBurst(x, willow) {
    const a = ensureAudio(); if (!a || !soundOn) return;
    const { ac, master, buffer } = a, t = ac.currentTime + rand(.04, .22);
    const pan = panNode(ac, x), osc = ac.createOscillator(), og = ac.createGain();
    osc.type = "sine"; osc.frequency.setValueAtTime(95, t); osc.frequency.exponentialRampToValueAtTime(38, t + .45);
    og.gain.setValueAtTime(.25, t); og.gain.exponentialRampToValueAtTime(.001, t + .45);
    osc.connect(og); og.connect(pan); pan.connect(master); osc.start(t); osc.stop(t + .46);
    const noise = ac.createBufferSource(); noise.buffer = buffer;
    const filter = ac.createBiquadFilter(); filter.type = "lowpass"; filter.frequency.setValueAtTime(1200, t); filter.frequency.exponentialRampToValueAtTime(160, t + 1.4);
    const ng = ac.createGain(); ng.gain.setValueAtTime(.2, t); ng.gain.exponentialRampToValueAtTime(.001, t + 1.5);
    noise.connect(filter); filter.connect(ng); ng.connect(pan); noise.start(t); noise.stop(t + 1.5);
    noiseSound(x, .12, 1800, 6500, .12);
    if (willow || Math.random() < .35) {
      const popCount = Math.floor(rand(26, 57));
      for (let i = 0; i < popCount; i++) {
        const popAt = t + (willow ? 1.4 : .8) + Math.random() * 1.1;
        const popDuration = rand(.012, .032);
        const pop = ac.createBufferSource(); pop.buffer = buffer;
        const highpass = ac.createBiquadFilter(); highpass.type = "highpass"; highpass.frequency.value = rand(3500, 8000);
        const popGain = ac.createGain();
        popGain.gain.setValueAtTime(.035, popAt);
        popGain.gain.exponentialRampToValueAtTime(.001, popAt + popDuration);
        const popPan = panNode(ac, x);
        pop.connect(highpass); highpass.connect(popGain); popGain.connect(popPan); popPan.connect(master);
        pop.start(popAt); pop.stop(popAt + popDuration);
      }
    }
  }

  function toggleSound() {
    soundOn = !soundOn;
    localStorage.setItem("drone-show-portrait-sound", soundOn ? "on" : "off");
    soundIcon();
    if (soundOn) {
      const a = ensureAudio();
      if (a && a.ac.state === "suspended") a.ac.resume();
    }
  }

  function saveImage() {
    const off = document.createElement("canvas");
    off.width = canvas.width; off.height = canvas.height;
    const out = off.getContext("2d");
    out.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawScene(out, 14, performance.now(), { live: false, extraBursts: true, fullDrones: true });
    off.toBlob(blob => {
      if (!blob) { console.error("PNG export failed."); return; }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${(name || "drone-show").toLowerCase().replace(/[^a-z0-9-]+/g, "-")}-drone-show.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, "image/png");
  }

  document.getElementById("choose-photo").addEventListener("click", chooseFile);
  document.getElementById("photo-button").addEventListener("click", chooseFile);
  document.getElementById("name-button").addEventListener("click", () => {
    const value = window.prompt("Name to write in drones (leave empty for none):", name);
    if (value !== null) setName(value);
  });
  document.getElementById("replay-button").addEventListener("click", () => { startTime = performance.now(); showTimeOffset = 0; fireworks = []; nextFirework = 0; });
  document.getElementById("save-button").addEventListener("click", saveImage);
  document.getElementById("sound-button").addEventListener("click", toggleSound);
  fileInput.addEventListener("change", event => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) { window.alert("Please select an image file."); return; }
    const reader = new FileReader();
    reader.onload = () => loadPhoto(reader.result);
    reader.onerror = () => window.alert("The selected photo could not be read.");
    reader.readAsDataURL(file);
    fileInput.value = "";
  });
  nameInput.addEventListener("change", () => setName(nameInput.value));
  nameInput.addEventListener("keydown", event => {
    if (event.key === "Enter") { setName(nameInput.value); nameInput.blur(); }
  });
  window.addEventListener("resize", resize);
  window.addEventListener("pointermove", activity, { passive: true });
  window.addEventListener("pointerdown", activity, { passive: true });
  window.addEventListener("keydown", event => {
    if (event.target instanceof HTMLInputElement || window.PortraitEditor.getEditing()) return;
    const key = event.key.toLowerCase();
    if (key === "u") chooseFile();
    else if (key === "n") document.getElementById("name-button").click();
    else if (key === "r") document.getElementById("replay-button").click();
    else if (key === "s") saveImage();
    else if (key === "m") toggleSound();
  });
  window.addEventListener("dragover", event => { event.preventDefault(); activity(); });
  window.addEventListener("drop", event => {
    event.preventDefault();
    const file = Array.from(event.dataTransfer.files || []).find(f => f.type.startsWith("image/"));
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => loadPhoto(reader.result);
    reader.onerror = () => window.alert("The dropped photo could not be read.");
    reader.readAsDataURL(file);
  });
  canvas.addEventListener("click", () => {
    if (!photoReady) return;
    showTimeOffset = 4.8;
    startTime = performance.now();
  });

  soundOn = localStorage.getItem("drone-show-portrait-sound") === "on";
  soundIcon();
  resize();
  const photoUrl = query.get("photo");
  if (photoUrl) loadPhoto(photoUrl);
  else if (window.PHOTO_SRC) loadPhoto(window.PHOTO_SRC);
  requestAnimationFrame(animate);
})();
