import {
  applyAnswer,
  chooseBestSpokenAnswerCandidate,
  chooseMission,
  createPerformanceProfile,
  extractSpokenAnswers,
  generateAdditionProblem,
  getDifficulty,
  getFeedback,
  getHitRate,
  getMatchingSpokenAnswers,
  getMissionProgress,
  getRank,
  getRankProgress,
  getShipSize,
  getViewportProfile,
  updatePerformanceProfile
} from "./gameLogic.js?v=mobile-ui-28";

const STORAGE_KEY = "mathx.localBests.v1";
const SOUND_STORAGE_KEY = "mathx.soundEnabled.v1";
const TUNING_STORAGE_KEY = "mathx.tuningSession.v1";
const SCORE_MILESTONES = [50, 100, 200, 400];
const CLEAR_ANIMATION_MS = 520;
const GAME_OVER_RATIO = 0.85;
const VERTICAL_SPAWN_BASE_CHANCE = 0.24;
const VERTICAL_SPAWN_MAX_CHANCE = 0.36;
const VOICE_SEQUENCE_DELAY_MS = 180;

const elements = {
  playfield: document.querySelector("#playfield"),
  startOverlay: document.querySelector("#startOverlay"),
  gameOverOverlay: document.querySelector("#gameOverOverlay"),
  restartButton: document.querySelector("#restartButton"),
  pauseButton: document.querySelector("#pauseButton"),
  soundButton: document.querySelector("#soundButton"),
  answerDisplay: document.querySelector("#answerDisplay"),
  score: document.querySelector("#scoreValue"),
  streak: document.querySelector("#streakValue"),
  best: document.querySelector("#bestValue"),
  rank: document.querySelector("#rankLabel"),
  active: document.querySelector("#activeValue"),
  hitRate: document.querySelector("#hitRateValue"),
  rankMeter: document.querySelector("#rankMeter"),
  missionText: document.querySelector("#missionText"),
  missionProgress: document.querySelector("#missionProgress"),
  dangerFill: document.querySelector("#dangerFill"),
  skyPressureLabel: document.querySelector("#skyPressureLabel"),
  skyPressureValue: document.querySelector("#skyPressureValue"),
  toast: document.querySelector("#toast"),
  keyboardModeButton: document.querySelector("#keyboardModeButton"),
  voiceModeButton: document.querySelector("#voiceModeButton"),
  voiceSupportText: document.querySelector("#voiceSupportText"),
  voiceButton: document.querySelector("#voiceButton"),
  voiceDiagnostics: document.querySelector("#voiceDiagnostics"),
  voiceFallbackInput: document.querySelector("#voiceFallbackInput"),
  voiceKeyboardButton: document.querySelector("#voiceKeyboardButton"),
  voiceStatus: document.querySelector("#voiceStatus"),
  endTitle: document.querySelector("#endTitle"),
  endScore: document.querySelector("#endScore"),
  endStreak: document.querySelector("#endStreak"),
  endHitRate: document.querySelector("#endHitRate"),
  clearButton: document.querySelector("#clearButton"),
  submitButton: document.querySelector("#submitButton")
};

let animationId = null;
let shipId = 1;
let inputValue = "";
let toastTimer = null;
let state = createInitialState();
let bests = loadBests();
let soundEnabled = loadSoundPreference();
let audioContext = null;
let audioMaster = null;
let lastDangerSound = 0;
let inputMode = "keyboard";
let recognition = null;
let isListening = false;
let shouldAutoListen = false;
let pendingVoiceAnswers = [];
let voiceQueueTimer = null;
let lastVoiceCandidates = [];
let lastSelectedVoiceCandidate = null;
let lastVoiceSubmittedAnswer = null;
let lastVoiceSubmittedAt = 0;
let tuningSession = null;
let trackedScoreMilestones = new Set();

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const supportsVoiceInput = Boolean(SpeechRecognition);
const urlParams = new URLSearchParams(window.location.search);
const voiceDebugEnabled = urlParams.has("voiceDebug");
const voiceModeEnabled = voiceDebugEnabled;
const tuningEnabled = urlParams.has("tuning");

function syncViewportHeight() {
  const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
  document.documentElement.style.setProperty("--app-height", `${viewportHeight}px`);
}

function syncGameStatus() {
  document.body.dataset.gameStatus = state.status;
  document.body.dataset.inputMode = inputMode;
}

function loadSoundPreference() {
  try {
    return localStorage.getItem(SOUND_STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

function saveSoundPreference() {
  try {
    localStorage.setItem(SOUND_STORAGE_KEY, soundEnabled ? "on" : "off");
  } catch {
    // Sound still works for the session if local storage is unavailable.
  }
}

function roundMetric(value) {
  return Math.round(value * 100) / 100;
}

function getDifficultyTelemetry(difficulty) {
  return {
    tier: difficulty.tier,
    mathTier: difficulty.mathTier,
    skill: roundMetric(difficulty.skill),
    spawnMs: Math.round(difficulty.spawnMs),
    speed: roundMetric(difficulty.speed),
    growthPerSecond: roundMetric(difficulty.growthPerSecond),
    targetActive: difficulty.targetActive,
    sumMin: difficulty.sumMin,
    sumMax: difficulty.sumMax
  };
}

function getShipTelemetry(ship) {
  return {
    id: ship.id,
    problem: ship.text,
    answer: ship.answer,
    ageMs: Math.round(Math.max(0, state.now - (ship.spawnedAt ?? state.startTime))),
    size: Math.round(ship.size),
    dangerRatio: roundMetric(ship.size / ship.dangerSize),
    axis: ship.axis
  };
}

function getViewportKind() {
  const width = window.innerWidth;
  if (width < 560) return "mobile";
  if (width < 920) return "tablet";
  return "desktop";
}

function trackAnalyticsEvent(name, props = {}) {
  if (typeof window.plausible !== "function") return;

  window.plausible(name, {
    props: {
      viewport: getViewportKind(),
      ...props
    }
  });
}

function summarizeTuningSession(session = tuningSession) {
  const attempts = session?.events.filter((event) => event.type === "attempt") ?? [];
  const correct = attempts.filter((event) => event.matches > 0);
  const wrong = attempts.length - correct.length;
  const reactionTimes = correct
    .map((event) => event.reactionMs)
    .filter((reactionMs) => Number.isFinite(reactionMs));
  const averageReactionMs =
    reactionTimes.length > 0
      ? Math.round(reactionTimes.reduce((sum, reactionMs) => sum + reactionMs, 0) / reactionTimes.length)
      : null;

  return {
    attempts: attempts.length,
    correct: correct.length,
    wrong,
    hitRate: attempts.length > 0 ? Math.round((correct.length / attempts.length) * 100) : 100,
    averageReactionMs,
    finalScore: attempts.at(-1)?.scoreAfter ?? 0,
    finalSkill: attempts.at(-1)?.performanceAfter?.skill ?? 0
  };
}

function persistTuningSession() {
  if (!tuningEnabled || !tuningSession) return;

  syncTuningSnapshot();

  try {
    localStorage.setItem(TUNING_STORAGE_KEY, JSON.stringify(tuningSession));
  } catch {
    // Tuning remains available in memory if local storage is unavailable.
  }
}

function syncTuningSnapshot() {
  if (!tuningEnabled || !tuningSession) return;

  let snapshot = document.querySelector("#mathxTuningSnapshot");
  if (!snapshot) {
    snapshot = document.createElement("script");
    snapshot.id = "mathxTuningSnapshot";
    snapshot.type = "application/json";
    document.body.appendChild(snapshot);
  }
  snapshot.textContent = JSON.stringify(tuningSession);
}

function exposeTuningTools() {
  if (!tuningEnabled) return;

  window.mathxTuning = {
    clear() {
      localStorage.removeItem(TUNING_STORAGE_KEY);
      tuningSession = null;
      return "MathX tuning log cleared";
    },
    data() {
      return tuningSession ?? JSON.parse(localStorage.getItem(TUNING_STORAGE_KEY) ?? "null");
    },
    export() {
      return JSON.stringify(this.data(), null, 2);
    },
    summary() {
      return summarizeTuningSession(this.data());
    }
  };
}

function startTuningSession() {
  if (!tuningEnabled) return;

  tuningSession = {
    id: `mathx-${Date.now()}`,
    version: "mobile-ui-26",
    startedAt: new Date().toISOString(),
    userAgent: navigator.userAgent,
    viewport: {
      width: window.innerWidth,
      height: window.innerHeight
    },
    events: []
  };
  syncTuningSnapshot();
  exposeTuningTools();
  logTuningEvent("session-start", {
    inputMode,
    viewport: tuningSession.viewport
  });
  console.info("[MathX tuning] Logging enabled. Use window.mathxTuning.summary() or export().");
}

function logTuningEvent(type, payload = {}) {
  if (!tuningEnabled || !tuningSession) return;

  const event = {
    type,
    atMs: Math.round(Math.max(0, performance.now() - state.startTime)),
    ...payload
  };
  tuningSession.events.push(event);
  persistTuningSession();
  console.debug(`[MathX tuning] ${JSON.stringify(event)}`);
}

function updateSoundButton() {
  elements.soundButton.classList.toggle("is-muted", !soundEnabled);
  elements.soundButton.setAttribute("aria-label", soundEnabled ? "Turn sound off" : "Turn sound on");
  elements.soundButton.title = soundEnabled ? "Sound on" : "Sound off";
}

function getAudioContext() {
  if (!soundEnabled) return null;

  const AudioEngine = window.AudioContext || window.webkitAudioContext;
  if (!AudioEngine) return null;

  if (!audioContext) {
    audioContext = new AudioEngine();
    audioMaster = audioContext.createGain();
    audioMaster.gain.value = 0.13;
    audioMaster.connect(audioContext.destination);
  }

  if (audioContext.state === "suspended") {
    audioContext.resume().catch(() => {});
  }

  return audioContext;
}

function playTone({ frequency, endFrequency, start = 0, duration = 0.12, gain = 0.42, type = "sine" }) {
  const context = getAudioContext();
  if (!context || !audioMaster) return;

  const oscillator = context.createOscillator();
  const envelope = context.createGain();
  const startsAt = context.currentTime + start;
  const endsAt = startsAt + duration;

  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, startsAt);
  if (endFrequency) {
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, endFrequency), endsAt);
  }

  envelope.gain.setValueAtTime(0.0001, startsAt);
  envelope.gain.exponentialRampToValueAtTime(gain, startsAt + 0.018);
  envelope.gain.exponentialRampToValueAtTime(0.0001, endsAt);

  oscillator.connect(envelope);
  envelope.connect(audioMaster);
  oscillator.start(startsAt);
  oscillator.stop(endsAt + 0.03);
}

function playSound(name) {
  if (!soundEnabled) return;

  if (name === "start") {
    playTone({ frequency: 220, endFrequency: 440, duration: 0.16, gain: 0.34, type: "triangle" });
    playTone({ frequency: 660, start: 0.09, duration: 0.11, gain: 0.22, type: "sine" });
    return;
  }

  if (name === "correct") {
    playTone({ frequency: 660, duration: 0.08, gain: 0.28, type: "triangle" });
    playTone({ frequency: 990, start: 0.055, duration: 0.1, gain: 0.22, type: "sine" });
    return;
  }

  if (name === "combo") {
    playTone({ frequency: 523, duration: 0.11, gain: 0.24, type: "triangle" });
    playTone({ frequency: 659, start: 0.045, duration: 0.12, gain: 0.22, type: "triangle" });
    playTone({ frequency: 880, start: 0.09, duration: 0.13, gain: 0.2, type: "sine" });
    return;
  }

  if (name === "save") {
    playTone({ frequency: 220, endFrequency: 660, duration: 0.2, gain: 0.28, type: "triangle" });
    playTone({ frequency: 880, start: 0.11, duration: 0.12, gain: 0.2, type: "sine" });
    return;
  }

  if (name === "wrong") {
    playTone({ frequency: 150, endFrequency: 92, duration: 0.16, gain: 0.24, type: "sawtooth" });
    return;
  }

  if (name === "danger") {
    if (performance.now() - lastDangerSound < 900) return;
    lastDangerSound = performance.now();
    playTone({ frequency: 184, duration: 0.1, gain: 0.18, type: "square" });
    playTone({ frequency: 184, start: 0.16, duration: 0.1, gain: 0.16, type: "square" });
    return;
  }

  if (name === "mission") {
    playTone({ frequency: 784, duration: 0.08, gain: 0.22, type: "triangle" });
    playTone({ frequency: 988, start: 0.06, duration: 0.09, gain: 0.2, type: "triangle" });
    playTone({ frequency: 1175, start: 0.13, duration: 0.16, gain: 0.18, type: "sine" });
    return;
  }

  if (name === "gameover") {
    playTone({ frequency: 392, endFrequency: 196, duration: 0.24, gain: 0.22, type: "triangle" });
    playTone({ frequency: 247, endFrequency: 123, start: 0.12, duration: 0.26, gain: 0.18, type: "sine" });
    return;
  }

  if (name === "toggle") {
    playTone({ frequency: 760, duration: 0.07, gain: 0.18, type: "sine" });
  }
}

function toggleSound() {
  soundEnabled = !soundEnabled;
  saveSoundPreference();
  updateSoundButton();
  showToast(soundEnabled ? "Sound on" : "Sound off");

  if (soundEnabled) {
    playSound("toggle");
  }
}

function createInitialState() {
  const now = performance.now();

  return {
    status: "idle",
    now,
    startTime: now,
    lastFrame: now,
    lastSpawn: 0,
    score: 0,
    streak: 0,
    bestStreak: 0,
    clears: 0,
    attempts: 0,
    correctAttempts: 0,
    saves: 0,
    lastCombo: 0,
    performance: createPerformanceProfile(),
    completedMissions: 0,
    mission: chooseMission(0),
    ships: []
  };
}

function loadBests() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? {};
    return {
      score: stored.score ?? 0,
      streak: stored.streak ?? 0,
      hitRate: stored.hitRate ?? stored.accuracy ?? 0
    };
  } catch {
    return { score: 0, streak: 0, hitRate: 0 };
  }
}

function saveBests() {
  const hitRate = getHitRate(state.correctAttempts, state.attempts);
  bests = {
    score: Math.max(bests.score, state.score),
    streak: Math.max(bests.streak, state.bestStreak),
    hitRate: Math.max(bests.hitRate, hitRate)
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(bests));
}

function startGame(mode = inputMode) {
  const normalizedMode = mode === "voice" || mode === "keyboard" ? mode : inputMode;
  const requestedMode = normalizedMode === "voice" && !voiceModeEnabled ? "keyboard" : normalizedMode;
  inputMode = requestedMode;
  shouldAutoListen = false;
  clearVoiceAnswerQueue();
  pendingVoiceAnswers = [];
  lastVoiceSubmittedAnswer = null;
  lastVoiceSubmittedAt = 0;
  state = createInitialState();
  trackedScoreMilestones = new Set();
  startTuningSession();
  shipId = 1;
  inputValue = "";
  state.status = "running";
  syncGameStatus();
  playSound("start");
  elements.playfield.innerHTML = "";
  elements.startOverlay.classList.add("hidden");
  elements.gameOverOverlay.classList.add("hidden");
  updateAnswerDisplay();
  updateInputModeUi();
  updateHud();
  trackAnalyticsEvent("Game Start", { input: inputMode });
  spawnShip();
  updateVoiceDiagnostics([]);
  if (animationId) cancelAnimationFrame(animationId);
  state.lastFrame = performance.now();
  animationId = requestAnimationFrame(tick);

  if (inputMode === "voice") {
    elements.voiceStatus.textContent = supportsVoiceInput ? "Tap mic and say answer" : "Use phone dictation";
  }
}

function endGame(reason = "overload") {
  if (state.status === "ended") return;
  logTuningEvent("game-end", {
    reason,
    score: state.score,
    streak: state.streak,
    clears: state.clears,
    attempts: state.attempts,
    performance: state.performance,
    summary: summarizeTuningSession()
  });
  stopVoiceListening();
  clearVoiceAnswerQueue();
  state.status = "ended";
  syncGameStatus();
  playSound("gameover");
  saveBests();
  if (animationId) cancelAnimationFrame(animationId);

  elements.endTitle.textContent = reason === "giant" ? "That ship filled the sky." : "The sky got crowded.";
  elements.endScore.textContent = String(state.score);
  elements.endStreak.textContent = String(state.bestStreak);
  elements.endHitRate.textContent = `${getHitRate(state.correctAttempts, state.attempts)}%`;
  elements.gameOverOverlay.classList.remove("hidden");
  updateHud();
  trackAnalyticsEvent("Game Over", {
    reason,
    input: inputMode,
    score: state.score,
    clears: state.clears,
    attempts: state.attempts,
    correctAttempts: state.correctAttempts,
    hitRate: getHitRate(state.correctAttempts, state.attempts),
    streak: state.bestStreak
  });
}

function togglePause() {
  if (state.status === "idle") return;
  if (state.status === "ended") {
    startGame();
    return;
  }

  state.status = state.status === "paused" ? "running" : "paused";
  syncGameStatus();
  elements.pauseButton.setAttribute("aria-label", state.status === "paused" ? "Resume game" : "Pause game");
  elements.pauseButton.title = state.status === "paused" ? "Resume" : "Pause";
  elements.pauseButton.querySelector("span").textContent = state.status === "paused" ? "▶" : "II";

  if (state.status === "running") {
    playSound("start");
    state.lastFrame = performance.now();
    animationId = requestAnimationFrame(tick);
    showToast("Back in orbit");
    if (inputMode === "voice") {
      shouldAutoListen = true;
      startVoiceListening();
    }
  } else {
    playSound("toggle");
    stopVoiceListening();
    if (animationId) cancelAnimationFrame(animationId);
    showToast("Paused");
  }
}

function tick(now) {
  if (state.status !== "running") return;

  const delta = Math.min(48, now - state.lastFrame);
  state.now = now;
  state.lastFrame = now;

  const field = getFieldMetrics();
  const profile = getViewportProfile(field.width);
  const difficulty = getDifficulty(state.clears, state.streak, getElapsedSeconds(now), state.score, state.performance);
  const activeShips = state.ships.filter((ship) => ship.state === "active");

  if (
    now - state.lastSpawn > difficulty.spawnMs &&
    activeShips.length < Math.min(profile.overload - 1, difficulty.targetActive)
  ) {
    spawnShip();
  }

  state.ships = state.ships
    .map((ship) => updateShip(ship, delta, difficulty, field))
    .filter((ship) => ship.state !== "removed");

  renderShips();
  checkGameOver(profile);
  updateHud();

  animationId = requestAnimationFrame(tick);
}

function updateShip(ship, delta, difficulty, field) {
  if (ship.state === "clearing") {
    if (state.now - ship.clearedAt > CLEAR_ANIMATION_MS) {
      ship.element?.remove();
      return { ...ship, state: "removed" };
    }
    return ship;
  }

  const seconds = delta / 1000;
  const wave = Math.sin((state.now + ship.phase) / 820) * ship.drift;

  if (ship.axis === "vertical") {
    const nextY = ship.y + ship.vy * seconds;
    const y = nextY > field.height + ship.size * 0.45 ? -ship.size * 0.45 : nextY;
    const x = Math.max(8, Math.min(field.width - ship.size - 8, ship.baseX + wave));

    return {
      ...ship,
      x,
      y,
      size: ship.size + difficulty.growthPerSecond * seconds,
      bumped: false
    };
  }

  const nextX = ship.x + ship.vx * seconds;
  let vx = ship.vx;
  let x = nextX;

  if (nextX < 8 || nextX + ship.size > field.width - 8) {
    vx = -vx;
    x = Math.max(8, Math.min(field.width - ship.size - 8, nextX));
  }

  return {
    ...ship,
    x,
    y: ship.baseY + wave,
    vx,
    size: ship.size + difficulty.growthPerSecond * seconds,
    bumped: false
  };
}

function getLaneCenter(index, laneCount, min, max) {
  if (laneCount <= 1) return (min + max) / 2;
  return min + (index / (laneCount - 1)) * (max - min);
}

function getShipLaneCenter(ship, axis) {
  return axis === "vertical" ? ship.x + ship.size * 0.5 : ship.y + ship.size * 0.31;
}

function getLaneCrowdingScore(axis, laneCenter, laneSpacing, size) {
  return state.ships
    .filter((ship) => ship.state === "active")
    .reduce((score, ship) => {
      const distance = Math.abs(getShipLaneCenter(ship, axis) - laneCenter);
      const dangerRatio = ship.size / ship.dangerSize;
      const influence = Math.max(laneSpacing, (ship.size + size) * 0.42);
      const crowding = Math.max(0, 1 - distance / influence);
      const sameAxisPenalty = ship.axis === axis ? 0.55 : 0;
      const dangerPenalty = dangerRatio * 1.8;

      return score + crowding * (1.2 + sameAxisPenalty + dangerPenalty);
    }, 0);
}

function chooseSpawnLane(axis, laneCount, field, size) {
  const isVertical = axis === "vertical";
  const min = isVertical ? 18 + size * 0.5 : 34 + size * 0.31;
  const max = isVertical
    ? Math.max(min, field.width - 18 - size * 0.5)
    : Math.max(min, field.height - 28 - size * 0.31);
  const laneSpacing = laneCount <= 1 ? max - min : (max - min) / (laneCount - 1);
  const scored = Array.from({ length: laneCount }, (_, lane) => {
    const center = getLaneCenter(lane, laneCount, min, max);
    return {
      lane,
      center,
      score: getLaneCrowdingScore(axis, center, Math.max(72, laneSpacing), size) + Math.random() * 0.18
    };
  }).sort((first, second) => first.score - second.score);

  const best = scored.slice(0, Math.min(3, scored.length));
  return best[Math.floor(Math.random() * best.length)];
}

function spawnShip() {
  const field = getFieldMetrics();
  if (field.width <= 0 || field.height <= 0) return;

  const profile = getViewportProfile(field.width);
  const difficulty = getDifficulty(
    state.clears,
    state.streak,
    getElapsedSeconds(state.now),
    state.score,
    state.performance
  );
  const activeAnswers = state.ships.filter((ship) => ship.state === "active").map((ship) => ship.answer);
  const problem = generateAdditionProblem(difficulty, activeAnswers);
  const size = getShipSize(difficulty, profile);
  const verticalChance = Math.min(
    VERTICAL_SPAWN_MAX_CHANCE,
    VERTICAL_SPAWN_BASE_CHANCE + difficulty.tier * 0.025
  );
  const axis = field.height > 260 && Math.random() < verticalChance ? "vertical" : "horizontal";
  const isVertical = axis === "vertical";
  const horizontalLanes = Math.max(3, Math.floor(field.height / 104));
  const verticalLanes = Math.max(3, Math.floor(field.width / 132));
  const spawnLane = chooseSpawnLane(axis, isVertical ? verticalLanes : horizontalLanes, field, size);
  const lane = spawnLane.lane;
  const baseY = isVertical ? -size * 0.28 : spawnLane.center - size * 0.31;
  const baseX = isVertical ? spawnLane.center - size * 0.5 : 0;
  const fromLeft = Math.random() > 0.5;
  const x = isVertical
    ? Math.max(8, Math.min(field.width - size - 8, baseX))
    : fromLeft
      ? -size * 0.2
      : field.width - size * 0.8;
  const vx = isVertical ? 0 : (fromLeft ? 1 : -1) * (difficulty.speed + Math.random() * 18);
  const vy = isVertical ? difficulty.speed * 0.74 + Math.random() * 14 : 0;
  const dangerSize = field.width * GAME_OVER_RATIO;
  const element = document.createElement("div");
  const trail = document.createElement("span");
  const hull = document.createElement("span");
  const finTop = document.createElement("span");
  const finBottom = document.createElement("span");
  const window = document.createElement("span");
  const lockRing = document.createElement("span");
  const problemLabel = document.createElement("span");

  element.className = "ship";
  element.setAttribute("aria-label", `Spacecraft problem ${problem.text}`);
  trail.className = "ship-trail";
  hull.className = "ship-hull";
  finTop.className = "ship-fin ship-fin-top";
  finBottom.className = "ship-fin ship-fin-bottom";
  window.className = "ship-window";
  lockRing.className = "lock-ring";
  problemLabel.className = "ship-problem";
  problemLabel.textContent = problem.text;
  element.appendChild(trail);
  element.appendChild(finTop);
  element.appendChild(finBottom);
  element.appendChild(hull);
  element.appendChild(window);
  element.appendChild(lockRing);
  element.appendChild(problemLabel);
  elements.playfield.appendChild(element);

  state.ships.push({
    id: shipId++,
    ...problem,
    axis,
    lane,
    x,
    y: baseY,
    baseX,
    baseY,
    vx,
    vy,
    drift: 8 + Math.random() * 16,
    phase: Math.random() * 1000,
    size,
    startSize: size,
    dangerSize,
    spawnedAt: state.now,
    state: "active",
    element,
    clearedAt: 0,
    bumped: false
  });

  logTuningEvent("spawn", {
    shipId: shipId - 1,
    problem: problem.text,
    answer: problem.answer,
    axis,
    lane,
    size: Math.round(size),
    activeCount: state.ships.filter((ship) => ship.state === "active").length,
    difficulty: getDifficultyTelemetry(difficulty)
  });

  state.lastSpawn = state.now;
  updateVoiceDiagnostics();
}

function renderShips() {
  for (const ship of state.ships) {
    if (!ship.element || ship.state === "removed") continue;

    const dangerRatio = ship.size / ship.dangerSize;
    const isLocked = hasInputAnswer() && ship.state === "active" && ship.answer === Number(inputValue);
    const layerBoost = (isLocked ? 2200 : 0) + (ship.state === "clearing" ? 3200 : 0);
    const dangerLayer = Math.round(dangerRatio * 1400 + ship.size);
    const tilt =
      ship.axis === "vertical"
        ? Math.sin((state.now + ship.phase) / 700) * 3
        : Math.max(-9, Math.min(9, ship.vx / 5));

    ship.element.style.zIndex = String(10 + dangerLayer + layerBoost);
    ship.element.style.setProperty("--x", `${ship.x}px`);
    ship.element.style.setProperty("--y", `${ship.y}px`);
    ship.element.style.setProperty("--size", `${ship.size}px`);
    ship.element.style.setProperty("--scale", ship.state === "clearing" ? "1" : "1");
    ship.element.style.setProperty("--tilt", `${tilt}deg`);
    ship.element.style.setProperty("--dir", ship.axis === "vertical" || ship.vx >= 0 ? "1" : "-1");
    ship.element.classList.toggle("clearing", ship.state === "clearing");
    ship.element.classList.toggle("danger", dangerRatio > 0.68);
    ship.element.classList.toggle("critical", dangerRatio > 0.78);
    ship.element.classList.toggle("locked", isLocked);
    ship.element.classList.toggle("moving-left", ship.axis !== "vertical" && ship.vx < 0);
    ship.element.classList.toggle("moving-down", ship.axis === "vertical");

    if (ship.state === "active" && dangerRatio > 0.72 && !ship.audioWarned) {
      ship.audioWarned = true;
      playSound("danger");
    }

    if (ship.bumped) {
      ship.element.classList.remove("wrong-pulse");
      void ship.element.offsetWidth;
      ship.element.classList.add("wrong-pulse");
    }
  }
}

function checkGameOver(profile) {
  const activeShips = state.ships.filter((ship) => ship.state === "active");
  if (activeShips.length >= profile.overload) {
    endGame("overload");
    return;
  }

  if (activeShips.some((ship) => ship.size >= ship.dangerSize)) {
    endGame("giant");
  }
}

function getAverageReactionMs(matches) {
  if (matches.length === 0) return null;

  const total = matches.reduce(
    (sum, ship) => sum + Math.max(0, state.now - (ship.spawnedAt ?? state.startTime)),
    0
  );
  return total / matches.length;
}

function submitAnswer() {
  if (state.status === "idle") {
    return;
  }

  if (state.status !== "running" || inputValue.length === 0) return;

  const answer = Number(inputValue);
  const beforeShips = state.ships;
  const activeShipsBefore = beforeShips.filter((ship) => ship.state === "active");
  const matches = activeShipsBefore.filter((ship) => ship.answer === answer);
  const closeSave = matches.some((ship) => ship.size / ship.dangerSize >= 0.72);
  const activeCount = activeShipsBefore.length;
  const reactionMs = getAverageReactionMs(matches);
  const difficultyBefore = getDifficulty(
    state.clears,
    state.streak,
    getElapsedSeconds(state.now),
    state.score,
    state.performance
  );
  const performanceBefore = { ...state.performance };

  markClearingShips(matches, closeSave);
  state = {
    ...state,
    performance: updatePerformanceProfile(state.performance, {
      matches: matches.length,
      reactionMs,
      activeCount
    })
  };
  state = applyAnswer(state, answer);
  trackScoreMilestones();
  const difficultyAfter = getDifficulty(
    state.clears,
    state.streak,
    getElapsedSeconds(state.now),
    state.score,
    state.performance
  );
  logTuningEvent("attempt", {
    answer,
    matches: matches.length,
    reactionMs: reactionMs === null ? null : Math.round(reactionMs),
    activeCount,
    activeShips: activeShipsBefore.map(getShipTelemetry),
    matchedShips: matches.map(getShipTelemetry),
    scoreBefore: state.score - matches.length * 4,
    scoreAfter: state.score,
    streakAfter: state.streak,
    clearsAfter: state.clears,
    performanceBefore,
    performanceAfter: state.performance,
    difficultyBefore: getDifficultyTelemetry(difficultyBefore),
    difficultyAfter: getDifficultyTelemetry(difficultyAfter)
  });
  inputValue = "";

  const progress = getMissionProgress(state.mission, state);
  const missionComplete = progress >= state.mission.target;
  showToast(getFeedback({ matches: matches.length, closeSave, missionComplete }));
  showClearRewards(matches, closeSave);

  if (missionComplete) {
    playSound("mission");
  } else if (closeSave) {
    playSound("save");
  } else if (matches.length > 1) {
    playSound("combo");
  } else if (matches.length === 1) {
    playSound("correct");
  } else {
    playSound("wrong");
  }

  if (missionComplete) {
    state.completedMissions += 1;
    state.mission = chooseMission(state.completedMissions);
  }

  updateAnswerDisplay();
  updateHud();
  updateVoiceDiagnostics();
}

function trackScoreMilestones() {
  for (const milestone of SCORE_MILESTONES) {
    if (trackedScoreMilestones.has(milestone) || state.score < milestone) continue;

    trackedScoreMilestones.add(milestone);
    trackAnalyticsEvent("Score Milestone", {
      score: milestone,
      input: inputMode
    });
  }
}

function appendDigit(digit) {
  if (state.status === "idle") {
    return;
  }

  if (state.status !== "running") return;
  inputValue = `${inputValue}${digit}`.slice(0, 3).replace(/^0+(?=\d)/, "");
  updateAnswerDisplay();
  updateLockOn();
}

function clearInput() {
  inputValue = "";
  updateAnswerDisplay();
  updateLockOn();
}

function updateAnswerDisplay() {
  elements.answerDisplay.textContent = inputValue || "0";
  elements.answerDisplay.classList.toggle("has-lock", getLockedShips().length > 0);
}

function updateInputModeUi() {
  syncGameStatus();
  const hasStarted = state.status !== "idle";

  elements.voiceModeButton.hidden = !voiceModeEnabled;
  elements.voiceModeButton.parentElement.classList.toggle("has-voice", voiceModeEnabled);
  elements.voiceModeButton.parentElement.classList.toggle("keyboard-only", !voiceModeEnabled);
  elements.keyboardModeButton.classList.toggle("is-selected", hasStarted && inputMode === "keyboard");
  elements.voiceModeButton.classList.toggle("is-selected", hasStarted && inputMode === "voice");
  elements.voiceButton.classList.toggle("is-listening", isListening);
  elements.voiceButton.hidden = !supportsVoiceInput;
  elements.voiceButton.setAttribute("aria-pressed", isListening ? "true" : "false");
  elements.voiceButton.setAttribute("aria-label", isListening ? "Stop listening" : "Listen for answer");

  elements.voiceSupportText.classList.toggle("hidden", !voiceDebugEnabled || supportsVoiceInput);
  elements.voiceDiagnostics.classList.toggle("hidden", !voiceDebugEnabled);
}

function createRecognition() {
  if (!supportsVoiceInput) return null;
  if (recognition) return recognition;

  recognition = new SpeechRecognition();
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.maxAlternatives = 3;
  recognition.lang = navigator.language || "en-US";

  recognition.addEventListener("start", () => {
    isListening = true;
    pendingVoiceAnswers = [];
    clearVoiceInputPreview();
    elements.voiceFallbackInput.value = "";
    elements.voiceStatus.textContent = "Listening";
    updateInputModeUi();
  });

  recognition.addEventListener("result", (event) => {
    const matches = getSpokenAnswerMatches(event);
    const bestMatch = chooseBestSpokenAnswerCandidate(matches, getActiveAnswers());
    updateVoiceDiagnostics(matches, bestMatch);

    if (!bestMatch) {
      elements.voiceStatus.textContent = "Say a number";
      return;
    }

    const matchingAnswers = getMatchingSpokenAnswers(
      bestMatch.answers,
      getActiveAnswers(),
      getRecentVoiceSubmittedAnswer()
    );
    pendingVoiceAnswers = matchingAnswers;
    if (matchingAnswers.length > 0) {
      inputValue = String(matchingAnswers[0]);
      updateAnswerDisplay();
      updateLockOn();
    } else {
      rejectVoiceAnswers(bestMatch.answers);
    }
    elements.voiceStatus.textContent =
      matchingAnswers.length > 0
        ? `Heard ${matchingAnswers.join(", ")}`
        : `Heard ${bestMatch.answers.join(", ")}, no target`;

    if (bestMatch.isFinal) {
      acceptVoiceAnswers(bestMatch.answers, { requireActiveMatch: true });
    }
  });

  recognition.addEventListener("error", (event) => {
    isListening = false;
    if (event.error === "not-allowed" || event.error === "service-not-allowed") {
      shouldAutoListen = false;
      elements.voiceStatus.textContent = "Microphone blocked";
    } else {
      elements.voiceStatus.textContent = "Tap mic to retry";
    }
    updateInputModeUi();
  });

  recognition.addEventListener("end", () => {
    isListening = false;
    updateInputModeUi();

    if (pendingVoiceAnswers.length > 0 && inputMode === "voice" && state.status === "running") {
      acceptVoiceAnswers(pendingVoiceAnswers);
      pendingVoiceAnswers = [];
    }

    if (shouldAutoListen && inputMode === "voice" && state.status === "running") {
      window.setTimeout(startVoiceListening, 260);
    }
  });

  return recognition;
}

function startVoiceListening() {
  if (inputMode !== "voice" || state.status !== "running" || isListening) return;

  if (!supportsVoiceInput) {
    elements.voiceStatus.textContent = "Voice not available";
    return;
  }

  const listener = createRecognition();
  if (!listener) return;

  try {
    listener.start();
  } catch {
    elements.voiceStatus.textContent = "Tap mic to retry";
    isListening = false;
    updateInputModeUi();
  }
}

function stopVoiceListening() {
  shouldAutoListen = false;
  pendingVoiceAnswers = [];
  if (!recognition || !isListening) return;

  try {
    recognition.stop();
  } catch {
    isListening = false;
  }

  updateInputModeUi();
}

function toggleVoiceListening() {
  if (inputMode !== "voice") return;

  if (isListening) {
    stopVoiceListening();
    elements.voiceStatus.textContent = "Paused listening";
    return;
  }

  shouldAutoListen = true;
  startVoiceListening();
}

function acceptVoiceAnswers(answers, options = {}) {
  const heardAnswers = answers.filter((answer) => Number.isFinite(answer)).slice(0, 6);
  const queuedAnswers = options.requireActiveMatch
    ? getMatchingSpokenAnswers(heardAnswers, getActiveAnswers(), getRecentVoiceSubmittedAnswer())
    : heardAnswers;

  if (queuedAnswers.length === 0 && heardAnswers.length > 0) {
    pendingVoiceAnswers = [];
    clearVoiceAnswerQueue();
    rejectVoiceAnswers(heardAnswers);
    return;
  }

  if (queuedAnswers.length === 0) return;

  pendingVoiceAnswers = [];
  clearVoiceAnswerQueue();
  submitNextVoiceAnswer(queuedAnswers);
}

function submitNextVoiceAnswer(answers) {
  if (inputMode !== "voice" || state.status !== "running" || answers.length === 0) return;

  const [answer, ...remainingAnswers] = answers;
  inputValue = String(answer);
  updateAnswerDisplay();
  updateLockOn();
  submitAnswer();
  lastVoiceSubmittedAnswer = answer;
  lastVoiceSubmittedAt = performance.now();
  elements.voiceFallbackInput.value = "";
  elements.voiceStatus.textContent =
    remainingAnswers.length > 0 ? `Submitted ${answer}, next ${remainingAnswers[0]}` : `Submitted ${answer}`;

  if (remainingAnswers.length > 0) {
    voiceQueueTimer = window.setTimeout(() => submitNextVoiceAnswer(remainingAnswers), VOICE_SEQUENCE_DELAY_MS);
  } else {
    voiceQueueTimer = null;
  }
}

function clearVoiceAnswerQueue() {
  if (!voiceQueueTimer) return;
  window.clearTimeout(voiceQueueTimer);
  voiceQueueTimer = null;
}

function clearVoiceInputPreview() {
  inputValue = "";
  updateAnswerDisplay();
  updateLockOn();
}

function rejectVoiceAnswers(heardAnswers) {
  clearVoiceInputPreview();
  elements.voiceFallbackInput.value = "";
  elements.voiceStatus.textContent = `Heard ${heardAnswers.join(", ")}, no matching ship`;

  // Some mobile speech/dictation paths emit one final value after the visible status update.
  window.requestAnimationFrame(clearVoiceInputPreview);
  window.setTimeout(clearVoiceInputPreview, 120);
}

function getRecentVoiceSubmittedAnswer() {
  return performance.now() - lastVoiceSubmittedAt < 3200 ? lastVoiceSubmittedAnswer : null;
}

function handleVoiceFallbackInput() {
  if (inputMode !== "voice" || state.status !== "running") return;

  const answers = extractSpokenAnswers(elements.voiceFallbackInput.value, getVoiceMaxExpectedAnswer());
  if (answers.length === 0) return;

  acceptVoiceAnswers(answers, { requireActiveMatch: true });
}

function switchToKeyboardMode() {
  stopVoiceListening();
  inputMode = "keyboard";
  updateInputModeUi();
  showToast("Keyboard mode");
}

function getVoiceMaxExpectedAnswer() {
  return getDifficulty(state.clears, state.streak, getElapsedSeconds(), state.score, state.performance).sumMax;
}

function getActiveAnswers() {
  return state.ships.filter((ship) => ship.state === "active").map((ship) => ship.answer);
}

function updateVoiceDiagnostics(candidates = lastVoiceCandidates, selectedCandidate = lastSelectedVoiceCandidate) {
  if (!voiceDebugEnabled) return;

  lastVoiceCandidates = candidates;
  lastSelectedVoiceCandidate = selectedCandidate;
  const activeAnswers = getActiveAnswers();
  const rows = candidates.slice(0, 6).map((candidate, index) => {
    const marker = index === selectedCandidate?.candidateIndex ? "*" : "-";
    const stateLabel = candidate.isFinal ? "final" : "interim";
    const confidence = `${Math.round((candidate.confidence ?? 0) * 100)}%`;
    const answers = candidate.answers.length > 0 ? candidate.answers.join(", ") : "none";
    return `${marker} ${stateLabel} ${confidence}: "${candidate.transcript}" -> ${answers}`;
  });

  elements.voiceDiagnostics.textContent = [
    `lang: ${recognition?.lang ?? navigator.language ?? "default"}`,
    `active: ${activeAnswers.length > 0 ? activeAnswers.join(", ") : "none"}`,
    ...rows
  ].join("\n");
}

function getSpokenAnswerMatches(event) {
  return Array.from(event.results)
    .slice(event.resultIndex)
    .flatMap((result) =>
      Array.from(result).map((alternative) => ({
        answers: extractSpokenAnswers(alternative.transcript, getVoiceMaxExpectedAnswer()),
        confidence: alternative.confidence,
        isFinal: result.isFinal,
        transcript: alternative.transcript
      }))
    );
}

function hasInputAnswer() {
  return inputValue.length > 0;
}

function getLockedShips() {
  if (!hasInputAnswer()) return [];
  const answer = Number(inputValue);
  return state.ships.filter((ship) => ship.state === "active" && ship.answer === answer);
}

function updateLockOn() {
  const lockedIds = new Set(getLockedShips().map((ship) => ship.id));

  for (const ship of state.ships) {
    if (!ship.element) continue;
    ship.element.classList.toggle("locked", lockedIds.has(ship.id));
  }
}

function markClearingShips(matches, closeSave) {
  for (const ship of matches) {
    ship.element?.classList.toggle("combo-clear", matches.length > 1);
    ship.element?.classList.toggle("close-save", closeSave);
  }
}

function showClearRewards(matches, closeSave) {
  if (matches.length === 0) return;

  for (const ship of matches) {
    createScoreChip("+4", ship.x + ship.size * 0.52, ship.y + ship.size * 0.2, "single");
  }

  if (matches.length > 1) {
    const center = matches.reduce(
      (point, ship) => ({
        x: point.x + ship.x + ship.size * 0.5,
        y: point.y + ship.y + ship.size * 0.18
      }),
      { x: 0, y: 0 }
    );

    createScoreChip(`+${matches.length * 4} combo`, center.x / matches.length, center.y / matches.length, "combo");
  }

  if (closeSave) {
    const ship = matches.reduce((largest, candidate) =>
      candidate.size / candidate.dangerSize > largest.size / largest.dangerSize ? candidate : largest
    );
    createScoreChip("close save", ship.x + ship.size * 0.45, ship.y - 12, "save");
  }
}

function createScoreChip(text, x, y, variant = "single") {
  const chip = document.createElement("span");
  chip.className = `score-chip ${variant}`;
  chip.textContent = text;
  chip.style.left = `${x}px`;
  chip.style.top = `${y}px`;
  elements.playfield.appendChild(chip);
  chip.addEventListener("animationend", () => chip.remove(), { once: true });
}

function updateHud() {
  const activeShips = state.ships.filter((ship) => ship.state === "active");
  const largestDanger = activeShips.reduce((max, ship) => Math.max(max, ship.size / ship.dangerSize), 0);
  const profile = getViewportProfile(getFieldMetrics().width);
  const crowdPressure = activeShips.length / profile.overload;
  const skyPressure = Math.min(1, Math.max(largestDanger, crowdPressure));
  const skyPressurePercent = Math.round(skyPressure * 100);
  const missionProgress = Math.min(getMissionProgress(state.mission, state), state.mission.target);
  const pressureState = skyPressure >= 0.86 ? "critical" : skyPressure >= 0.68 ? "danger" : skyPressure >= 0.48 ? "warn" : "clear";
  const pressureCopy = {
    clear: "Sky clear",
    warn: "Sky filling",
    danger: "Clear biggest ship",
    critical: "Sky almost filled"
  };

  elements.score.textContent = String(state.score);
  elements.streak.textContent = String(state.streak);
  elements.best.textContent = String(Math.max(bests.score, state.score));
  elements.rank.textContent = getRank(state.score);
  elements.active.textContent = String(activeShips.length);
  elements.hitRate.textContent = `${getHitRate(state.correctAttempts, state.attempts)}%`;
  elements.rankMeter.style.width = `${getRankProgress(state.score)}%`;
  elements.missionText.textContent = state.mission.text;
  elements.missionProgress.textContent = `${missionProgress}/${state.mission.target}`;
  elements.dangerFill.style.width = `${skyPressurePercent}%`;
  elements.skyPressureLabel.textContent = pressureCopy[pressureState];
  elements.skyPressureValue.textContent = `${skyPressurePercent}%`;
  document.body.dataset.skyPressure = pressureState;
  document.documentElement.style.setProperty("--star-shift", `${(state.now / 90) % 92}px`);
}

function showToast(message) {
  clearTimeout(toastTimer);
  elements.toast.textContent = message;
  elements.toast.classList.remove("show");
  void elements.toast.offsetWidth;
  elements.toast.classList.add("show");
  toastTimer = setTimeout(() => elements.toast.classList.remove("show"), 960);
}

function getFieldMetrics() {
  const rect = elements.playfield.getBoundingClientRect();
  return {
    width: rect.width,
    height: rect.height
  };
}

function getElapsedSeconds(now = state.now) {
  return Math.max(0, (now - state.startTime) / 1000);
}

function handleKeydown(event) {
  if (inputMode !== "keyboard" && event.key.toLowerCase() !== "p") {
    return;
  }

  if (event.key >= "0" && event.key <= "9") {
    appendDigit(event.key);
    return;
  }

  if (event.key === "Enter") {
    submitAnswer();
    return;
  }

  if (event.key === "Backspace") {
    inputValue = inputValue.slice(0, -1);
    updateAnswerDisplay();
    return;
  }

  if (event.key.toLowerCase() === "p") {
    togglePause();
  }
}

document.querySelectorAll("[data-digit]").forEach((button) => {
  button.addEventListener("click", () => appendDigit(button.dataset.digit));
});

elements.keyboardModeButton.addEventListener("click", () => startGame("keyboard"));
elements.voiceModeButton.addEventListener("click", () => {
  if (!voiceModeEnabled) return;
  startGame("voice");
});
elements.restartButton.addEventListener("click", () => startGame());
elements.pauseButton.addEventListener("click", togglePause);
elements.soundButton.addEventListener("click", toggleSound);
elements.voiceButton.addEventListener("click", toggleVoiceListening);
elements.voiceFallbackInput.addEventListener("input", handleVoiceFallbackInput);
elements.voiceFallbackInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    handleVoiceFallbackInput();
  }
});
elements.voiceKeyboardButton.addEventListener("click", switchToKeyboardMode);
elements.clearButton.addEventListener("click", clearInput);
elements.submitButton.addEventListener("click", submitAnswer);
window.addEventListener("keydown", handleKeydown);
window.addEventListener("resize", () => {
  syncViewportHeight();
  for (const ship of state.ships) {
    ship.dangerSize = getFieldMetrics().width * GAME_OVER_RATIO;
  }
});
window.visualViewport?.addEventListener("resize", syncViewportHeight);
window.visualViewport?.addEventListener("scroll", syncViewportHeight);

syncViewportHeight();
syncGameStatus();
exposeTuningTools();
updateSoundButton();
updateInputModeUi();
updateVoiceDiagnostics([]);
updateHud();
