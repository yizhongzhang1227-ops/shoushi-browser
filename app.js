"use strict";
const $ = (id) => document.getElementById(id),
  project = document.body.dataset.project;
const screenEl = $("screen"),
  g = screenEl.getContext("2d"),
  W = 1320,
  H = 730;
const graph = document.createElement("canvas");
graph.width = W;
graph.height = H;
const base = graph.getContext("2d");
const pct = (x) => (Number.isFinite(x) ? Math.round(x * 100) + "%" : "—"),
  fix = (x) => (Number.isFinite(x) ? x.toFixed(1) : "—");
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)),
  pad = (n) => String(n).padStart(2, "0");
const logical = (p) => [view.x + p[0] * view.w, view.y + p[1] * view.h];
let view = { x: 0, y: 0, w: W, h: H },
  seq = [],
  cursor = 0,
  selected = 0,
  local = false,
  playing = null,
  worker = null,
  pending = null,
  busy = false,
  epoch = 0,
  flags = [],
  reviews = {},
  reviewKey = "",
  warming = true,
  showBoxes = true;
const maxFiles = { "01": 90, "06": 12, "08": 24 }[project];
function warn(t = "") {
  $("alert").hidden = !t;
  $("alert").textContent = t;
}
function setPressed(id, val) {
  $(id)?.setAttribute("aria-pressed", String(val));
}
function stat(labels) {
  $("stats").innerHTML = labels
    .map(
      ([title, value, color]) =>
        '<div class="stat"><small>' +
        title +
        "</small><strong" +
        (color ? ' style="color:' + color + '"' : "") +
        ">" +
        value +
        "</strong></div>",
    )
    .join("");
}
function data(label, value) {
  return (
    '<div class="data"><span>' +
    label +
    "</span><strong>" +
    value +
    "</strong></div>"
  );
}
function grid(ctx, ink = "#163438", line = "#ffffff0b") {
  ctx.fillStyle = ink;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = line;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  for (let x = 0; x < W; x += 55) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
  }
  for (let y = 0; y < H; y += 55) {
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
  }
  ctx.stroke();
}
function label(
  ctx,
  text,
  x,
  y,
  color = "#f3faf6",
  bg = "#163339df",
  size = 22,
) {
  ctx.save();
  ctx.font = "550 " + size + "px system-ui";
  ctx.textBaseline = "middle";
  const w = ctx.measureText(text).width + 26,
    h = size + 16;
  x = clamp(x, 6, W - w - 6);
  y = clamp(y, 6, H - h - 6);
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 8);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.fillText(text, x + 13, y + h / 2);
  ctx.restore();
}
function box(rect, caption, color = "#ffd28d", strong = false) {
  const [x, y] = logical(rect),
    w = (rect[2] - rect[0]) * view.w,
    h = (rect[3] - rect[1]) * view.h;
  g.save();
  g.strokeStyle = color;
  g.lineWidth = strong ? 5 : 2.4;
  g.strokeRect(x, y, w, h);
  if (caption)
    label(g, caption, x, y > 48 ? y - 43 : y + 5, "#112c38", color, 21);
  g.restore();
}
function imageBackground() {
  const img = seq[cursor]?.thumb;
  view = { x: 0, y: 0, w: W, h: H };
  if (!img) {
    grid(base);
    return false;
  }
  base.fillStyle = "#132232";
  base.fillRect(0, 0, W, H);
  const scale = Math.min(W / img.width, H / img.height),
    w = scale * img.width,
    h = scale * img.height;
  view = { x: (W - w) / 2, y: (H - h) / 2, w, h };
  base.drawImage(img, view.x, view.y, w, h);
  return true;
}
function point(e) {
  const b = screenEl.getBoundingClientRect();
  return [
    clamp((((e.clientX - b.left) * W) / b.width - view.x) / view.w),
    clamp((((e.clientY - b.top) * H) / b.height - view.y) / view.h),
  ];
}
function halt() {
  clearInterval(playing);
  playing = null;
  $("play").textContent =
    project === "06" && !local
      ? "切换示意"
      : project === "08"
        ? "更换演练"
        : "播放序列";
}
function change(i) {
  if (!seq.length) return;
  cursor = clamp(i, 0, seq.length - 1);
  selected = 0;
  draw();
}
function togglePlay() {
  if (playing) {
    halt();
    return;
  }
  if (seq.length < 2) return;
  if (cursor >= seq.length - 1) change(0);
  $("play").textContent = "暂停";
  playing = setInterval(
    () => {
      change(cursor + 1);
      if (cursor >= seq.length - 1) halt();
    },
    project === "01" ? 300 : 1000,
  );
}
function listing(entries, empty, key) {
  flags = entries;
  reviewKey = key || "frame-" + cursor;
  $("rows").innerHTML = entries.length
    ? entries
        .map(
          (a, i) =>
            '<button class="row ' +
            (a.key === key ? "sel" : "") +
            '" data-entry="' +
            i +
            '"><small>' +
            a.when +
            "</small><span>" +
            a.title +
            '</span><span class="badge">' +
            (reviews[a.key]?.decision || a.detail || "待复核") +
            "</span></button>",
        )
        .join("")
    : '<p class="empty">' + empty + "</p>";
  $("verdict").value = reviews[reviewKey]?.decision || "待复核";
  $("saved").textContent = reviews[reviewKey] ? "已记录本次意见" : "";
  $("save").disabled = !seq.length || seq[cursor].waiting === true;
  $("export").disabled = $("save").disabled;
}
function stamp() {
  const item = seq[cursor];
  $("source").textContent = local ? "本机图片" : "图形演练";
  $("source").classList.toggle("local", local);
  $("meta").textContent = item?.waiting
    ? "未分析"
    : local
      ? item.width + " × " + item.height + " · 推理 " + item.ms + " ms"
      : "预设数据 · 非模型输出";
  $("slider").max = Math.max(0, seq.length - 1);
  $("slider").value = cursor;
  $("pos").textContent = seq.length
    ? pad(cursor + 1) + " / " + pad(seq.length)
    : "—";
  $("back").disabled = cursor === 0;
  $("next").disabled = cursor >= seq.length - 1;
  $("slider").disabled = seq.length < 2;
  $("play").disabled = seq.length < 2 && project !== "06";
  $("pick").disabled = busy;
}
function draw() {
  if (!seq.length) return;
  if (!playing)
    $("play").textContent =
      project === "06" && !local
        ? "切换示意"
        : project === "08"
          ? "更换演练"
          : "播放序列";
  stamp();
  imageBackground();
  paint();
}
function release(array) {
  for (const a of array) {
    a.thumb?.close?.();
  }
}
function replaceSeries(next, isLocal = false, start = 0) {
  halt();
  release(seq);
  seq = next;
  local = isLocal;
  cursor = start;
  selected = 0;
  reviews = {};
  flags = [];
  warn();
  rebuild();
  draw();
}
function stopWorker() {
  epoch++;
  worker?.terminate();
  worker = null;
  warming = true;
  if (pending) pending.reject(new Error("已停止分析，本组未写入。"));
  pending = null;
  loading(false);
}
function loading(value) {
  busy = value;
  $("loader").hidden = !busy;
  for (const id of [
    "pick",
    "sample",
    "tiles",
    "apply",
    "activate",
    "area",
    "step",
    "yellow",
    "orange",
    "red",
    "threshold",
    "duration",
    "camera",
    "replay",
    "play",
    "clear",
  ])
    if ($(id)) $(id).disabled = busy;
  if (!busy && seq.length) {
    stamp();
    if (typeof gate === "function") gate();
  }
}
function infer(img, opts, stamp) {
  if (!worker) {
    worker = new Worker("./engine.js");
    worker.onmessage = ({ data }) => {
      if (data.progress) {
        $("info").textContent = stampText + "　" + data.progress;
        return;
      }
      const p = pending;
      pending = null;
      if (data.error) p?.reject(new Error(data.error));
      else {
        warming = false;
        p?.resolve(data.res);
      }
    };
    worker.onerror = () => {
      pending?.reject(new Error("识别组件未启动，请使用新版 Chrome 或 Edge。"));
      pending = null;
      worker?.terminate();
      worker = null;
    };
  }
  return new Promise((resolve, reject) => {
    pending = { resolve, reject };
    worker.postMessage({ img, opts }, [img]);
  });
}
let stampText = "";
function checkFiles(files) {
  if (!files.length || files.length > maxFiles)
    throw Error("一次请选择 1 至 " + maxFiles + " 张静态图片。");
  const total = files.reduce((n, f) => n + f.size, 0);
  if (total > 320 * 1024 * 1024) throw Error("本组超过 320 MB，请拆成多组。");
  for (const f of files)
    if (
      !/^image\/(png|jpeg|webp)$/.test(f.type) ||
      !f.size ||
      f.size > 12 * 1024 * 1024
    )
      throw Error(
        "请选择完整的 JPEG、PNG 或 WebP 静态图片，单张不超过 12 MB。",
      );
}
async function validateStatic(file) {
  const buf = new Uint8Array(await file.slice(0, 131072).arrayBuffer());
  const head = String.fromCharCode(...buf.slice(0, 16));
  const animated =
    (file.type === "image/png" &&
      new TextDecoder("latin1").decode(buf).includes("acTL")) ||
    (head.startsWith("RIFF") && head.endsWith("VP8X") && Boolean(buf[20] & 2));
  if (animated) throw Error("不接受动画，请改用静态图片序列。");
}
async function preview(img) {
  const resize = Math.min(
    1,
    (project === "06" ? 2600 : 1280) / Math.max(img.width, img.height),
  );
  return await createImageBitmap(img, {
    resizeWidth: Math.max(1, Math.round(img.width * resize)),
    resizeHeight: Math.max(1, Math.round(img.height * resize)),
    resizeQuality: "high",
  });
}
async function hashStill(thumb, file) {
  const pix = document.createElement("canvas");
  pix.width = 40;
  pix.height = 30;
  const ctx = pix.getContext("2d");
  ctx.drawImage(thumb, 0, 0, 40, 30);
  const raw = ctx.getImageData(0, 0, 40, 30).data;
  const luma = [];
  for (let i = 0; i < raw.length; i += 4)
    luma.push(
      Math.round(0.299 * raw[i] + 0.587 * raw[i + 1] + 0.114 * raw[i + 2]),
    );
  const bytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", await file.arrayBuffer()),
  );
  return {
    preview: luma,
    fingerprint: [...bytes]
      .map((x) => x.toString(16).padStart(2, "0"))
      .join(""),
  };
}
async function processFiles(list) {
  if (busy) return;
  warn();
  halt();
  const files = Array.from(list).sort((a, b) =>
    a.name.localeCompare(b.name, "zh", { numeric: true }),
  );
  const id = ++epoch,
    output = [];
  try {
    checkFiles(files);
    if (typeof validate === "function") validate();
    if (typeof allowed === "function" && !allowed())
      throw new Error("请先手动开启值班时段。");
    if (!window.isSecureContext || !window.OffscreenCanvas)
      throw Error("请使用 HTTPS 和支持离屏画布的新版浏览器。");
    loading(true);
    $("meter").removeAttribute("value");
    for (const [i, file] of files.entries()) {
      stampText = "第 " + (i + 1) + " / " + files.length + " 张";
      $("info").textContent = stampText + "　读取图片…";
      await validateStatic(file);
      let img = await createImageBitmap(file);
      if (
        Math.min(img.width, img.height) < 64 ||
        img.width * img.height > 24000000
      ) {
        img.close();
        throw Error("图片短边至少 64 像素，最多 2400 万像素。");
      }
      const thumb = await preview(img);
      const extra = project === "08" ? await hashStill(thumb, file) : {};
      if (epoch !== id) {
        thumb.close();
        img.close();
        return;
      }
      const res = await infer(img, { tiles: !!$("tiles")?.checked }, stampText);
      if (epoch !== id) {
        thumb.close();
        return;
      }
      output.push({ ...res, thumb, ...extra });
      $("meter").max = files.length;
      $("meter").value = i + 1;
      if (typeof allowed === "function" && !allowed())
        throw Error("值班时段已结束，本次结果未写入。");
    }
    if (epoch === id) {
      replaceSeries(output, true, 0);
      if (typeof afterFiles === "function") afterFiles();
    }
  } catch (e) {
    if (seq !== output) release(output);
    if (id === epoch)
      warn(
        "未完成分析。" +
          (e.message || "请核对图片格式与网络。") +
          " 原有记录保持不变。",
      );
  } finally {
    if (id === epoch) loading(false);
  }
}
function exportReport() {
  const out = {
    project,
    version: "web-1",
    input: local ? "local-static-images" : "simulated-observations",
    generated: new Date().toISOString(),
    description: "仅供人工复核。未包含图片、文件名和身份信息。",
    review: reviews,
    ...report(),
  };
  const a = document.createElement("a");
  a.download = "review-" + project + "-" + Date.now() + ".json";
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(out, null, 2)], { type: "application/json" }),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 6000);
}
function boot() {
  $("pick").onclick = () => $("files").click();
  $("files").onchange = (e) => {
    let files = [...e.target.files];
    e.target.value = "";
    if (!files.length) return;
    if (typeof chosen === "function") chosen(files);
    else processFiles(files);
  };
  $("sample").onclick = () => {
    if (!busy) demo();
  };
  $("slider").oninput = (e) => {
    halt();
    change(+e.target.value);
  };
  $("back").onclick = () => {
    halt();
    change(cursor - 1);
  };
  $("next").onclick = () => {
    halt();
    change(cursor + 1);
  };
  $("play").onclick = togglePlay;
  $("cancel").onclick = () => {
    stopWorker();
    warn("已停止，未写入本组结果。");
  };
  if ($("boxswitch"))
    $("boxswitch").onclick = () => {
      showBoxes = !showBoxes;
      setPressed("boxswitch", showBoxes);
      draw();
    };
  $("rows").onclick = (e) => {
    const row = e.target.closest("button[data-entry]");
    if (!row) return;
    halt();
    const a = flags[+row.dataset.entry];
    cursor = a.index;
    selected = a.slot ?? 0;
    draw();
  };
  $("save").onclick = () => {
    if ($("save").disabled) return;
    const decision = $("verdict").value;
    reviews[reviewKey] = { decision, at: new Date().toISOString() };
    draw();
    $("saved").textContent = "已记录 · " + decision;
  };
  $("export").onclick = exportReport;
  $("clear").onclick = () => $("confirm").showModal();
  $("confirm").onclose = () => {
    if ($("confirm").returnValue === "ok") {
      stopWorker();
      if (typeof resetDuty === "function") resetDuty();
      demo();
      warn("已清空本机图片和复核记录，当前显示图形演练。");
    }
  };
  init();
  demo();
}

let until = 0,
  started = 0,
  interval,
  queue = [],
  run = null,
  scenario = 0,
  locked = null;
const scenarios = ["连续位置与大件", "位置改变", "重复帧中断"];
function allowed() {
  return (
    Date.now() < until &&
    performance.now() - started < Number($("duration").value) * 1000
  );
}
function gate() {
  const on = allowed();
  $("replay").textContent = playing ? "暂停回放" : "演练回放";
  $("clock").textContent = on
    ? "剩余 " + Math.ceil((until - Date.now()) / 1000) + " 秒"
    : "已关闭";
  $("activate").hidden = on;
  $("stop").hidden = !on;
  for (const id of ["duration", "threshold", "camera", "step"])
    $(id).disabled = on || busy;
  $("replay").disabled = busy || !run;
  $("play").disabled = busy || !on;
}
function stopDuty(auto = false) {
  until = 0;
  clearInterval(interval);
  halt();
  if (busy) stopWorker();
  gate();
  if (auto) warn("本次时段已到，已自动关闭。完成的记录可继续复核。");
}
function resetDuty() {
  stopDuty();
  queue = [];
  scenario = 0;
  locked = null;
}
function validate() {
  if (!(+$("step").value >= 0.1 && +$("step").value <= 60))
    throw Error("请把间隔设在 0.1 至 60 秒之间。");
}
function demo() {
  resetDuty();
  replaceSeries([{ waiting: true, items: [] }]);
  gate();
}
function sampleGroup() {
  const samples = Array.from({ length: 7 }, (_, i) => {
    const x = 0.33 + 0.006 * Math.sin(i) + (scenario === 1 ? i * 0.05 : 0);
    const t = {
      rect: [x - 0.065, 0.25, x + 0.065, 0.79],
      score: 0.94,
      cover: true,
      large: false,
    };
    const group = [
      t,
      {
        rect: [0.64, 0.33, 0.755, 0.82],
        score: 0.85,
        cover: false,
        large: i === 2,
        region: [0.6, 0.39, 0.86, 0.77],
      },
    ];
    return {
      items: group,
      detected: 2,
      fingerprint: "test-" + (scenario === 2 ? Math.floor(i / 2) : i),
    };
  });
  queue = [];
  replaceSeries(samples, false, 4);
  gate();
}
function chosen(files) {
  try {
    checkFiles(files);
  } catch (e) {
    warn(e.message);
    return;
  }
  if (allowed()) {
    processFiles(files);
    return;
  }
  queue = files;
  replaceSeries([{ waiting: true, items: [] }], true);
  gate();
}
function rebuild() {
  run = null;
  if (seq[0].waiting || !allowed()) return;
  locked = {
    camera: $("camera").value,
    step: +$("step").value,
    threshold: +$("threshold").value,
  };
  run = Rules.decide(
    seq.map((s, i) => ({ ...s, sec: i * locked.step, camera: locked.camera })),
    locked.threshold,
  );
}
function paint() {
  const a = seq[cursor],
    s = run?.frames[cursor];
  if (!a.thumb) {
    grid(base, "#203835", "#36534c");
    base.strokeStyle = "#62847b";
    base.lineWidth = 2;
    for (const [x, y, w, h] of [
      [80, 110, 488, 530],
      [748, 110, 488, 530],
    ]) {
      base.beginPath();
      base.roundRect(x, y, w, h, 18);
      base.stroke();
    }
    label(base, "A　/　位置观测", 104, 136, "#c1d9d2", "#2c4942");
    label(base, "B　/　大件观察区", 772, 136, "#c1d9d2", "#2c4942");
    if (!run) {
      base.fillStyle = "#f7fcf8";
      base.textAlign = "center";
      base.font = "550 44px system-ui";
      base.fillText(
        queue.length
          ? "已选 " + queue.length + " 张图片，等待手动开启"
          : "当前未开启分析",
        W / 2,
        H / 2 - 6,
      );
      base.font = "27px system-ui";
      base.fillStyle = "#bed3c8";
      base.fillText("设置时长后，点击「手动开启并分析」", W / 2, H / 2 + 60);
      base.textAlign = "left";
    } else {
      for (const [i, t] of a.items.entries()) {
        const r = t.rect,
          cx = ((r[0] + r[2]) * W) / 2;
        base.fillStyle = t.cover ? "#e6bc7e" : "#9fc9be";
        base.beginPath();
        base.roundRect(cx - 44, r[1] * H + 25, 88, (r[3] - r[1]) * H - 55, 35);
        base.fill();
        if (t.large) {
          base.fillStyle = "#eeb976";
          base.fillRect(cx - 106, 353, 226, 156);
        }
      }
      label(base, scenarios[scenario], 24, 25, "#f4f7ee", "#38574e");
    }
  }
  g.drawImage(graph, 0, 0);
  if (s && showBoxes)
    for (const [j, t] of a.items.entries()) {
      box(
        t.rect,
        String.fromCharCode(65 + j) + (t.cover ? " · 遮挡线索" : ""),
        t.cover ? "#ffe0a3" : "#aff6de",
        j === selected,
      );
      if (t.large) box(t.region, "大件线索", "#ffbb79");
    }
  $("hint").textContent = !run
    ? "默认关闭。未开启时不会读取选中图片内容。"
    : (local ? "同机位静态序列" : "演练 · " + scenarios[scenario]) +
      "　" +
      locked.camera +
      " · 第 " +
      fix(cursor * locked.step) +
      " 秒。" +
      (s.duplicate
        ? "画面重复，计时中断。"
        : s.gap
          ? "间隔过长，重新计时。"
          : s.moved
            ? "位置改变，重新计时。"
            : "位置字母仅代表本张图。");
  stat([
    ["当前连续", s ? s.count + " 张" : "—"],
    ["当前时长", s ? fix(s.duration) + " s" : "—"],
    [
      "遮面提示",
      run ? run.events.filter((e) => e.kind === "cover").length : "—",
    ],
    [
      "大件提示",
      run ? run.events.filter((e) => e.kind === "large").length : "—",
    ],
  ]);
  $("evidence").innerHTML = s
    ? data("位置候选", a.items.length + " 处") +
      data("大件线索", s.large ? "本张需复核" : "未触发") +
      data("停留门槛", locked.threshold + " 秒") +
      data(
        "计时状态",
        s.duplicate
          ? "重复帧"
          : s.alert
            ? "达到门槛"
            : s.cover
              ? "计算中"
              : "未计时",
      ) +
      (s.limited || s.uncertain ? "<p>部分位置未能判读，请人工检查。</p>" : "")
    : "尚未分析。演练可比较连续位置、移动和重复图片的计时差异。";
  const entries = run
    ? run.events.map((e) => ({
        key: e.index + "-" + e.kind + "-" + e.slot,
        index: e.index,
        slot: e.slot,
        when: fix(e.index * locked.step) + " 秒",
        title:
          e.kind === "large"
            ? "大件线索 · 位置 " + String.fromCharCode(65 + e.slot)
            : "遮面停留 · " + e.count + " 张 / " + fix(e.seconds) + " 秒",
      }))
    : [];
  listing(
    entries,
    run
      ? "本组没有满足条件的提示，请核对遮挡与间隔。"
      : "值班关闭时不生成新提示。",
    entries.find((e) => e.index === cursor && e.slot === selected)?.key ||
      "frame-" + cursor,
  );
  gate();
}
function report() {
  return {
    settings: locked,
    events: run?.events,
    frames: seq.map((v, i) => ({
      ms: v.ms,
      items: v.items,
      record: run?.frames[i],
    })),
  };
}
function afterFiles() {
  queue = [];
  if (run?.events?.length) change(run.events[0].index);
  gate();
}
function init() {
  $("activate").onclick = () => {
    try {
      validate();
    } catch (e) {
      warn(e.message);
      return;
    }
    until = Date.now() + Number($("duration").value) * 1000;
    started = performance.now();
    interval = setInterval(() => {
      if (!allowed()) stopDuty(true);
      else gate();
    }, 250);
    gate();
    if (queue.length) processFiles(queue);
    else if (local && !seq[0].waiting) {
      rebuild();
      draw();
    } else sampleGroup();
  };
  $("stop").onclick = () => stopDuty();
  $("play").onclick = () => {
    if (!allowed()) {
      warn("请先手动开启本次值班。");
      return;
    }
    scenario = (scenario + 1) % scenarios.length;
    sampleGroup();
  };
  $("replay").onclick = () => {
    if (playing) {
      halt();
      return;
    }
    togglePlay();
    $("play").textContent = "更换演练";
  };
  document.addEventListener("visibilitychange", () => {
    if (until && !allowed()) stopDuty(true);
  });
}

boot();
