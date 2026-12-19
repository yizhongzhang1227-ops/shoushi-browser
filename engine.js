/* A single worker per open session. No image data are ever sent to any server.
 * Letterbox, grid decode and non-max suppression ported from Chaochi (MIT).
 * See models/Chaochi-MIT.txt and references.html.
 */
"use strict";
importScripts("./runtime/ort.wasm.min.js");
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = new URL("./runtime/", self.location.href).href;
ort.env.logLevel = "error";
const cache = new Map();
const notice = (text) => postMessage({ progress: text });
const clamp = (x) => Math.max(0, Math.min(1, x));
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const area = (b) => (b[2] - b[0]) * (b[3] - b[1]);
async function session(name, sha) {
  if (cache.has(name)) return cache.get(name);
  const res = await fetch("./models/" + name, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (!res.ok) throw new Error("无法读取模型，请检查网络并重试。");
  const bytes = await res.arrayBuffer();
  const dig = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  if ([...dig].map((x) => x.toString(16).padStart(2, "0")).join("") !== sha)
    throw new Error("模型完整性检查未通过，请刷新重试。");
  const api = await ort.InferenceSession.create(bytes, {
    executionProviders: ["wasm"],
    graphOptimizationLevel: "all",
  });
  cache.set(name, api);
  return api;
}
const gridNet = () =>
  session(
    "object_detection_yolox_2022nov.onnx",
    "c5c2d13e59ae883e6af3b45daea64af4833a4951c92d116ec270d9ddbe998063",
  );
function overlap(a, b, contain = false) {
  const i =
    Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) *
    Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  return (
    i / (contain ? Math.min(area(a), area(b)) : area(a) + area(b) - i || 1)
  );
}
function suppress(rows, limit = 0.52, cap = 350, contain = false) {
  const keep = [];
  for (const r of rows.sort((a, b) => b[4] - a[4])) {
    if (
      !keep.some(
        (b) => overlap(b, r) > limit || (contain && overlap(b, r, true) > 0.82),
      )
    )
      keep.push(r);
    if (keep.length >= cap) break;
  }
  return keep;
}
const full = [0, 0, 1, 1];
function pixels(img, rect = full, w = 224, h = w, size = null, flip = false) {
  const [x, y, r, b] = rect,
    pad = size || w;
  const canvas = new OffscreenCanvas(pad, size || h);
  const g = canvas.getContext("2d", { willReadFrequently: true });
  g.fillStyle = size ? "#727272" : "#f4f4f0";
  g.fillRect(0, 0, canvas.width, canvas.height);
  if (flip) {
    g.translate(w, 0);
    g.scale(-1, 1);
  }
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = "high";
  g.drawImage(
    img,
    x * img.width,
    y * img.height,
    (r - x) * img.width,
    (b - y) * img.height,
    0,
    0,
    w,
    h,
  );
  return g.getImageData(0, 0, canvas.width, canvas.height).data;
}
function rgb(data, n, normalize = false) {
  const t = n * n,
    x = new Float32Array(3 * t);
  const m = [0.48145466, 0.4578275, 0.40821073],
    s = [0.26862954, 0.26130258, 0.27577711];
  for (let k = 0; k < 3; k++)
    for (let i = 0; i < t; i++)
      x[k * t + i] = normalize
        ? (data[i * 4 + k] / 255 - m[k]) / s[k]
        : data[i * 4 + k];
  return new ort.Tensor("float32", x, [1, 3, n, n]);
}
async function boxes(img, category, min, rect = full, flip = false) {
  const net = await gridNet(),
    rw = rect[2] - rect[0],
    rh = rect[3] - rect[1],
    w = rw * img.width,
    h = rh * img.height,
    scale = 640 / Math.max(w, h);
  const a = Math.max(1, Math.round(w * scale)),
    b = Math.max(1, Math.round(h * scale));
  const x = rgb(pixels(img, rect, a, b, 640, flip), 640);
  const out = await net.run({ [net.inputNames[0]]: x });
  const pred = out[net.outputNames[0]].data;
  if (pred.length !== 8400 * 85) throw new Error("模型输出维度异常。");
  const rows = [];
  let k = 0;
  for (const stride of [8, 16, 32]) {
    for (let i = 0; i < 640 / stride; i++)
      for (let j = 0; j < 640 / stride; j++, k += 85) {
        const score = pred[k + 4] * pred[k + 5 + category];
        if (!Number.isFinite(score) || score < min) continue;
        let cx = ((pred[k] + j) * stride) / a,
          cy = ((pred[k + 1] + i) * stride) / b;
        if (cx < 0 || cx > 1 || cy < 0 || cy > 1) continue;
        if (flip) cx = 1 - cx;
        const dx = (Math.exp(Math.min(8, pred[k + 2])) * 0.5 * stride) / a;
        const dy = (Math.exp(Math.min(8, pred[k + 3])) * 0.5 * stride) / b;
        const r = [
          rect[0] + rw * clamp(cx - dx),
          rect[1] + rh * clamp(cy - dy),
          rect[0] + rw * clamp(cx + dx),
          rect[1] + rh * clamp(cy + dy),
          score,
        ];
        if (Math.min(r[2] - r[0], r[3] - r[1]) > 0.004) rows.push(r);
      }
  }
  return suppress(
    rows,
    category === 43 ? 0.3 : 0.52,
    category === 43 ? 12 : 350,
  );
}
self.onmessage = async ({ data: { img, opts } }) => {
  try {
    if (cache.size === 0) notice("首次加载并校验本地模型，图片留在浏览器内…");
    await prepare();
    notice("正在本机分析…");
    const start = performance.now(),
      res = await analyze(img, opts);
    postMessage({
      res: {
        ...res,
        ms: Math.round(performance.now() - start),
        width: img.width,
        height: img.height,
      },
    });
  } catch (err) {
    console.error(err);
    postMessage({ error: err.message.slice(0, 110) });
  } finally {
    img.close();
  }
};
const prepare = () => Promise.all([gridNet(), clipNet()]);
async function clip(img, rect) {
  const api = await clipNet();
  const x = rgb(pixels(img, rect), 224, true);
  const output = await api.run({ [api.inputNames[0]]: x });
  const scores = [...output[api.outputNames[0]].data];
  if (!scores.every(Number.isFinite)) throw new Error("比对结果无效。");
  return scores;
}
const clipNet = () =>
  session(
    "objects.onnx",
    "275d3ee4c2c2def464ef6ee25cb3d78b584e9237798fb729d0e55417c5b687e6",
  );
const scores = async (img, r) => (await clip(img, r)).map((x) => x * 100);
function gradient(img, r) {
  const rgba = pixels(img, r, 20, 40);
  let g = 0,
    prev = 0;
  for (let i = 0; i < 800; i++) {
    const gray =
      rgba[i * 4] * 0.299 + rgba[i * 4 + 1] * 0.587 + rgba[i * 4 + 2] * 0.114;
    if (i % 20) g += Math.abs(gray - prev);
    prev = gray;
  }
  return g / 760;
}
function broad(img, region) {
  const pix = pixels(img, region, 80);
  let best = 0;
  for (const j of [32, 42, 52, 60]) {
    const ref = [[], [], []];
    for (let y = j - 3; y <= j + 3; y++)
      for (let x = 31; x < 49; x++)
        for (let c = 0; c < 3; c++) ref[c].push(pix[(y * 80 + x) * 4 + c]);
    const m = ref.map((a) => {
      a.sort((a, b) => a - b);
      return (a[62] + a[63]) / 2;
    });
    const rows = [];
    for (let y = 0; y < 80; y++) {
      let sum = 0;
      if (y >= 17)
        for (let x = 0; x < 80; x++)
          if (m.every((v, c) => Math.abs(pix[(y * 80 + x) * 4 + c] - v) < 35))
            sum++;
      rows.push(sum / 80);
      if (rows.length >= 15) best = Math.max(best, mean(rows.slice(-15)));
    }
  }
  return best;
}
async function analyze(img) {
  const proposals = await boxes(img, 0, 0.25);
  const available = proposals
    .filter(
      ([x, y, r, b]) =>
        b - y >= 0.18 &&
        (b - y) * img.height >= 56 &&
        (r - x) * img.width >= 35,
    )
    .sort((a, b) => b[4] * area(b) - a[4] * area(a));
  const items = [],
    ratio = img.height / img.width;
  for (const row of available.slice(0, 6)) {
    const [x, y, u, v, score] = row,
      w = u - x,
      h = v - y,
      m = (x + u) * 0.5;
    let cover = false,
      shell = null,
      fabric = null;
    if (w < h * ratio) {
      const crops = [];
      for (const fraction of [0.32, 0.26, 0.21]) {
        const rad = Math.min(w * 0.5, h * fraction * 0.51 * ratio);
        crops.push(
          await scores(img, [m - rad, y, m + rad, y + fraction * h].map(clamp)),
        );
      }
      const margin = Math.min(w * 0.17, h * 0.051 * ratio);
      const grad = gradient(
        img,
        [m - margin, y + 0.065 * h, m + margin, y + 0.25 * h].map(clamp),
      );
      const sh = crops.map((a) => (a[0] + a[8]) / 2),
        cl = crops.map((a) => (a[1] + a[9]) / 2);
      const partial = crops.map((a) => Math.max(a[10], a[11], a[2], a[14])),
        ordinary = crops.map((a) => (a[3] + a[12]) / 2);
      shell = mean(sh.map((z, i) => z - Math.max(partial[i], ordinary[i])));
      fabric = mean(cl) - mean(partial);
      cover =
        (shell > 1 && mean(sh) - mean(ordinary) > 2.5 && mean(sh) > 35) ||
        (grad < 5.5 &&
          mean(cl) - mean(ordinary) > 1.5 &&
          fabric > -1 &&
          mean(cl) > 35);
    }
    const short = w > h * ratio * 0.82 && v < 0.8;
    const reach = short
      ? Math.max(w * 1.35, h * ratio * 1.2)
      : Math.max(w * 0.8, h * ratio * 0.53);
    const region = [
      m - reach,
      y - h * 0.08,
      m + reach,
      short ? y + h * 3.25 : v,
    ].map(clamp);
    const obj = await scores(img, region),
      positive = Math.max(obj[4], obj[5]),
      parcel = positive - Math.max(obj[6], obj[7]);
    const surface = broad(img, region),
      large =
        parcel >= 1.65 &&
        positive >= 35 &&
        (surface >= 0.6 || (surface >= 0.5 && parcel >= 5));
    items.push({
      rect: row.slice(0, 4),
      region,
      score,
      cover,
      large,
      parcel,
      shell,
      fabric,
      surface,
    });
  }
  const kept = [];
  for (const a of items
    .filter((t) => t.large)
    .sort((a, b) => b.parcel - a.parcel)) {
    const mid = (a.rect[0] + a.rect[2]) / 2;
    if (
      kept.some(
        (b) =>
          Math.abs(mid - (b.rect[0] + b.rect[2]) / 2) < 0.16 &&
          Math.max(a.region[1], b.region[1]) <
            Math.min(a.region[3], b.region[3]),
      )
    ) {
      a.large = false;
      a.merged = true;
    } else kept.push(a);
  }
  return {
    items,
    limited: available.length > 6,
    uncertain: available.length < proposals.length,
    detected: proposals.length,
  };
}
