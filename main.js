(() => {
  const STORAGE_KEY = "number_picker_history_v1";
  const THEME_KEY = "number_picker_theme_v1";

  const state = {
    soundOn: true,
    fastMode: false,
    sortAsc: false,
    isLottoPreset: false,
    isDrawing: false,
    lastResult: null, // { numbers: number[], bonus: number|null, min: number, max: number }
    usedSessionNumbers: new Set(),
    history: loadHistory(),
    timers: [],
    rollInterval: null,
  };

  // DOM elements
  const minInput = document.getElementById("minInput");
  const maxInput = document.getElementById("maxInput");
  const countInput = document.getElementById("countInput");
  const excludeInput = document.getElementById("excludeInput");
  const allowDupChk = document.getElementById("allowDupChk");
  const excludeHistoryChk = document.getElementById("excludeHistoryChk");
  const bonusChk = document.getElementById("bonusChk");
  const errorBox = document.getElementById("errorBox");

  const presetGrid = document.getElementById("presetGrid");
  const soundBtn = document.getElementById("soundBtn");
  const fastBtn = document.getElementById("fastBtn");
  const sortBtn = document.getElementById("sortBtn");
  const lightModeBtn = document.getElementById("lightModeBtn");
  const darkModeBtn = document.getElementById("darkModeBtn");

  const statusPill = document.getElementById("statusPill");
  const poolInfo = document.getElementById("poolInfo");
  const rollingBox = document.getElementById("rollingBox");
  const rollingNumber = document.getElementById("rollingNumber");
  const placeholderMsg = document.getElementById("placeholderMsg");
  const ballsWrap = document.getElementById("ballsWrap");

  const drawBtn = document.getElementById("drawBtn");
  const copyBtn = document.getElementById("copyBtn");
  const resetStageBtn = document.getElementById("resetStageBtn");
  const statsBar = document.getElementById("statsBar");
  const historyList = document.getElementById("historyList");
  const copyHistoryBtn = document.getElementById("copyHistoryBtn");
  const resetUsedBtn = document.getElementById("resetUsedBtn");
  const clearHistoryBtn = document.getElementById("clearHistoryBtn");
  const contactForm = document.getElementById("contactForm");
  const contactSubmitBtn = document.getElementById("contactSubmitBtn");
  const contactStatus = document.getElementById("contactStatus");
  const toastEl = document.getElementById("toast");

  // --- Theme (White / Dark Mode) ---
  function applyTheme(theme, persist = true) {
    const isDark = theme === "dark";
    document.documentElement.setAttribute("data-theme", isDark ? "dark" : "light");
    lightModeBtn.classList.toggle("active", !isDark);
    lightModeBtn.setAttribute("aria-pressed", String(!isDark));
    darkModeBtn.classList.toggle("active", isDark);
    darkModeBtn.setAttribute("aria-pressed", String(isDark));
    if (persist) {
      try {
        localStorage.setItem(THEME_KEY, isDark ? "dark" : "light");
      } catch {
        // ignore storage errors
      }
    }
  }

  try {
    const savedTheme = localStorage.getItem(THEME_KEY);
    if (savedTheme === "dark" || savedTheme === "light") {
      applyTheme(savedTheme, false);
    } else {
      const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
      applyTheme(prefersDark ? "dark" : "light", false);
    }
  } catch {
    applyTheme("light", false);
  }

  // --- Unbiased Crypto Random ---
  function randomInt(maxExclusive) {
    if (window.crypto && window.crypto.getRandomValues) {
      const buf = new Uint32Array(1);
      const limit = Math.floor(0xffffffff / maxExclusive) * maxExclusive;
      let r;
      do {
        window.crypto.getRandomValues(buf);
        r = buf[0];
      } while (r >= limit);
      return r % maxExclusive;
    }
    return Math.floor(Math.random() * maxExclusive);
  }

  // --- Toast ---
  let toastTimer = null;
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2200);
  }

  // --- Web Audio API Sound Effects ---
  let audioCtx = null;
  function getAudio() {
    if (!state.soundOn) return null;
    try {
      if (!audioCtx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (Ctx) audioCtx = new Ctx();
      }
      if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
      return audioCtx;
    } catch {
      return null;
    }
  }

  function playTick(pitch = 520) {
    const ac = getAudio();
    if (!ac) return;
    try {
      const now = ac.currentTime;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(pitch, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.11, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(now);
      osc.stop(now + 0.13);
    } catch {
      // ignore audio failures
    }
  }

  function playWinChime() {
    const ac = getAudio();
    if (!ac) return;
    try {
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
        const now = ac.currentTime + i * 0.065;
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(0.1, now + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
        osc.connect(gain);
        gain.connect(ac.destination);
        osc.start(now);
        osc.stop(now + 0.32);
      });
    } catch {
      // ignore
    }
  }

  // --- Confetti Canvas ---
  const confettiCanvas = document.getElementById("confettiCanvas");
  const cCtx = confettiCanvas.getContext("2d");
  let particles = [];
  let confettiRunning = false;

  function launchConfetti() {
    confettiCanvas.width = window.innerWidth;
    confettiCanvas.height = window.innerHeight;
    const colors = ["#2563eb", "#f59e0b", "#10b981", "#e11d48", "#8b5cf6", "#38bdf8"];
    particles = Array.from({ length: 70 }, () => ({
      x: window.innerWidth * (0.25 + Math.random() * 0.5),
      y: window.innerHeight * 0.42,
      vx: (Math.random() - 0.5) * 11,
      vy: -Math.random() * 10 - 3,
      size: 6 + Math.random() * 6,
      color: colors[Math.floor(Math.random() * colors.length)],
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 0.25,
      life: 1,
    }));
    if (!confettiRunning) {
      confettiRunning = true;
      requestAnimationFrame(stepConfetti);
    }
  }

  function stepConfetti() {
    cCtx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
    particles = particles.filter((p) => p.life > 0.02);
    for (const p of particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.34;
      p.vx *= 0.99;
      p.rot += p.vRot;
      p.life -= 0.014;
      cCtx.save();
      cCtx.globalAlpha = Math.max(0, p.life);
      cCtx.translate(p.x, p.y);
      cCtx.rotate(p.rot);
      cCtx.fillStyle = p.color;
      cCtx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      cCtx.restore();
    }
    if (particles.length > 0) {
      requestAnimationFrame(stepConfetti);
    } else {
      confettiRunning = false;
      cCtx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
    }
  }

  // --- Ball Color & Rendering ---
  function getBallColorClass(num, min, max) {
    if (state.isLottoPreset || (min === 1 && max === 45)) {
      if (num <= 10) return "c-yellow";
      if (num <= 20) return "c-blue";
      if (num <= 30) return "c-red";
      if (num <= 40) return "c-gray";
      return "c-green";
    }
    const palette = ["c-blue", "c-purple", "c-green", "c-yellow", "c-red"];
    return palette[Math.abs(num) % palette.length];
  }

  function createBall(num, min, max, { small = false, isBonus = false } = {}) {
    const el = document.createElement("span");
    el.className = `ball ${getBallColorClass(num, min, max)}${small ? " sm" : ""}${isBonus ? " bonus" : ""}`;
    el.textContent = num;
    return el;
  }

  function createBonusElement(bonus, min, max) {
    const wrap = document.createElement("div");
    wrap.className = "bonus-wrap";
    wrap.appendChild(createBall(bonus, min, max, { isBonus: true }));
    const tag = document.createElement("span");
    tag.className = "bonus-tag";
    tag.textContent = "보너스";
    wrap.appendChild(tag);
    return wrap;
  }

  // --- Config Validation ---
  function parseExclusions() {
    const raw = excludeInput.value.trim();
    const set = new Set();
    if (!raw) return set;
    raw.split(/[\s,;]+/).forEach((tok) => {
      if (!tok) return;
      const n = Number(tok);
      if (Number.isInteger(n)) set.add(n);
    });
    return set;
  }

  function buildConfig() {
    const min = Number(minInput.value);
    const max = Number(maxInput.value);
    const count = Number(countInput.value);
    const allowDup = allowDupChk.checked;
    const excludeUsed = excludeHistoryChk.checked;
    const includeBonus = bonusChk.checked;

    if (!Number.isInteger(min) || !Number.isInteger(max)) {
      return { error: "시작 번호와 끝 번호는 정수로 입력해 주세요." };
    }
    if (min > max) {
      return { error: "시작 번호는 끝 번호보다 작거나 같아야 합니다." };
    }
    const rangeSize = max - min + 1;
    if (rangeSize > 10000) {
      return { error: "한 번에 설정할 수 있는 범위는 최대 10,000개까지입니다." };
    }
    if (!Number.isInteger(count) || count < 1 || count > 500) {
      return { error: "추첨 개수는 1 ~ 500 사이의 정수로 입력해 주세요." };
    }

    const manualExcluded = parseExclusions();
    const pool = [];
    for (let n = min; n <= max; n++) {
      if (manualExcluded.has(n)) continue;
      if (excludeUsed && state.usedSessionNumbers.has(n)) continue;
      pool.push(n);
    }

    const totalNeeded = allowDup ? 1 : count + (includeBonus ? 1 : 0);
    if (pool.length === 0) {
      return { error: "추첨 가능한 번호가 없습니다. 범위나 제외 설정을 확인해 주세요." };
    }
    if (!allowDup && pool.length < totalNeeded) {
      return {
        error: `중복 없이 ${totalNeeded}개를 뽑으려면 추첨 가능 번호가 부족합니다. (현재 ${pool.length}개 가능)`,
      };
    }

    return { min, max, count, allowDup, includeBonus, pool };
  }

  function refreshPoolPreview() {
    const cfg = buildConfig();
    if (cfg.error) {
      poolInfo.textContent = "설정 확인 필요";
      errorBox.textContent = cfg.error;
      errorBox.classList.add("show");
    } else {
      errorBox.classList.remove("show");
      const usedNote =
        excludeHistoryChk.checked && state.usedSessionNumbers.size > 0
          ? ` (기추첨 ${state.usedSessionNumbers.size}개 제외 중)`
          : "";
      poolInfo.textContent = `추첨 가능 번호: ${cfg.pool.length}개${usedNote}`;
    }
  }

  // --- Draw Execution ---
  function clearPending() {
    while (state.timers.length) clearTimeout(state.timers.pop());
    if (state.rollInterval) {
      clearInterval(state.rollInterval);
      state.rollInterval = null;
    }
  }

  function renderResultBalls(numbers, bonus, min, max) {
    ballsWrap.innerHTML = "";
    ballsWrap.hidden = false;
    const displayNums = state.sortAsc ? numbers.slice().sort((a, b) => a - b) : numbers;
    displayNums.forEach((n) => ballsWrap.appendChild(createBall(n, min, max)));

    if (bonus !== null) {
      const plus = document.createElement("span");
      plus.className = "plus-sep";
      plus.textContent = "+";
      ballsWrap.appendChild(plus);
      ballsWrap.appendChild(createBonusElement(bonus, min, max));
    }
  }

  function pickNumbers(cfg) {
    const pool = cfg.pool.slice();
    const numbers = [];
    for (let i = 0; i < cfg.count; i++) {
      const idx = randomInt(pool.length);
      numbers.push(pool[idx]);
      if (!cfg.allowDup) pool.splice(idx, 1);
    }
    let bonus = null;
    if (cfg.includeBonus) {
      const idx = randomInt(pool.length);
      bonus = pool[idx];
    }
    return { numbers, bonus };
  }

  function startDraw() {
    if (state.isDrawing) return;
    const cfg = buildConfig();
    if (cfg.error) {
      errorBox.textContent = cfg.error;
      errorBox.classList.add("show");
      return;
    }

    clearPending();
    state.isDrawing = true;
    drawBtn.disabled = true;
    copyBtn.disabled = true;
    placeholderMsg.hidden = true;
    ballsWrap.innerHTML = "";
    ballsWrap.hidden = false;

    const { numbers, bonus } = pickNumbers(cfg);
    state.lastResult = { numbers, bonus, min: cfg.min, max: cfg.max };

    if (state.fastMode || cfg.count > 15) {
      rollingBox.classList.remove("active");
      renderResultBalls(numbers, bonus, cfg.min, cfg.max);
      finishDraw(cfg, numbers, bonus);
      return;
    }

    statusPill.textContent = "🎲 추첨 진행 중...";
    statusPill.classList.add("drawing");
    rollingBox.classList.add("active");

    state.rollInterval = setInterval(() => {
      const candidate = cfg.pool[randomInt(cfg.pool.length)];
      rollingNumber.textContent = candidate;
      rollingNumber.className = `rolling-number ${getBallColorClass(candidate, cfg.min, cfg.max)}`;
    }, 55);

    const stepMs = cfg.count === 1 ? 750 : 380;
    const initialWait = 420;

    numbers.forEach((num, idx) => {
      const t = setTimeout(() => {
        ballsWrap.appendChild(createBall(num, cfg.min, cfg.max));
        playTick(480 + (idx % 6) * 65);
      }, initialWait + idx * stepMs);
      state.timers.push(t);
    });

    const afterMainMs = initialWait + numbers.length * stepMs;

    if (bonus !== null) {
      const tb = setTimeout(() => {
        const plus = document.createElement("span");
        plus.className = "plus-sep";
        plus.textContent = "+";
        ballsWrap.appendChild(plus);
        ballsWrap.appendChild(createBonusElement(bonus, cfg.min, cfg.max));
        playTick(880);
      }, afterMainMs + 220);
      state.timers.push(tb);
    }

    const endMs = afterMainMs + (bonus !== null ? 520 : 220);
    const tf = setTimeout(() => {
      clearInterval(state.rollInterval);
      state.rollInterval = null;
      rollingBox.classList.remove("active");
      if (state.sortAsc) {
        renderResultBalls(numbers, bonus, cfg.min, cfg.max);
      }
      finishDraw(cfg, numbers, bonus);
    }, endMs);
    state.timers.push(tf);
  }

  function finishDraw(cfg, numbers, bonus) {
    state.isDrawing = false;
    statusPill.classList.remove("drawing");
    drawBtn.disabled = false;
    copyBtn.disabled = false;
    statusPill.textContent = "🎉 추첨 완료!";
    playWinChime();
    launchConfetti();

    numbers.forEach((n) => state.usedSessionNumbers.add(n));
    if (bonus !== null) state.usedSessionNumbers.add(bonus);

    const displayed = state.sortAsc ? numbers.slice().sort((a, b) => a - b) : numbers;
    addHistory({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ts: Date.now(),
      range: `${cfg.min}~${cfg.max}`,
      min: cfg.min,
      max: cfg.max,
      numbers: displayed,
      bonus,
    });
    refreshPoolPreview();
  }

  // --- History & Statistics ---
  function loadHistory() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveHistory() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.history.slice(0, 40)));
    } catch {
      // ignore
    }
  }

  function addHistory(entry) {
    state.history = [entry, ...state.history].slice(0, 40);
    saveHistory();
    renderHistory();
  }

  function formatTime(ts) {
    const d = new Date(ts);
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    const ss = String(d.getSeconds()).padStart(2, "0");
    return `${hh}:${mm}:${ss}`;
  }

  function formatEntryText(item) {
    const main = item.numbers.join(", ");
    return item.bonus !== null && item.bonus !== undefined
      ? `${main} + 보너스 ${item.bonus}`
      : main;
  }

  async function copyToClipboard(text, message) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(message);
    } catch {
      showToast("클립보드 복사에 실패했습니다.");
    }
  }

  function renderStats() {
    statsBar.innerHTML = "";
    if (state.history.length === 0) return;

    const freq = new Map();
    state.history.forEach((item) => {
      item.numbers.forEach((n) => freq.set(n, (freq.get(n) || 0) + 1));
    });
    const top = Array.from(freq.entries())
      .sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .slice(0, 3);

    const totalChip = document.createElement("div");
    totalChip.className = "stat-chip";
    totalChip.innerHTML = `총 추첨: <strong>${state.history.length}회</strong>`;
    statsBar.appendChild(totalChip);

    if (top.length > 0) {
      const topChip = document.createElement("div");
      topChip.className = "stat-chip";
      const topText = top.map(([num, cnt]) => `${num}번(${cnt}회)`).join(", ");
      topChip.innerHTML = `최다 출현 TOP 3: <strong>${topText}</strong>`;
      statsBar.appendChild(topChip);
    }
  }

  function renderHistory() {
    renderStats();
    historyList.innerHTML = "";
    if (state.history.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-history";
      empty.textContent = "아직 추첨 기록이 없습니다.";
      historyList.appendChild(empty);
      return;
    }

    state.history.forEach((item, idx) => {
      const row = document.createElement("div");
      row.className = "history-item";

      const meta = document.createElement("div");
      meta.className = "history-meta";
      const round = document.createElement("span");
      round.className = "history-round";
      round.textContent = `#${state.history.length - idx}회 추첨`;
      const sub = document.createElement("span");
      sub.className = "history-sub";
      sub.textContent = `${formatTime(item.ts)} · 범위 ${item.range}`;
      meta.appendChild(round);
      meta.appendChild(sub);

      const balls = document.createElement("div");
      balls.className = "history-balls";
      item.numbers.forEach((n) => balls.appendChild(createBall(n, item.min, item.max, { small: true })));
      if (item.bonus !== null && item.bonus !== undefined) {
        const plus = document.createElement("span");
        plus.className = "plus-sep";
        plus.style.fontSize = "0.9rem";
        plus.textContent = "+";
        balls.appendChild(plus);
        balls.appendChild(createBall(item.bonus, item.min, item.max, { small: true, isBonus: true }));
      }

      const actions = document.createElement("div");
      actions.className = "history-item-actions";

      const itemCopyBtn = document.createElement("button");
      itemCopyBtn.type = "button";
      itemCopyBtn.className = "text-btn";
      itemCopyBtn.textContent = "복사";
      itemCopyBtn.addEventListener("click", () => {
        copyToClipboard(formatEntryText(item), `#${state.history.length - idx}회 결과를 복사했습니다.`);
      });

      const itemDelBtn = document.createElement("button");
      itemDelBtn.type = "button";
      itemDelBtn.className = "text-btn danger";
      itemDelBtn.textContent = "삭제";
      itemDelBtn.addEventListener("click", () => {
        state.history.splice(idx, 1);
        saveHistory();
        renderHistory();
      });

      actions.appendChild(itemCopyBtn);
      actions.appendChild(itemDelBtn);

      row.appendChild(meta);
      row.appendChild(balls);
      row.appendChild(actions);
      historyList.appendChild(row);
    });
  }

  // --- Presets ---
  function applyPreset(name) {
    if (state.isDrawing) return;
    presetGrid.querySelectorAll(".preset-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.preset === name);
    });
    state.isLottoPreset = name === "lotto";

    if (name === "custom") {
      minInput.value = 1;
      maxInput.value = 100;
      countInput.value = 1;
      allowDupChk.checked = false;
      bonusChk.checked = false;
    } else if (name === "class") {
      minInput.value = 1;
      maxInput.value = 30;
      countInput.value = 5;
      allowDupChk.checked = false;
      bonusChk.checked = false;
    } else if (name === "lotto") {
      minInput.value = 1;
      maxInput.value = 45;
      countInput.value = 6;
      allowDupChk.checked = false;
      bonusChk.checked = true;
      state.sortAsc = true;
      sortBtn.setAttribute("aria-pressed", "true");
    } else if (name === "shuffle") {
      minInput.value = 1;
      maxInput.value = 10;
      countInput.value = 10;
      allowDupChk.checked = false;
      bonusChk.checked = false;
      state.sortAsc = false;
      sortBtn.setAttribute("aria-pressed", "false");
    }
    refreshPoolPreview();
  }

  // --- Event Listeners ---
  presetGrid.addEventListener("click", (e) => {
    const btn = e.target.closest(".preset-btn");
    if (btn) applyPreset(btn.dataset.preset);
  });

  [minInput, maxInput, countInput, excludeInput, allowDupChk, excludeHistoryChk, bonusChk].forEach((el) => {
    el.addEventListener("input", () => {
      if (el === minInput || el === maxInput || el === countInput) {
        state.isLottoPreset =
          Number(minInput.value) === 1 && Number(maxInput.value) === 45 && Number(countInput.value) === 6;
      }
      refreshPoolPreview();
    });
    el.addEventListener("change", refreshPoolPreview);
  });

  soundBtn.addEventListener("click", () => {
    state.soundOn = !state.soundOn;
    soundBtn.setAttribute("aria-pressed", String(state.soundOn));
    soundBtn.textContent = state.soundOn ? "🔊 효과음" : "🔇 음소거";
  });

  fastBtn.addEventListener("click", () => {
    state.fastMode = !state.fastMode;
    fastBtn.setAttribute("aria-pressed", String(state.fastMode));
  });

  sortBtn.addEventListener("click", () => {
    state.sortAsc = !state.sortAsc;
    sortBtn.setAttribute("aria-pressed", String(state.sortAsc));
    if (state.lastResult && !state.isDrawing) {
      renderResultBalls(
        state.lastResult.numbers,
        state.lastResult.bonus,
        state.lastResult.min,
        state.lastResult.max
      );
    }
  });

  lightModeBtn.addEventListener("click", () => {
    applyTheme("light");
    showToast("화이트 모드로 전환했습니다.");
  });

  darkModeBtn.addEventListener("click", () => {
    applyTheme("dark");
    showToast("다크 모드로 전환했습니다.");
  });

  drawBtn.addEventListener("click", startDraw);

  copyBtn.addEventListener("click", () => {
    if (!state.lastResult) return;
    const nums = state.sortAsc
      ? state.lastResult.numbers.slice().sort((a, b) => a - b)
      : state.lastResult.numbers;
    const text =
      state.lastResult.bonus !== null
        ? `${nums.join(", ")} + 보너스 ${state.lastResult.bonus}`
        : nums.join(", ");
    copyToClipboard(text, "추첨 결과를 복사했습니다!");
  });

  resetStageBtn.addEventListener("click", () => {
    clearPending();
    state.isDrawing = false;
    state.lastResult = null;
    statusPill.classList.remove("drawing");
    drawBtn.disabled = false;
    copyBtn.disabled = true;
    rollingBox.classList.remove("active");
    ballsWrap.innerHTML = "";
    ballsWrap.hidden = true;
    placeholderMsg.hidden = false;
    statusPill.textContent = "✨ 추첨 준비 완료";
  });

  copyHistoryBtn.addEventListener("click", () => {
    if (state.history.length === 0) {
      showToast("복사할 기록이 없습니다.");
      return;
    }
    const text = state.history
      .map((item, idx) => `[#${state.history.length - idx}회 ${formatTime(item.ts)}] ${formatEntryText(item)}`)
      .join("\n");
    copyToClipboard(text, "전체 추첨 기록을 복사했습니다!");
  });

  resetUsedBtn.addEventListener("click", () => {
    state.usedSessionNumbers.clear();
    refreshPoolPreview();
    showToast("이미 뽑힌 번호 제외 목록을 비웠습니다.");
  });

  clearHistoryBtn.addEventListener("click", () => {
    state.history = [];
    saveHistory();
    renderHistory();
    showToast("추첨 기록을 모두 삭제했습니다.");
  });

  // Keyboard shortcut: Space to draw when not typing in inputs/buttons
  document.addEventListener("keydown", (e) => {
    if (e.code !== "Space") return;
    const tag = document.activeElement ? document.activeElement.tagName : "";
    if (["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(tag)) return;
    e.preventDefault();
    startDraw();
  });

  // --- Formspree Partnership Inquiry ---
  if (contactForm) {
    contactForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      contactStatus.className = "contact-status";
      contactStatus.textContent = "";
      contactSubmitBtn.disabled = true;
      const originalLabel = contactSubmitBtn.textContent;
      contactSubmitBtn.textContent = "전송 중...";

      try {
        const res = await fetch(contactForm.action, {
          method: "POST",
          body: new FormData(contactForm),
          headers: { Accept: "application/json" },
        });
        if (res.ok) {
          contactForm.reset();
          contactStatus.className = "contact-status success";
          contactStatus.textContent = "✅ 제휴 문의가 정상적으로 접수되었습니다. 확인 후 회신드리겠습니다.";
          showToast("제휴 문의가 전송되었습니다!");
        } else {
          const data = await res.json().catch(() => null);
          const detail = data && Array.isArray(data.errors)
            ? data.errors.map((err) => err.message).join(", ")
            : "";
          contactStatus.className = "contact-status error";
          contactStatus.textContent = detail
            ? `⚠️ 전송 실패: ${detail}`
            : "⚠️ 전송에 실패했습니다. 입력 내용을 확인해 주세요.";
        }
      } catch {
        contactStatus.className = "contact-status error";
        contactStatus.textContent = "⚠️ 네트워크 오류로 전송하지 못했습니다. 잠시 후 다시 시도해 주세요.";
      } finally {
        contactSubmitBtn.disabled = false;
        contactSubmitBtn.textContent = originalLabel;
      }
    });
  }

  // Init
  refreshPoolPreview();
  renderHistory();
})();
