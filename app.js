(function () {
  "use strict";

  const STORAGE_KEY = "circleGameHistory";
  const MIN_POINTS = 30;
  const MIN_PATH_RATIO = 0.4;
  const CLOSURE_RATIO = 0.35;
  const CHART_COUNT = 30;
  const LIST_MAX = 50;

  const states = { idle: "idle", countdown: "countdown", drawing: "drawing", result: "result" };
  let state = states.idle;
  let canvas, ctx, chartCtx;
  let canvasWidth, canvasHeight;
  let refCircle = null;
  let currentPoints = [];
  let lastScore = 0;
  let lastGrade = "C";
  let lastComment = "";

  const gradeThresholds = [
    [95, "S"],
    [85, "A"],
    [70, "B"],
    [0, "C"],
  ];

  const comments = {
    S: ["几乎完美！", "太圆了！", "圆度爆表！"],
    A: ["很圆！", "画得不错！", "接近完美～"],
    B: ["还行～", "再圆一点更好", "继续练习"],
    C: ["再试一次～", "慢慢来，多画几遍", "加油！"],
  };

  function getEl(id) {
    return document.getElementById(id);
  }

  function initCanvas() {
    canvas = getEl("canvas");
    ctx = canvas.getContext("2d");
    const wrap = canvas.parentElement;
    const cw = wrap.clientWidth || wrap.getBoundingClientRect().width;
    const ch = wrap.clientHeight || wrap.getBoundingClientRect().height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const fallback = Math.min(440, (window.innerWidth || 400) - 32);
    const w = Math.max(240, Math.floor(cw || fallback));
    const h = Math.max(240, Math.floor(ch || w));
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
    ctx.scale(dpr, dpr);
    canvasWidth = w;
    canvasHeight = h;
  }

  function randomRefCircle() {
    const margin = 40;
    const minSide = Math.min(canvasWidth, canvasHeight);
    const minR = minSide * 0.15;
    const maxR = minSide * 0.35;
    const r = minR + Math.random() * (maxR - minR);
    const cx = margin + r + Math.random() * (canvasWidth - 2 * margin - 2 * r);
    const cy = margin + r + Math.random() * (canvasHeight - 2 * margin - 2 * r);
    return { cx, cy, r };
  }

  function drawRefCircle(alpha) {
    if (!refCircle) return;
    ctx.save();
    ctx.strokeStyle = "rgba(0, 120, 115, 0.35)";
    ctx.globalAlpha = alpha !== undefined ? alpha : 0.5;
    ctx.setLineDash([8, 6]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(refCircle.cx, refCircle.cy, refCircle.r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  function clearCanvas() {
    ctx.clearRect(0, 0, canvasWidth, canvasHeight);
  }

  function drawUserStroke(points, style) {
    if (!points.length) return;
    ctx.save();
    ctx.strokeStyle = style || "#00F7EF";
    ctx.lineWidth = 10;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) {
      ctx.lineTo(points[i].x, points[i].y);
    }
    ctx.stroke();
    ctx.restore();
  }

  function pathLength(points) {
    let len = 0;
    for (let i = 1; i < points.length; i++) {
      len += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    }
    return len;
  }

  function fitCircle(points) {
    const n = points.length;
    if (n < 3) return null;
    let sx = 0, sy = 0, sx2 = 0, sy2 = 0, sxy = 0, sx3 = 0, sy3 = 0, sx2y = 0, sxy2 = 0;
    for (const p of points) {
      const x = p.x, y = p.y;
      const x2 = x * x, y2 = y * y;
      sx += x; sy += y;
      sx2 += x2; sy2 += y2; sxy += x * y;
      sx3 += x2 * x; sy3 += y2 * y; sx2y += x2 * y; sxy2 += x * y2;
    }
    const A = n * sx2 - sx * sx;
    const B = n * sxy - sx * sy;
    const C = n * sy2 - sy * sy;
    const D = 0.5 * (n * (sx3 + sxy2) - (sx2 + sy2) * sx);
    const E = 0.5 * (n * (sy3 + sx2y) - (sx2 + sy2) * sy);
    const det = A * C - B * B;
    if (Math.abs(det) < 1e-10) return null;
    const cx = (D * C - B * E) / det;
    const cy = (A * E - B * D) / det;
    let r2 = 0;
    for (const p of points) {
      r2 += (p.x - cx) ** 2 + (p.y - cy) ** 2;
    }
    r2 /= n;
    if (r2 <= 0) return null;
    const r = Math.sqrt(r2);
    if (!Number.isFinite(r) || r < 5 || r > Math.max(canvasWidth, canvasHeight)) return null;
    return { cx, cy, r };
  }

  function roundnessScore(points, fit) {
    if (!fit || points.length < 3) return 0;
    const { cx, cy, r } = fit;
    let sumErr = 0;
    for (const p of points) {
      const d = Math.hypot(p.x - cx, p.y - cy);
      sumErr += Math.abs(d - r) / (r || 1);
    }
    const meanRelErr = sumErr / points.length;
    const score = Math.max(0, Math.min(100, Math.round(100 - meanRelErr * 120)));
    return score;
  }

  function getGrade(score) {
    for (const [min, grade] of gradeThresholds) {
      if (score >= min) return grade;
    }
    return "C";
  }

  function getComment(grade) {
    const arr = comments[grade] || comments.C;
    return arr[Math.floor(Math.random() * arr.length)];
  }

  function isValidCircle(points) {
    if (points.length < MIN_POINTS) return false;
    const len = pathLength(points);
    const fit = fitCircle(points);
    if (!fit) return false;
    const circumference = 2 * Math.PI * fit.r;
    if (len < circumference * MIN_PATH_RATIO) return false;
    const first = points[0], last = points[points.length - 1];
    const closureDist = Math.hypot(last.x - first.x, last.y - first.y);
    if (closureDist > fit.r * CLOSURE_RATIO) return false;
    return true;
  }

  function toCanvasCoords(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvasWidth / rect.width;
    const scaleY = canvasHeight / rect.height;
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY,
    };
  }

  function showCountdown(sec, then) {
    const el = getEl("countdown");
    el.textContent = sec;
    el.classList.remove("hidden");
    el.classList.add("pop");
    if (sec <= 0) {
      el.classList.add("hidden");
      then();
      return;
    }
    setTimeout(() => {
      el.classList.remove("pop");
      showCountdown(sec - 1, then);
    }, 800);
  }

  function startGame() {
    state = states.countdown;
    getEl("btnStart").classList.add("hidden");
    getEl("resultPanel").classList.add("hidden");
    getEl("invalidTip").classList.add("hidden");
    currentPoints = [];
    refCircle = randomRefCircle();
    showCountdown(3, () => {
      state = states.drawing;
      getEl("btnStart").classList.remove("hidden");
      getEl("btnStart").textContent = "进行中…";
      getEl("btnStart").disabled = true;
      redraw();
    });
  }

  function redraw() {
    clearCanvas();
    if (refCircle && (state === states.drawing || state === states.result)) {
      drawRefCircle(state === states.result ? 0.2 : 0.35);
    }
    if (state === states.result && currentPoints.length) {
      drawUserStroke(currentPoints);
    }
  }

  function showResult() {
    state = states.result;
    getEl("btnStart").textContent = "开始";
    getEl("btnStart").disabled = false;
    redraw();

    getEl("scoreNum").textContent = lastScore;
    getEl("scoreNum").classList.remove("bounce");
    getEl("scoreNum").offsetHeight;
    getEl("scoreNum").classList.add("bounce");

    const badge = getEl("gradeBadge");
    badge.textContent = lastGrade;
    badge.className = "grade-badge " + lastGrade.toLowerCase();

    getEl("resultComment").textContent = lastComment;
    getEl("btnStart").classList.add("hidden");
    getEl("resultPanel").classList.remove("hidden");
    setTimeout(function () {
      state = states.idle;
      getEl("resultPanel").classList.add("hidden");
      getEl("btnStart").classList.remove("hidden");
    }, 3500);
  }

  function showInvalidTip() {
    getEl("invalidTip").classList.remove("hidden");
    getEl("invalidTip").classList.add("shake");
    setTimeout(() => getEl("invalidTip").classList.remove("shake"), 400);
  }

  function saveHistory(score) {
    let list = [];
    try {
      list = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    } catch (_) {}
    list.push({ time: new Date().toISOString(), score });
    if (list.length > 200) list = list.slice(-200);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  }

  function loadHistory() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    } catch (_) {
      return [];
    }
  }

  function renderHistory() {
    const list = loadHistory();
    const reversed = list.slice().reverse();
    const recent = reversed.slice(0, LIST_MAX);
    const listEl = getEl("historyList");
    listEl.innerHTML = recent
      .map(
        (r) =>
          `<li><span class="time">${formatTime(r.time)}</span><span class="score">${r.score}</span></li>`
      )
      .join("");

    const last10 = list.slice(-10);
    const avg10 =
      last10.length ? Math.round(last10.reduce((a, b) => a + b.score, 0) / last10.length) : null;
    const maxScore = list.length ? Math.max(...list.map((r) => r.score)) : null;
    getEl("statRecent10").textContent = avg10 !== null ? "最近10次平均：" + avg10 : "最近10次平均：--";
    getEl("statMax").textContent = maxScore !== null ? "历史最高：" + maxScore : "历史最高：--";

    const chartData = list.slice(-CHART_COUNT).map((r) => r.score);
    drawChart(chartData);
  }

  function formatTime(iso) {
    try {
      const d = new Date(iso);
      return d.toLocaleString("zh-CN", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch (_) {
      return iso;
    }
  }

  function drawChart(scores) {
    const chart = getEl("chart");
    if (!chart || !scores.length) return;
    const w = chart.width;
    const h = chart.height;
    const ctx = chart.getContext("2d");
    ctx.clearRect(0, 0, w, h);
    const min = Math.min(0, ...scores);
    const max = Math.max(100, ...scores);
    const range = max - min || 1;
    const pad = 8;
    const graphW = w - pad * 2;
    const graphH = h - pad * 2;
    ctx.strokeStyle = "rgba(0, 247, 239, 0.85)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    scores.forEach((s, i) => {
      const x = pad + (i / (scores.length - 1 || 1)) * graphW;
      const y = pad + graphH - ((s - min) / range) * graphH;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }

  function onPointerDown(e) {
    if (state !== states.drawing) return;
    e.preventDefault();
    currentPoints = [toCanvasCoords(e.clientX, e.clientY)];
  }

  function onPointerMove(e) {
    if (state !== states.drawing || currentPoints.length === 0) return;
    e.preventDefault();
    currentPoints.push(toCanvasCoords(e.clientX, e.clientY));
    clearCanvas();
    drawRefCircle(0.35);
    drawUserStroke(currentPoints);
  }

  function onPointerUp(e) {
    if (state !== states.drawing || currentPoints.length === 0) return;
    e.preventDefault();
    if (!isValidCircle(currentPoints)) {
      showInvalidTip();
      currentPoints = [];
      redraw();
      return;
    }
    const fit = fitCircle(currentPoints);
    lastScore = roundnessScore(currentPoints, fit);
    lastGrade = getGrade(lastScore);
    lastComment = getComment(lastGrade);
    saveHistory(lastScore);
    showResult();
    renderHistory();
  }

  function onPointerCancel(e) {
    if (state === states.drawing && currentPoints.length > 0) {
      currentPoints = [];
      redraw();
    }
  }

  function bind() {
    getEl("btnStart").addEventListener("click", () => {
      if (state === states.idle || state === states.result) startGame();
    });

    canvas.addEventListener("pointerdown", onPointerDown, { passive: false });
    canvas.addEventListener("pointermove", onPointerMove, { passive: false });
    canvas.addEventListener("pointerup", onPointerUp, { passive: false });
    canvas.addEventListener("pointercancel", onPointerCancel, { passive: false });
    canvas.addEventListener("pointerleave", onPointerUp, { passive: false });
  }

  function run() {
    initCanvas();
    bind();
    renderHistory();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", run);
  } else {
    run();
  }
})();
