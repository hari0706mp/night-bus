const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

const WIDTH = canvas.width;   // 960
const HEIGHT = canvas.height; // 600

// ---------------------------------------------------------------------------
// Core Loop Configuration (60 FPS Fixed-Timestep Delta-Time Loop)
// ---------------------------------------------------------------------------
const TARGET_FPS = 60;
const FIXED_DT = 1 / TARGET_FPS;
const MAX_FRAME_DT = 0.05; // Clamp spikes (e.g., tab switch) to prevent tunneling
const MAX_LEVELS = 2;
const LEVEL_2_TIME_LIMIT = 55; // Tight countdown timer (seconds)

const GameState = Object.freeze({
  MENU: "menu",
  PLAYING: "playing",
  WIN: "win",
  FINAL_WIN: "final-win",
  LOSE: "lose",
});

const StopState = Object.freeze({
  MOVING: "moving",
  BRAKING: "braking",
  STOPPED: "stopped",
  IN_BAY: "in-bay",
});

const SafetyStatus = Object.freeze({
  SAFE: "safe",
  CAUTION: "caution",
  DANGER: "danger",
  CRITICAL: "critical",
});

// Single-screen dark highway layout constants
const HORIZON_Y = 258;
const SHOULDER_TOP = 312;
const ROAD_TOP = 342;
const ROAD_BOTTOM = 522;
const ROAD_HEIGHT = ROAD_BOTTOM - ROAD_TOP;
const LANE_COUNT = 3;
const LANE_HEIGHT = ROAD_HEIGHT / LANE_COUNT;
const SHOULDER_BOTTOM = 550;

// Spacing constants for roadside fixtures
const LAMP_SPACING = 240;
const GUARDRAIL_POST_SPACING = 60;
const STOP_BAY_WIDTH = 176;
const STOP_BAY_DEPTH = 44;
const STOP_BAY_SPACING = 620;

function getLaneCenterY(laneIndex) {
  return ROAD_TOP + LANE_HEIGHT * (laneIndex + 0.5);
}

// ---------------------------------------------------------------------------
// Static / Ambient Scene Assets (re-seeded safely on reset)
// ---------------------------------------------------------------------------
function createAmbientEntities(level = 1) {
  const streetlamps = [];
  for (let x = 80; x < WIDTH + LAMP_SPACING * 2; x += LAMP_SPACING) {
    streetlamps.push({
      x,
      flickerPhase: Math.random() * Math.PI * 2,
      flickerChance: level === 1 ? false : Math.random() < 0.35,
    });
  }

  // Level 1 places both a clearly lit SAFE bay and a flickering UNSAFE bay on the same screen
  const busStops =
    level === 1
      ? [
          {
            x: 390,
            number: 1,
            isSafe: true,
            resolved: false,
            missed: false,
            dwellTimer: 0,
            flickerPhase: 0,
          },
          {
            x: 690,
            number: 2,
            isSafe: false,
            resolved: false,
            missed: false,
            dwellTimer: 0,
            flickerPhase: 1.4,
          },
        ]
      : [
          {
            x: 640,
            number: 1,
            isSafe: true,
            resolved: false,
            missed: false,
            dwellTimer: 0,
            flickerPhase: Math.random() * Math.PI * 2,
          },
          {
            x: 640 + STOP_BAY_SPACING,
            number: 2,
            isSafe: false,
            resolved: false,
            missed: false,
            dwellTimer: 0,
            flickerPhase: Math.random() * Math.PI * 2,
          },
        ];

  return {
    horizonFog: Array.from({ length: 10 }, (_, i) => ({
      x: (i / 10) * (WIDTH + 220) - 110,
      y: HORIZON_Y + 26 + Math.sin(i * 1.9) * 14,
      radiusX: 160 + (i % 3) * 45,
      radiusY: 42 + (i % 2) * 18,
      speed: 10 + (i % 4) * 5,
      alpha: 0.08 + (i % 3) * 0.025,
    })),
    roadFog: Array.from({ length: 16 }, (_, i) => ({
      x: Math.random() * (WIDTH + 200) - 100,
      y: ROAD_TOP - 15 + Math.random() * (ROAD_HEIGHT + 75),
      radiusX: 110 + Math.random() * 140,
      radiusY: 28 + Math.random() * 34,
      speed: 20 + Math.random() * 32,
      alpha: 0.032 + (i % 3) * 0.014,
    })),
    fogParticles: Array.from({ length: 42 }, () => ({
      x: Math.random() * (WIDTH + 180) - 90,
      y: 275 + Math.random() * 285,
      radius: 12 + Math.random() * 32,
      speed: 8 + Math.random() * 18,
      drift: -4 + Math.random() * 8,
      alpha: 0.018 + Math.random() * 0.035,
      phase: Math.random() * Math.PI * 2,
    })),
    rain: Array.from({ length: 95 }, () => ({
      x: Math.random() * (WIDTH + 180) - 90,
      y: Math.random() * (HEIGHT + 80) - 40,
      length: 7 + Math.random() * 15,
      speed: 285 + Math.random() * 245,
      drift: -68 - Math.random() * 55,
      alpha: 0.08 + Math.random() * 0.22,
      depth: 0.72 + Math.random() * 0.48,
      windPhase: Math.random() * Math.PI * 2,
    })),
    stars: Array.from({ length: 75 }, () => ({
      x: Math.random() * WIDTH,
      y: Math.random() * (HORIZON_Y - 22),
      size: Math.random() < 0.8 ? 1 : 1.7,
      phase: Math.random() * Math.PI * 2,
      speed: 0.7 + Math.random() * 1.6,
    })),
    farTrees: Array.from({ length: 42 }, (_, i) => ({
      x: (i / 41) * (WIDTH + 120) - 60,
      height: 46 + Math.sin(i * 1.7) * 20 + Math.cos(i * 2.9) * 14,
      width: 24 + (i % 5) * 9,
      speed: 24,
    })),
    nearTrees: Array.from({ length: 24 }, (_, i) => ({
      x: (i / 23) * (WIDTH + 160) - 80,
      height: 70 + Math.sin(i * 2.3) * 26 + Math.cos(i * 1.3) * 16,
      width: 34 + (i % 4) * 12,
      speed: 52,
    })),
    streetlamps,
    busStops,
    nextStopNumber: 3,
  };
}

// ---------------------------------------------------------------------------
// Reliable State Factory & Resets
// ---------------------------------------------------------------------------
function createInitialState(level = 1) {
  const isTraining = level === 1;
  const targetDistance = isTraining ? 9999 : 1200 + (level - 1) * 450;
  const baseSpeed = isTraining ? 118 : 260 + (level - 1) * 55;

  return {
    mode: GameState.MENU,
    level,
    isTraining,
    trainingWinDelay: 0,
    score: 0,
    totalTime: 0,
    stateTime: 0,
    roadScroll: 0,
    guardrailScroll: 0,
    screenShake: 0,
    flashAlpha: 0,
    screenTransition: null,
    distanceRemaining: targetDistance,
    targetDistance,
    baseSpeed,
    spawnTimer: isTraining ? 99 : 0.9,
    bus: {
      x: isTraining ? 185 : 205,
      y: getLaneCenterY(1),
      targetY: null,
      laneIndex: 1,
      tilt: 0,
      width: 124,
      height: 40,
      vx: 0,
      vy: 0,
      speed: baseSpeed,
      maxSpeed: baseSpeed,
      isStopped: false,
      stopState: StopState.MOVING,
      safetyStatus: SafetyStatus.SAFE,
      maxHealth: 3,
      health: 3,
      invulnTimer: 0,
      slowdownTimer: 0,
      headlightFlicker: 1,
    },
    entity: {
      proximity: isTraining ? 0.24 : 0.18, // 0 = far back, 1 = catches the bus
      x: 18,
      y: getLaneCenterY(1),
      surgeTimer: 0,
      repelTimer: 0,
      pulsePhase: 0,
      caught: false,
    },
    safeStopsGoal: isTraining ? 1 : 3,
    safeStopsCleared: 0,
    unsafeStopsHit: 0,
    timeRemaining: level === 2 ? LEVEL_2_TIME_LIMIT : null,
    maxTime: level === 2 ? LEVEL_2_TIME_LIMIT : null,
    loseReason: null,
    winDelay: 0,
    clickRipple: null,
    notice: null,
    hazards: [],
    particles: [],
    ambient: createAmbientEntities(level),
  };
}

let state = createInitialState(1);

// Input tracking (separated into held keys and one-shot edge triggers)
const keysHeld = new Set();
const keysJustPressed = new Set();
const pointerPos = { x: -1, y: -1 };

// Loop timing state
let rafId = null;
let lastTimestamp = 0;
let accumulator = 0;
let fpsDisplay = 60;
let fpsFrameCount = 0;
let fpsTimer = 0;

// UI button hit-test rects updated on render
let activeButtons = [];
let audioContext = null;
let audioMaster = null;
let engineOscillator = null;
let engineOscillatorLow = null;
let engineGain = null;
let engineFilter = null;
let audioMuted = false;
let audioUnlocked = false;
let heartbeatTimer = 0;
let whisperTimer = 0;

function unlockAudio() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return;

  if (!audioContext) {
    audioContext = new AudioContextClass();
    audioMaster = audioContext.createGain();
    audioMaster.gain.value = audioMuted ? 0 : 0.72;
    audioMaster.connect(audioContext.destination);

    engineFilter = audioContext.createBiquadFilter();
    engineFilter.type = "lowpass";
    engineFilter.frequency.value = 170;
    engineFilter.Q.value = 0.7;
    engineGain = audioContext.createGain();
    engineGain.gain.value = 0;
    engineFilter.connect(engineGain);
    engineGain.connect(audioMaster);

    engineOscillator = audioContext.createOscillator();
    engineOscillator.type = "sawtooth";
    engineOscillator.frequency.value = 42;
    engineOscillator.connect(engineFilter);

    engineOscillatorLow = audioContext.createOscillator();
    engineOscillatorLow.type = "sine";
    engineOscillatorLow.frequency.value = 21;
    engineOscillatorLow.connect(engineFilter);
    engineOscillator.start();
    engineOscillatorLow.start();
  }

  if (audioContext.state === "suspended") {
    audioContext.resume();
  }
  audioUnlocked = true;
}

function toggleAudioMute() {
  unlockAudio();
  audioMuted = !audioMuted;
  if (audioMaster && audioContext) {
    audioMaster.gain.setTargetAtTime(audioMuted ? 0 : 0.72, audioContext.currentTime, 0.035);
  }
}

function createNoiseSource(duration) {
  const buffer = audioContext.createBuffer(1, audioContext.sampleRate * duration, audioContext.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  const source = audioContext.createBufferSource();
  source.buffer = buffer;
  return source;
}

function playBrakeSqueal() {
  if (!audioUnlocked || audioMuted || !audioContext) return;
  const now = audioContext.currentTime;
  const source = createNoiseSource(0.75);
  const filter = audioContext.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(1180, now);
  filter.frequency.exponentialRampToValueAtTime(760, now + 0.68);
  filter.Q.value = 3.2;
  const gain = audioContext.createGain();
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(0.09, now + 0.045);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
  source.connect(filter);
  filter.connect(gain);
  gain.connect(audioMaster);
  source.start(now);
  source.stop(now + 0.75);
}

function playSafeStopChime() {
  if (!audioUnlocked || audioMuted || !audioContext) return;
  const now = audioContext.currentTime;
  [523.25, 659.25, 783.99].forEach((frequency, index) => {
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    const start = now + index * 0.09;
    oscillator.type = "sine";
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(0.12, start + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.55);
    oscillator.connect(gain);
    gain.connect(audioMaster);
    oscillator.start(start);
    oscillator.stop(start + 0.58);
  });
}

function playCollisionThud() {
  if (!audioUnlocked || audioMuted || !audioContext) return;
  const now = audioContext.currentTime;
  const noise = createNoiseSource(0.28);
  const lowpass = audioContext.createBiquadFilter();
  lowpass.type = "lowpass";
  lowpass.frequency.value = 420;
  const noiseGain = audioContext.createGain();
  noiseGain.gain.setValueAtTime(0.32, now);
  noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
  noise.connect(lowpass);
  lowpass.connect(noiseGain);
  noiseGain.connect(audioMaster);
  noise.start(now);
  noise.stop(now + 0.28);

  const oscillator = audioContext.createOscillator();
  const thudGain = audioContext.createGain();
  oscillator.type = "sine";
  oscillator.frequency.setValueAtTime(92, now);
  oscillator.frequency.exponentialRampToValueAtTime(38, now + 0.22);
  thudGain.gain.setValueAtTime(0.4, now);
  thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
  oscillator.connect(thudGain);
  thudGain.connect(audioMaster);
  oscillator.start(now);
  oscillator.stop(now + 0.25);
}

function playHeartbeat(intensity) {
  if (!audioUnlocked || audioMuted || !audioContext) return;
  const now = audioContext.currentTime;
  [0, 0.13].forEach((offset) => {
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(72 - offset * 35, now + offset);
    oscillator.frequency.exponentialRampToValueAtTime(42, now + offset + 0.11);
    gain.gain.setValueAtTime(0.001, now + offset);
    gain.gain.exponentialRampToValueAtTime(0.16 + intensity * 0.12, now + offset + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.12);
    oscillator.connect(gain);
    gain.connect(audioMaster);
    oscillator.start(now + offset);
    oscillator.stop(now + offset + 0.13);
  });
}

function playPursuerWhisper(intensity) {
  if (!audioUnlocked || audioMuted || !audioContext) return;
  const now = audioContext.currentTime;
  const source = createNoiseSource(1.8);
  const filter = audioContext.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(680, now);
  filter.frequency.linearRampToValueAtTime(240, now + 1.7);
  filter.Q.value = 0.55;
  const gain = audioContext.createGain();
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(0.025 + intensity * 0.035, now + 0.35);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 1.8);
  source.connect(filter);
  filter.connect(gain);
  gain.connect(audioMaster);
  source.start(now);
  source.stop(now + 1.8);
}

function updateAudio(dt) {
  if (!audioUnlocked || !audioContext || !engineGain) return;

  const bus = state.bus;
  const speedRatio = bus.maxSpeed > 0 ? Math.max(0, Math.min(1, bus.speed / bus.maxSpeed)) : 0;
  const isPlaying = state.mode === GameState.PLAYING;
  const targetEngineGain = isPlaying ? 0.018 + speedRatio * 0.055 : 0.001;
  engineGain.gain.setTargetAtTime(targetEngineGain, audioContext.currentTime, 0.12);
  engineOscillator.frequency.setTargetAtTime(38 + speedRatio * 34, audioContext.currentTime, 0.1);
  engineOscillatorLow.frequency.setTargetAtTime(19 + speedRatio * 17, audioContext.currentTime, 0.1);

  if (!isPlaying) {
    heartbeatTimer = 0;
    whisperTimer = 0;
    return;
  }

  const proximity = Math.max(0, Math.min(1, state.entity.proximity));
  if (proximity >= 0.46) {
    const intensity = (proximity - 0.46) / 0.54;
    heartbeatTimer -= dt;
    whisperTimer -= dt;
    if (heartbeatTimer <= 0) {
      playHeartbeat(intensity);
      heartbeatTimer = 1.05 - intensity * 0.48;
    }
    if (whisperTimer <= 0) {
      playPursuerWhisper(intensity);
      whisperTimer = 3.2 - intensity * 1.35 + Math.random() * 1.2;
    }
  } else {
    heartbeatTimer = Math.max(0, heartbeatTimer - dt);
    whisperTimer = Math.max(0, whisperTimer - dt);
  }
}

function clearTransientInput() {
  keysJustPressed.clear();
}

function resetLoopTiming() {
  accumulator = 0;
  lastTimestamp = 0;
}

function setState(nextMode) {
  state.mode = nextMode;
  state.stateTime = 0;
  state.screenShake = 0;
  state.screenTransition = { life: 0.55, maxLife: 0.55 };
  clearTransientInput();
  activeButtons = [];
}

function resetLevelState(level, keepScore = false) {
  const prevScore = keepScore ? state.score : 0;
  const fresh = createInitialState(level);
  fresh.score = prevScore;
  fresh.totalTime = state.totalTime;
  state = fresh;
  resetLoopTiming();
  clearTransientInput();
  activeButtons = [];
}

function startNewGame() {
  resetLevelState(1, false);
  setState(GameState.PLAYING);
}

function retryCurrentLevel() {
  resetLevelState(state.level, false);
  setState(GameState.PLAYING);
}

function advanceLevel() {
  if (state.level >= MAX_LEVELS) {
    setState(GameState.FINAL_WIN);
    return;
  }
  resetLevelState(state.level + 1, true);
  setState(GameState.PLAYING);
}

function returnToMenu() {
  resetLevelState(1, false);
  setState(GameState.MENU);
}

// Expose state helpers cleanly for debugging or future extensions
window.NightBus = {
  GameState,
  StopState,
  SafetyStatus,
  getState: () => state,
  setState,
  startNewGame,
  retryCurrentLevel,
  advanceLevel,
  returnToMenu,
};

// ---------------------------------------------------------------------------
// Input Listeners
// ---------------------------------------------------------------------------
const PREVENT_DEFAULT_KEYS = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Space",
  " ",
]);

window.addEventListener("keydown", (event) => {
  unlockAudio();
  const code = event.code;
  if (code === "KeyU" && !event.repeat) {
    toggleAudioMute();
  }
  if (PREVENT_DEFAULT_KEYS.has(code) || PREVENT_DEFAULT_KEYS.has(event.key)) {
    event.preventDefault();
  }
  if (!keysHeld.has(code)) {
    keysJustPressed.add(code);
  }
  keysHeld.add(code);
});

window.addEventListener("pointerdown", unlockAudio, { once: true });

window.addEventListener("keyup", (event) => {
  keysHeld.delete(event.code);
});

window.addEventListener("blur", () => {
  keysHeld.clear();
  clearTransientInput();
});

function getCanvasPointerCoords(event) {
  const rect = canvas.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) {
    return { x: 0, y: 0 };
  }
  const style = window.getComputedStyle(canvas);
  const borderLeft = parseFloat(style.borderLeftWidth) || 0;
  const borderTop = parseFloat(style.borderTopWidth) || 0;
  const borderRight = parseFloat(style.borderRightWidth) || 0;
  const borderBottom = parseFloat(style.borderBottomWidth) || 0;

  const contentWidth = rect.width - borderLeft - borderRight;
  const contentHeight = rect.height - borderTop - borderBottom;
  if (contentWidth <= 0 || contentHeight <= 0) {
    return { x: 0, y: 0 };
  }

  const x = ((event.clientX - rect.left - borderLeft) / contentWidth) * WIDTH;
  const y = ((event.clientY - rect.top - borderTop) / contentHeight) * HEIGHT;

  return {
    x: Math.max(0, Math.min(WIDTH, x)),
    y: Math.max(0, Math.min(HEIGHT, y)),
  };
}

function toggleBusStop() {
  const wasStopped = state.bus.isStopped;
  state.bus.isStopped = !state.bus.isStopped;
  state.bus.targetY = null;
  if (!wasStopped && state.bus.isStopped && state.bus.speed > 18) {
    playBrakeSqueal();
  }
}

function handleInstantRestart() {
  if (state.mode === GameState.FINAL_WIN) {
    startNewGame();
  } else {
    retryCurrentLevel();
  }
}

canvas.addEventListener("mousemove", (event) => {
  const pos = getCanvasPointerCoords(event);
  pointerPos.x = pos.x;
  pointerPos.y = pos.y;
});

canvas.addEventListener("mouseleave", () => {
  pointerPos.x = -1;
  pointerPos.y = -1;
});

canvas.addEventListener("click", (event) => {
  const { x: mx, y: my } = getCanvasPointerCoords(event);
  pointerPos.x = mx;
  pointerPos.y = my;

  for (const btn of activeButtons) {
    if (mx >= btn.x && mx <= btn.x + btn.w && my >= btn.y && my <= btn.y + btn.h) {
      btn.onClick();
      return;
    }
  }

  if (state.mode === GameState.PLAYING) {
    const bus = state.bus;
    state.clickRipple = { x: mx, y: my, life: 0.45, maxLife: 0.45 };

    // Clicking on the bus toggles stop / go
    const onBus =
      mx >= bus.x - bus.width / 2 - 8 &&
      mx <= bus.x + bus.width / 2 + 8 &&
      my >= bus.y - bus.height / 2 - 8 &&
      my <= bus.y + bus.height / 2 + 8;

    if (onBus) {
      toggleBusStop();
      return;
    }

    // Clicking on the road smoothly steers bus to that lane/Y coordinate
    if (my >= ROAD_TOP - STOP_BAY_DEPTH && my <= ROAD_BOTTOM) {
      const minY = ROAD_TOP + bus.height / 2 + 6;
      const maxY = ROAD_BOTTOM - bus.height / 2 - 6;
      bus.targetY = Math.max(minY, Math.min(maxY, my));
    }
  }
});

// ---------------------------------------------------------------------------
// Update Logic (Fixed 60 Hz Step)
// ---------------------------------------------------------------------------
function updateHighwayWorld(dt, roadSpeed) {
  state.roadScroll = (state.roadScroll + roadSpeed * dt) % 96;
  state.guardrailScroll = (state.guardrailScroll + roadSpeed * dt) % GUARDRAIL_POST_SPACING;

  const parallaxScale = roadSpeed / 220;

  // Parallax trees
  for (const tree of state.ambient.farTrees) {
    tree.x -= tree.speed * parallaxScale * dt;
    if (tree.x + tree.width < -30) {
      tree.x = WIDTH + 40;
    }
  }
  for (const tree of state.ambient.nearTrees) {
    tree.x -= tree.speed * parallaxScale * dt;
    if (tree.x + tree.width < -40) {
      tree.x = WIDTH + 60;
    }
  }

  // Streetlamps track the asphalt road speed
  let rightmostLamp = -Infinity;
  for (const lamp of state.ambient.streetlamps) {
    lamp.x -= roadSpeed * dt;
    if (lamp.x > rightmostLamp) rightmostLamp = lamp.x;
  }
  for (const lamp of state.ambient.streetlamps) {
    if (lamp.x < -140) {
      lamp.x = rightmostLamp + LAMP_SPACING;
      rightmostLamp = lamp.x;
      lamp.flickerChance = Math.random() < 0.35;
    }
  }

  // Bus stop bays track the asphalt road speed
  let rightmostBay = -Infinity;
  let lastSafe = true;
  for (const bay of state.ambient.busStops) {
    bay.x -= roadSpeed * dt;
    if (bay.x > rightmostBay) {
      rightmostBay = bay.x;
      lastSafe = bay.isSafe;
    }
  }
  for (const bay of state.ambient.busStops) {
    if (bay.x + STOP_BAY_WIDTH < -120) {
      bay.x = Math.max(WIDTH + 120, rightmostBay + STOP_BAY_SPACING);
      rightmostBay = bay.x;
      bay.number = state.ambient.nextStopNumber++;
      // Balanced mix so players consistently read and choose between safe & unsafe stops
      bay.isSafe = Math.random() < (lastSafe ? 0.35 : 0.72);
      lastSafe = bay.isSafe;
      bay.resolved = false;
      bay.missed = false;
      bay.blockerSpawned = false;
      bay.dwellTimer = 0;
      bay.flickerPhase = Math.random() * Math.PI * 2;
    }
  }

  // Fog drift layers
  for (const fog of state.ambient.horizonFog) {
    fog.x -= (fog.speed + roadSpeed * 0.04) * dt;
    if (fog.x + fog.radiusX < -40) {
      fog.x = WIDTH + fog.radiusX + 40;
    }
  }
  for (const fog of state.ambient.roadFog) {
    fog.x -= (fog.speed + roadSpeed * 0.16) * dt;
    if (fog.x + fog.radiusX < -40) {
      fog.x = WIDTH + fog.radiusX + 40;
      fog.y = ROAD_TOP - 15 + Math.random() * (ROAD_HEIGHT + 75);
    }
  }

  for (const particle of state.ambient.fogParticles) {
    particle.x -= (particle.speed + roadSpeed * 0.08) * dt;
    particle.y += Math.sin(state.totalTime * 0.55 + particle.phase) * particle.drift * dt;
    if (particle.y < 258 || particle.y > 582) {
      particle.y = 275 + Math.random() * 285;
    }
    if (particle.x + particle.radius < -40) {
      particle.x = WIDTH + particle.radius + Math.random() * 120;
      particle.y = 275 + Math.random() * 285;
    }
  }

  for (const streak of state.ambient.rain) {
    streak.x +=
      (streak.drift + Math.sin(state.totalTime * 0.7 + streak.windPhase) * 8) * dt;
    streak.y += streak.speed * streak.depth * dt;
    if (streak.y > HEIGHT + 45 || streak.x < -80) {
      streak.x = Math.random() * (WIDTH + 180) - 90;
      streak.y = -45 - Math.random() * 90;
    }
  }
}

function spawnHazard(options = {}) {
  const roll = Math.random();
  const type = options.type || (roll < 0.38 ? "traffic" : roll < 0.7 ? "barrier" : "phantom");
  const lane = options.lane !== undefined ? options.lane : Math.floor(Math.random() * LANE_COUNT);

  const dims =
    type === "traffic"
      ? { width: 68, height: 30 }
      : type === "barrier"
      ? { width: 48, height: 26 }
      : { width: 38, height: 28 };

  const minY = options.patrolMinY !== undefined ? options.patrolMinY : ROAD_TOP + dims.height / 2 + 6;
  const maxY = options.patrolMaxY !== undefined ? options.patrolMaxY : ROAD_BOTTOM - dims.height / 2 - 6;

  const isPatrol = options.patrol !== undefined ? options.patrol : state.level >= 2;
  const patrolSpeed =
    options.patrolSpeed !== undefined
      ? options.patrolSpeed
      : type === "traffic"
      ? 45 + Math.random() * 45
      : type === "barrier"
      ? 68 + Math.random() * 42
      : 82 + Math.random() * 55;

  state.hazards.push({
    x: options.x !== undefined ? options.x : WIDTH + 80,
    y: options.y !== undefined ? options.y : getLaneCenterY(lane),
    width: dims.width,
    height: dims.height,
    speed:
      options.speed !== undefined
        ? options.speed
        : state.baseSpeed * (type === "traffic" ? 1.24 : type === "phantom" ? 1.12 : 1.0),
    type,
    patrol: isPatrol,
    patrolDir: Math.random() < 0.5 ? -1 : 1,
    patrolSpeed,
    patrolMinY: minY,
    patrolMaxY: maxY,
    pulsePhase: Math.random() * Math.PI * 2,
  });
}

function spawnSparks(x, y, color, count = 14) {
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 40 + Math.random() * 140;
    state.particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 0.35 + Math.random() * 0.35,
      maxLife: 0.7,
      size: 2 + Math.random() * 2.5,
      color,
    });
  }
}

// ---------------------------------------------------------------------------
// Sprite Hitboxes & Unified Collision Detection
// ---------------------------------------------------------------------------
function getBusHitbox(bus) {
  return {
    x: bus.x,
    y: bus.y,
    width: bus.width - 8,
    height: bus.height - 6,
  };
}

function getHazardHitbox(hazard) {
  return {
    x: hazard.x,
    y: hazard.y,
    width: hazard.width - 4,
    height: hazard.height - 4,
  };
}

function getBayHitbox(bay) {
  const height = LANE_HEIGHT * 0.72 + STOP_BAY_DEPTH;
  return {
    x: bay.x + STOP_BAY_WIDTH / 2,
    y: ROAD_TOP - STOP_BAY_DEPTH + height / 2,
    width: STOP_BAY_WIDTH + 20,
    height,
  };
}

function getEntityHitbox(ent) {
  const scale = 0.72 + ent.proximity * 0.52;
  return {
    x: ent.x + 2 * scale,
    y: ent.y,
    width: 30 * scale,
    height: 44 * scale,
  };
}

function rectsOverlap(a, b) {
  return (
    a.x - a.width / 2 < b.x + b.width / 2 &&
    a.x + a.width / 2 > b.x - b.width / 2 &&
    a.y - a.height / 2 < b.y + b.height / 2 &&
    a.y + a.height / 2 > b.y - b.height / 2
  );
}

function getCurrentBusBay(bus) {
  const busBox = getBusHitbox(bus);
  return (
    state.ambient.busStops.find((bay) => rectsOverlap(busBox, getBayHitbox(bay))) || null
  );
}

function showNotice(text, color = "#e2e8f0", duration = 2.0) {
  state.notice = { text, color, life: duration, maxLife: duration };
}

function computeSafetyStatus(bus, activeBay) {
  const ent = state.entity;
  if (bus.health <= 1 || ent.proximity >= 0.78) {
    return SafetyStatus.CRITICAL;
  }

  if ((activeBay && !activeBay.isSafe) || ent.proximity >= 0.56) {
    return SafetyStatus.DANGER;
  }

  if (activeBay && activeBay.isSafe && bus.stopState === StopState.IN_BAY) {
    return SafetyStatus.SAFE;
  }

  let minThreatDist = Infinity;
  for (const h of state.hazards) {
    const dx = h.x - bus.x;
    const dy = Math.abs(h.y - bus.y);
    if (dx > -40 && dx < 380 && dy < 52) {
      minThreatDist = Math.min(minThreatDist, dx);
    }
  }

  if (minThreatDist < 165) return SafetyStatus.DANGER;
  if (minThreatDist < 310 || bus.health === 2 || ent.proximity >= 0.36) return SafetyStatus.CAUTION;
  return SafetyStatus.SAFE;
}

function updateShadowEntity(dt, activeBay) {
  const ent = state.entity;
  const bus = state.bus;

  ent.pulsePhase += dt * (2.6 + ent.proximity * 4.2);
  ent.surgeTimer = Math.max(0, ent.surgeTimer - dt);
  ent.repelTimer = Math.max(0, ent.repelTimer - dt);

  // Follow behind the bus smoothly
  const targetY = bus.y + Math.sin(ent.pulsePhase * 0.7) * 5;
  ent.y += (targetY - ent.y) * Math.min(1, dt * 4.5);

  // Creep closer when bus slows down (no timing pressure in Level 1 training)
  const inSafeBay = activeBay && activeBay.isSafe && bus.stopState === StopState.IN_BAY;
  const speedRatio = bus.maxSpeed > 0 ? bus.speed / bus.maxSpeed : 1;

  if (!inSafeBay && !state.isTraining) {
    // Level 2 has a faster, more relentless pursuer
    const lvl2Mult = state.level >= 2 ? 1.65 : 1;
    if (speedRatio < 0.85) {
      const slowFactor = (0.85 - speedRatio) / 0.85; // 0 -> 1 as bus nears full stop
      const creepRate = (0.032 + slowFactor * 0.115) * lvl2Mult;
      ent.proximity += creepRate * dt;
    } else if (state.level >= 2) {
      // Gentle constant pressure even while cruising on Level 2
      ent.proximity += 0.011 * dt;
    } else {
      // Gently fall back when cruising at full speed
      ent.proximity -= 0.018 * dt;
    }
  } else if (state.isTraining && !inSafeBay && ent.surgeTimer <= 0 && ent.repelTimer <= 0) {
    // Keep the entity visibly hovering at a tense but fair training distance
    const idleTarget = 0.24;
    ent.proximity += (idleTarget - ent.proximity) * Math.min(1, dt * 0.45);
  }

  // Detect missed safe stops passing behind the bus
  const busRearX = bus.x - bus.width / 2;
  for (const bay of state.ambient.busStops) {
    if (bay.isSafe && !bay.resolved && !bay.missed && bay.x + STOP_BAY_WIDTH < busRearX - 18) {
      bay.missed = true;
      ent.proximity += state.isTraining ? 0.14 : state.level >= 2 ? 0.21 : 0.16;
      ent.surgeTimer = 0.7;
      state.screenShake = Math.max(state.screenShake, 7);
      showNotice(
        state.isTraining
          ? `MISSED SAFE STOP S${bay.number}!  ANOTHER LIT BAY IS AHEAD`
          : `MISSED SAFE STOP S${bay.number}!  IT'S CLOSER`,
        "#fb923c",
        2.2
      );
    }
  }

  // Training caps proximity below lethal so players can learn safely
  const maxProx = state.isTraining ? 0.82 : 1;
  ent.proximity = Math.max(0.06, Math.min(maxProx, ent.proximity));

  // Map proximity (0..1) to horizontal position behind the bus
  const farX = -32;
  const closeX = busRearX - 4;
  const surgeBoost = ent.surgeTimer > 0 ? Math.sin(ent.surgeTimer * 18) * 10 + 10 : 0;
  const repelOffset = ent.repelTimer > 0 ? -Math.sin(ent.repelTimer * Math.PI * 1.4) * 18 : 0;
  ent.x = farX + (closeX - farX) * ent.proximity + surgeBoost + repelOffset;

  // Entity sprite collision with bus (Disabled in Level 1 training)
  const caughtByOverlap = rectsOverlap(getBusHitbox(bus), getEntityHitbox(ent));
  if (!state.isTraining && (ent.proximity >= 1 || caughtByOverlap) && !ent.caught) {
    ent.caught = true;
    ent.proximity = 1;
    state.loseReason = "caught";
    state.flashAlpha = 0.7;
    state.screenShake = 18;
    showNotice("THE PURSUER CAUGHT THE BUS", "#f87171", 2.0);
    setState(GameState.LOSE);
  }
}

function updatePlaying(dt) {
  if (keysJustPressed.has("Escape")) {
    returnToMenu();
    return;
  }

  if (keysJustPressed.has("KeyR")) {
    handleInstantRestart();
    return;
  }

  if (keysJustPressed.has("Space") || keysJustPressed.has("Enter")) {
    toggleBusStop();
  }

  const bus = state.bus;

  // Smooth vertical lane/route steering (W/S or ArrowUp/ArrowDown overrides mouse target)
  let moveY = 0;
  if (keysHeld.has("KeyW") || keysHeld.has("ArrowUp")) moveY -= 1;
  if (keysHeld.has("KeyS") || keysHeld.has("ArrowDown")) moveY += 1;

  const maxVerticalSpeed = 240;
  let desiredVy = 0;
  if (moveY !== 0) {
    bus.targetY = null;
    desiredVy = moveY * maxVerticalSpeed;
  } else if (bus.targetY !== null) {
    const diff = bus.targetY - bus.y;
    if (Math.abs(diff) <= 2.5) {
      bus.y = bus.targetY;
      bus.targetY = null;
      desiredVy = 0;
    } else {
      desiredVy = Math.sign(diff) * Math.min(maxVerticalSpeed, Math.abs(diff) * 7.5);
    }
  }

  // Ease velocity smoothly for weighty coach feel
  const steerResponsiveness = Math.min(1, dt * 11);
  bus.vy += (desiredVy - bus.vy) * steerResponsiveness;
  if (Math.abs(bus.vy) < 1 && desiredVy === 0) bus.vy = 0;

  bus.vx = 0;
  bus.y = Math.max(
    ROAD_TOP + bus.height / 2 + 6,
    Math.min(ROAD_BOTTOM - bus.height / 2 - 6, bus.y + bus.vy * dt)
  );

  // Subtle tilt into lane changes & track nearest lane index
  const targetTilt = (bus.vy / maxVerticalSpeed) * 0.045;
  bus.tilt += (targetTilt - bus.tilt) * Math.min(1, dt * 10);
  bus.laneIndex = Math.max(
    0,
    Math.min(LANE_COUNT - 1, Math.floor((bus.y - ROAD_TOP) / LANE_HEIGHT))
  );

  // Intermittent headlight flicker, with a few brief drops into darkness
  const flickerNoise =
    Math.sin(state.totalTime * 11.3) * 0.5 +
    Math.sin(state.totalTime * 27.1) * 0.32 +
    Math.sin(state.totalTime * 53.7) * 0.18;
  const dip = Math.sin(state.totalTime * 4.7) > 0.965 ? 0.18 : 0;
  bus.headlightFlicker = Math.max(0.58, 0.86 + flickerNoise * 0.14 - dip);

  if (bus.invulnTimer > 0) {
    bus.invulnTimer = Math.max(0, bus.invulnTimer - dt);
  }
  if (bus.slowdownTimer > 0) {
    bus.slowdownTimer = Math.max(0, bus.slowdownTimer - dt);
  }

  // Smooth acceleration / braking (blocker hits temporarily cap speed)
  const speedCap = bus.slowdownTimer > 0 ? bus.maxSpeed * 0.45 : bus.maxSpeed;
  const targetSpeed = bus.isStopped ? 0 : speedCap;
  const accelRate = bus.isStopped ? 520 : bus.slowdownTimer > 0 ? 180 : 320;
  if (bus.speed < targetSpeed) {
    bus.speed = Math.min(targetSpeed, bus.speed + accelRate * dt);
  } else if (bus.speed > targetSpeed) {
    bus.speed = Math.max(targetSpeed, bus.speed - accelRate * dt);
  }

  // Update stopState variable & handle safe/unsafe stop choices
  const activeBay = getCurrentBusBay(bus);
  if (bus.speed <= 2) {
    bus.stopState = activeBay ? StopState.IN_BAY : StopState.STOPPED;
  } else if (bus.isStopped) {
    bus.stopState = StopState.BRAKING;
  } else {
    bus.stopState = StopState.MOVING;
  }

  if (activeBay && !activeBay.resolved && bus.stopState === StopState.IN_BAY) {
    activeBay.dwellTimer += dt;
    if (activeBay.dwellTimer >= 0.35) {
      activeBay.resolved = true;
      if (activeBay.isSafe) {
        state.safeStopsCleared += 1;
        state.score += 150;
        playSafeStopChime();
        // Safe stop pushes the shadowy pursuer back
        state.entity.proximity = Math.max(0.06, state.entity.proximity - 0.24);
        state.entity.repelTimer = 0.7;
        if (bus.health < bus.maxHealth) {
          bus.health += 1;
          showNotice(`SAFE STOP S${activeBay.number}  +150  +1 HULL  •  SHADOW PUSHED BACK`, "#6ee7b7", 2.3);
        } else {
          showNotice(`SAFE STOP S${activeBay.number}  +150  •  SHADOW PUSHED BACK`, "#6ee7b7", 2.2);
        }
        spawnSparks(bus.x, bus.y - 12, "#6ee7b7", 16);

        // Win level when all safe stops are completed
        if (state.safeStopsCleared >= state.safeStopsGoal && state.winDelay <= 0) {
          state.winDelay = state.isTraining ? 1.05 : 0.85;
        }
      } else {
        state.unsafeStopsHit += 1;
        if (!state.isTraining) {
          bus.health -= 1;
        }
        bus.invulnTimer = 1.4;
        // Unsafe stop lets the shadowy pursuer surge forward
        state.entity.proximity = Math.min(state.isTraining ? 0.82 : 1, state.entity.proximity + 0.26);
        state.entity.surgeTimer = 0.95;
        state.screenShake = 14;
        state.flashAlpha = 0.52;
        spawnSparks(bus.x, bus.y - 10, "#ef4444", 22);
        showNotice(
          state.isTraining
            ? `UNSAFE STOP! SHADOW SURGED  •  USE THE LIT GREEN BAY`
            : `UNSAFE STOP S${activeBay.number}!  -1 HULL  •  SHADOW SURGES FORWARD`,
          "#f87171",
          2.4
        );
        if (!state.isTraining && (bus.health <= 0 || state.entity.proximity >= 1)) {
          state.loseReason = state.entity.proximity >= 1 ? "caught" : "hull";
          setState(GameState.LOSE);
          return;
        }
      }
    }
  } else if (activeBay && !activeBay.resolved) {
    activeBay.dwellTimer = Math.max(0, activeBay.dwellTimer - dt * 0.5);
  }

  // Decay floating notice
  if (state.notice) {
    state.notice.life -= dt;
    if (state.notice.life <= 0) {
      state.notice = null;
    }
  }

  // Update shadowy entity following behind the bus
  updateShadowEntity(dt, activeBay);
  if (state.mode !== GameState.PLAYING) {
    return;
  }

  // Level 2 countdown timer for tighter timing
  if (state.timeRemaining !== null && state.winDelay <= 0) {
    state.timeRemaining = Math.max(0, state.timeRemaining - dt);
    if (state.timeRemaining <= 0) {
      state.loseReason = "timeout";
      state.flashAlpha = 0.65;
      state.screenShake = 16;
      showNotice("TIME EXPIRED  •  THE NIGHT CONSUMED THE BUS", "#f87171", 2.2);
      setState(GameState.LOSE);
      return;
    }
  }

  // Smooth level win delay after completing all safe stops
  if (state.winDelay > 0) {
    state.winDelay -= dt;
    if (state.winDelay <= 0) {
      state.score += 250 * state.level;
      if (state.level >= MAX_LEVELS) {
        setState(GameState.FINAL_WIN);
      } else {
        setState(GameState.WIN);
      }
      return;
    }
  }

  // Update safetyStatus variable
  bus.safetyStatus = computeSafetyStatus(bus, activeBay);

  const driveSpeed = bus.speed;
  if (!state.isTraining) {
    state.distanceRemaining = Math.max(0, state.distanceRemaining - driveSpeed * dt);
  }
  if (driveSpeed > 5) {
    state.score += Math.round(driveSpeed * dt * 0.25);
  }

  updateHighwayWorld(dt, driveSpeed);

  // Click ripple decay
  if (state.clickRipple) {
    state.clickRipple.life -= dt;
    if (state.clickRipple.life <= 0) {
      state.clickRipple = null;
    }
  }

  // Spawn patrolling road blockers on Level 2 (never on Level 1 training)
  if (!state.isTraining && driveSpeed > 25) {
    state.spawnTimer -= dt;
    if (state.spawnTimer <= 0) {
      spawnHazard();
      state.spawnTimer = 1.05 + Math.random() * 0.7;
    }

    // Spawn a dedicated patrolling blocker guarding approaching safe stops in Level 2
    if (state.level >= 2) {
      for (const bay of state.ambient.busStops) {
        if (bay.isSafe && !bay.resolved && !bay.blockerSpawned && bay.x < WIDTH + 40 && bay.x > WIDTH - 90) {
          bay.blockerSpawned = true;
          const guardTypes = ["barrier", "phantom", "traffic"];
          const guardType = guardTypes[Math.floor(Math.random() * guardTypes.length)];
          spawnHazard({
            type: guardType,
            x: bay.x + STOP_BAY_WIDTH * 0.35,
            y: getLaneCenterY(0),
            patrol: true,
            patrolMinY: ROAD_TOP + 22,
            patrolMaxY: getLaneCenterY(1) + 12,
            patrolSpeed: guardType === "traffic" ? 58 : 78,
            speed: state.baseSpeed * 1.02,
          });
        }
      }
    }
  }

  // Update hazards (horizontal travel + vertical patrolling across lanes)
  for (let i = state.hazards.length - 1; i >= 0; i--) {
    const hazard = state.hazards[i];
    const hazardSpeed =
      hazard.type === "traffic"
        ? Math.max(115, driveSpeed * 1.24)
        : hazard.type === "phantom"
        ? Math.max(90, driveSpeed * 1.12)
        : driveSpeed;
    hazard.x -= hazardSpeed * dt;
    hazard.pulsePhase += dt * 4.5;

    if (hazard.patrol) {
      hazard.y += hazard.patrolDir * hazard.patrolSpeed * dt;
      if (hazard.y <= hazard.patrolMinY) {
        hazard.y = hazard.patrolMinY;
        hazard.patrolDir = 1;
      } else if (hazard.y >= hazard.patrolMaxY) {
        hazard.y = hazard.patrolMaxY;
        hazard.patrolDir = -1;
      }
    }

    if (hazard.x + hazard.width < -80) {
      state.hazards.splice(i, 1);
      continue;
    }

    if (bus.invulnTimer <= 0 && rectsOverlap(getBusHitbox(bus), getHazardHitbox(hazard))) {
      bus.health -= 1;
      bus.invulnTimer = 1.25;
      // Hitting a blocker slows the bus and lets the pursuer close in
      bus.slowdownTimer = 1.6;
      bus.speed = Math.min(bus.speed, bus.maxSpeed * 0.42);
      state.entity.proximity = Math.min(1, state.entity.proximity + 0.12);
      state.entity.surgeTimer = 0.7;
      state.screenShake = 13;
      state.flashAlpha = 0.48;
      spawnSparks(hazard.x, hazard.y, "#fb923c", 20);
      playCollisionThud();
      showNotice("HIT BLOCKER! SLOWED  •  SHADOW CLOSING IN", "#fb923c", 1.8);
      state.hazards.splice(i, 1);

      if (bus.health <= 0) {
        state.loseReason = "hull";
        setState(GameState.LOSE);
        return;
      }
    }
  }

  // Update particles
  for (let i = state.particles.length - 1; i >= 0; i--) {
    const p = state.particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.94;
    p.vy *= 0.94;
    p.life -= dt;
    if (p.life <= 0) {
      state.particles.splice(i, 1);
    }
  }

  // Decay screen shake & hit flash
  state.screenShake = Math.max(0, state.screenShake - dt * 36);
  state.flashAlpha = Math.max(0, state.flashAlpha - dt * 1.6);

  // Stop reached -> win or final-win (Level 1 completes via clearing safe stop)
  if (!state.isTraining && state.distanceRemaining <= 0) {
    state.score += 250 * state.level;
    if (state.level >= MAX_LEVELS) {
      setState(GameState.FINAL_WIN);
    } else {
      setState(GameState.WIN);
    }
  }
}

function update(dt) {
  state.totalTime += dt;
  state.stateTime += dt;
  updateAudio(dt);
  if (state.screenTransition) {
    state.screenTransition.life -= dt;
    if (state.screenTransition.life <= 0) {
      state.screenTransition = null;
    }
  }

  // Global instant restart hotkey across end states
  if (
    state.mode !== GameState.MENU &&
    state.mode !== GameState.PLAYING &&
    keysJustPressed.has("KeyR")
  ) {
    handleInstantRestart();
    clearTransientInput();
    return;
  }

  switch (state.mode) {
    case GameState.MENU:
      updateHighwayWorld(dt, 72);
      if (keysJustPressed.has("Enter") || keysJustPressed.has("Space")) {
        startNewGame();
      }
      break;

    case GameState.PLAYING:
      updatePlaying(dt);
      break;

    case GameState.WIN:
      updateHighwayWorld(dt, 28);
      state.flashAlpha = Math.max(0, state.flashAlpha - dt * 1.4);
      if (keysJustPressed.has("Enter") || keysJustPressed.has("Space")) {
        advanceLevel();
      } else if (keysJustPressed.has("KeyM") || keysJustPressed.has("Escape")) {
        returnToMenu();
      }
      break;

    case GameState.FINAL_WIN:
      updateHighwayWorld(dt, 20);
      if (keysJustPressed.has("Enter") || keysJustPressed.has("Space")) {
        startNewGame();
      } else if (keysJustPressed.has("KeyM") || keysJustPressed.has("Escape")) {
        returnToMenu();
      }
      break;

    case GameState.LOSE:
      updateHighwayWorld(dt, 14);
      state.flashAlpha = Math.max(0, state.flashAlpha - dt * 1.1);
      if (keysJustPressed.has("Enter") || keysJustPressed.has("Space")) {
        retryCurrentLevel();
      } else if (keysJustPressed.has("KeyM") || keysJustPressed.has("Escape")) {
        returnToMenu();
      }
      break;
  }

  clearTransientInput();
}

// ---------------------------------------------------------------------------
// Rendering — Single-Screen Dark Night Highway
// ---------------------------------------------------------------------------
function drawSkyAndMoon() {
  const sky = ctx.createLinearGradient(0, 0, 0, HORIZON_Y + 40);
  sky.addColorStop(0, "#03050a");
  sky.addColorStop(0.55, "#080e19");
  sky.addColorStop(1, "#111a28");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, WIDTH, HORIZON_Y + 40);

  // Stars
  for (const star of state.ambient.stars) {
    const twinkle =
      0.35 + 0.65 * Math.abs(Math.sin(state.totalTime * star.speed + star.phase));
    ctx.fillStyle = `rgba(195, 212, 238, ${twinkle * 0.72})`;
    ctx.beginPath();
    ctx.arc(star.x, star.y, star.size, 0, Math.PI * 2);
    ctx.fill();
  }

  // Moon & halo
  const mx = WIDTH * 0.79;
  const my = 96;

  const halo = ctx.createRadialGradient(mx, my, 16, mx, my, 140);
  halo.addColorStop(0, "rgba(182, 204, 236, 0.24)");
  halo.addColorStop(0.42, "rgba(105, 130, 170, 0.08)");
  halo.addColorStop(1, "rgba(10, 16, 28, 0)");
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(mx, my, 140, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#c8d6e8";
  ctx.beginPath();
  ctx.arc(mx, my, 26, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "rgba(12, 18, 30, 0.22)";
  ctx.beginPath();
  ctx.arc(mx - 7, my - 4, 9, 0, Math.PI * 2);
  ctx.fill();
}

function drawTreelineAndHorizonFog() {
  // Distant hills
  ctx.fillStyle = "#080d16";
  ctx.beginPath();
  ctx.moveTo(0, HORIZON_Y + 20);
  for (let x = 0; x <= WIDTH; x += 60) {
    const hill = Math.sin(x * 0.008) * 18 + Math.cos(x * 0.021) * 9;
    ctx.lineTo(x, HORIZON_Y - 12 + hill);
  }
  ctx.lineTo(WIDTH, HORIZON_Y + 55);
  ctx.lineTo(0, HORIZON_Y + 55);
  ctx.closePath();
  ctx.fill();

  // Far treeline
  ctx.fillStyle = "#060910";
  for (const tree of state.ambient.farTrees) {
    ctx.beginPath();
    ctx.moveTo(tree.x, HORIZON_Y + 14 - tree.height);
    ctx.lineTo(tree.x - tree.width / 2, HORIZON_Y + 24);
    ctx.lineTo(tree.x + tree.width / 2, HORIZON_Y + 24);
    ctx.closePath();
    ctx.fill();
  }

  // Horizon mist separating sky from foreground trees
  for (const fog of state.ambient.horizonFog) {
    const grad = ctx.createRadialGradient(
      fog.x,
      fog.y,
      10,
      fog.x,
      fog.y,
      fog.radiusX
    );
    grad.addColorStop(0, `rgba(118, 138, 168, ${fog.alpha})`);
    grad.addColorStop(1, "rgba(118, 138, 168, 0)");
    ctx.save();
    ctx.translate(fog.x, fog.y);
    ctx.scale(1, fog.radiusY / fog.radiusX);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, fog.radiusX, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Near treeline
  ctx.fillStyle = "#04060b";
  for (const tree of state.ambient.nearTrees) {
    ctx.beginPath();
    ctx.moveTo(tree.x, SHOULDER_TOP + 6 - tree.height);
    ctx.lineTo(tree.x - tree.width / 2, SHOULDER_TOP + 12);
    ctx.lineTo(tree.x + tree.width / 2, SHOULDER_TOP + 12);
    ctx.closePath();
    ctx.fill();
  }
}

function drawHighwaySurface() {
  // Upper dark verge/grass
  const vergeTop = ctx.createLinearGradient(0, HORIZON_Y + 12, 0, ROAD_TOP);
  vergeTop.addColorStop(0, "#05070c");
  vergeTop.addColorStop(1, "#0b0f16");
  ctx.fillStyle = vergeTop;
  ctx.fillRect(0, HORIZON_Y + 12, WIDTH, ROAD_TOP - (HORIZON_Y + 12));

  // Lower dark verge/grass
  const vergeBottom = ctx.createLinearGradient(0, ROAD_BOTTOM, 0, HEIGHT);
  vergeBottom.addColorStop(0, "#0b0f16");
  vergeBottom.addColorStop(1, "#040508");
  ctx.fillStyle = vergeBottom;
  ctx.fillRect(0, ROAD_BOTTOM, WIDTH, HEIGHT - ROAD_BOTTOM);

  // Subtle gravel shoulders
  ctx.fillStyle = "#12161e";
  ctx.fillRect(0, SHOULDER_TOP, WIDTH, ROAD_TOP - SHOULDER_TOP);
  ctx.fillRect(0, ROAD_BOTTOM, WIDTH, SHOULDER_BOTTOM - ROAD_BOTTOM);

  // Main asphalt highway with slight depth shading
  const asphalt = ctx.createLinearGradient(0, ROAD_TOP, 0, ROAD_BOTTOM);
  asphalt.addColorStop(0, "#10141c");
  asphalt.addColorStop(0.5, "#151a24");
  asphalt.addColorStop(1, "#0d1118");
  ctx.fillStyle = asphalt;
  ctx.fillRect(0, ROAD_TOP, WIDTH, ROAD_HEIGHT);

  // Faint worn tire tracks in each lane
  ctx.fillStyle = "rgba(0, 0, 0, 0.2)";
  for (let lane = 0; lane < LANE_COUNT; lane++) {
    const cy = getLaneCenterY(lane);
    ctx.fillRect(0, cy - 12, WIDTH, 6);
    ctx.fillRect(0, cy + 6, WIDTH, 6);
  }
}

function drawBusStopBays() {
  for (const bay of state.ambient.busStops) {
    const bx = bay.x;
    const by = ROAD_TOP - STOP_BAY_DEPTH;
    const taper = 38;
    const safe = bay.isSafe;

    // Steady bright lighting for SAFE stops; erratic stuttering blackout flicker for UNSAFE stops
    let lightLevel = 1;
    if (safe) {
      lightLevel = 0.94 + 0.06 * Math.sin(state.totalTime * 2.2 + bay.flickerPhase);
    } else {
      const stutter =
        Math.sin(state.totalTime * 17.5 + bay.flickerPhase) *
        Math.sin(state.totalTime * 43.1 + bay.flickerPhase * 1.7);
      const blackout = Math.sin(state.totalTime * 3.4 + bay.flickerPhase) < -0.58;
      lightLevel = blackout ? 0.08 : stutter > 0.25 ? 0.85 : 0.22;
    }

    // Carved-out asphalt pullover bay with angled entry/exit tapers
    ctx.fillStyle = safe ? "#161f26" : "#111218";
    ctx.beginPath();
    ctx.moveTo(bx - taper, ROAD_TOP + 2);
    ctx.lineTo(bx, by);
    ctx.lineTo(bx + STOP_BAY_WIDTH, by);
    ctx.lineTo(bx + STOP_BAY_WIDTH + taper, ROAD_TOP + 2);
    ctx.closePath();
    ctx.fill();

    // Concrete curb along back of bay
    ctx.fillStyle = safe ? "#303d48" : "#221c22";
    ctx.fillRect(bx - 2, by - 5, STOP_BAY_WIDTH + 4, 6);

    // Bay boundary marking along road edge (crisp emerald-amber for safe, faded crimson for unsafe)
    ctx.strokeStyle = safe
      ? `rgba(110, 231, 183, ${bay.resolved ? 0.35 : 0.72})`
      : `rgba(218, 68, 78, ${(bay.resolved ? 0.22 : 0.55) * (0.55 + 0.45 * lightLevel)})`;
    ctx.lineWidth = 2.5;
    ctx.setLineDash([12, 8]);
    ctx.beginPath();
    ctx.moveTo(bx - taper + 4, ROAD_TOP + 1);
    ctx.lineTo(bx + STOP_BAY_WIDTH + taper - 4, ROAD_TOP + 1);
    ctx.stroke();
    ctx.setLineDash([]);

    // Solid bay perimeter outline
    ctx.strokeStyle = safe
      ? `rgba(110, 231, 183, ${bay.resolved ? 0.25 : 0.45})`
      : "rgba(185, 55, 65, 0.28)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bx - taper, ROAD_TOP);
    ctx.lineTo(bx, by + 2);
    ctx.lineTo(bx + STOP_BAY_WIDTH, by + 2);
    ctx.lineTo(bx + STOP_BAY_WIDTH + taper, ROAD_TOP);
    ctx.stroke();

    // Pavement stencil inside bay
    ctx.save();
    ctx.font = 'bold 12px "Courier New", Courier, monospace';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    if (safe) {
      ctx.fillStyle = `rgba(134, 239, 198, ${0.52 * lightLevel})`;
      ctx.fillText(bay.resolved ? "CLEARED" : "SAFE STOP", bx + STOP_BAY_WIDTH / 2, by + STOP_BAY_DEPTH * 0.56);
    } else {
      ctx.fillStyle = `rgba(220, 120, 125, ${0.28 + 0.2 * lightLevel})`;
      ctx.fillText(bay.resolved ? "UNSAFE!" : "BUS STOP", bx + STOP_BAY_WIDTH / 2, by + STOP_BAY_DEPTH * 0.56);
    }
    ctx.restore();

    // Dwell progress bar inside bay while the bus stops to board/trigger it
    if (!bay.resolved && bay.dwellTimer > 0) {
      const pct = Math.min(1, bay.dwellTimer / 0.35);
      const barW = STOP_BAY_WIDTH - 28;
      const barX = bx + 14;
      const barY = by + STOP_BAY_DEPTH - 8;
      ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
      ctx.fillRect(barX, barY, barW, 4);
      ctx.fillStyle = safe ? "#6ee7b7" : "#f87171";
      ctx.fillRect(barX, barY, barW * pct, 4);
    }

    // Light spill onto bay asphalt & top lane
    const shelterCx = bx + STOP_BAY_WIDTH * 0.48;
    const spillRadius = safe ? 128 : 92;
    const spill = ctx.createRadialGradient(
      shelterCx,
      by + 2,
      8,
      shelterCx,
      by + 18,
      spillRadius
    );
    if (safe) {
      spill.addColorStop(0, `rgba(180, 248, 224, ${0.34 * lightLevel})`);
      spill.addColorStop(0.5, `rgba(110, 220, 185, ${0.14 * lightLevel})`);
      spill.addColorStop(1, "rgba(110, 220, 185, 0)");
    } else {
      spill.addColorStop(0, `rgba(235, 110, 92, ${0.24 * lightLevel})`);
      spill.addColorStop(0.5, `rgba(165, 58, 62, ${0.09 * lightLevel})`);
      spill.addColorStop(1, "rgba(165, 58, 62, 0)");
    }
    ctx.fillStyle = spill;
    ctx.fillRect(bx - 55, by - 48, STOP_BAY_WIDTH + 110, STOP_BAY_DEPTH + 125);

    // Bus shelter structure (dark metal frame + dim glass back)
    const sw = 88;
    const sh = 38;
    const sx = shelterCx - sw / 2;
    const sy = by - sh - 4;

    ctx.fillStyle = safe ? "rgba(38, 62, 68, 0.78)" : "rgba(22, 16, 22, 0.88)";
    ctx.fillRect(sx + 4, sy + 6, sw - 8, sh - 8);

    // Frame posts
    ctx.fillStyle = "#181d26";
    ctx.fillRect(sx, sy + 4, 4, sh - 4);
    ctx.fillRect(sx + sw - 4, sy + 4, 4, sh - 4);
    ctx.fillRect(sx + sw / 2 - 2, sy + 6, 3, sh - 6);

    // Bench silhouette inside shelter
    ctx.fillStyle = "#1e222a";
    ctx.fillRect(sx + 16, sy + sh - 12, sw - 32, 4);

    if (safe) {
      // Calm passenger silhouette waiting under the clearly lit shelter
      ctx.fillStyle = "rgba(15, 22, 30, 0.85)";
      ctx.beginPath();
      ctx.arc(shelterCx - 16, sy + sh - 22, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(shelterCx - 20, sy + sh - 18, 8, 12);
    } else if (lightLevel < 0.35) {
      // Eerie red eyes peering from the dark flickering shelter
      ctx.save();
      ctx.fillStyle = "rgba(255, 58, 72, 0.9)";
      ctx.shadowColor = "rgba(255, 38, 52, 0.9)";
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(shelterCx + 14, sy + sh - 20, 2, 0, Math.PI * 2);
      ctx.arc(shelterCx + 22, sy + sh - 20, 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Roof overhang + overhead fluorescent tube
    ctx.fillStyle = "#141923";
    ctx.fillRect(sx - 6, sy, sw + 12, 6);
    if (safe) {
      ctx.shadowColor = "rgba(167, 243, 208, 0.85)";
      ctx.shadowBlur = 10;
      ctx.fillStyle = `rgba(218, 255, 240, ${0.95 * lightLevel})`;
    } else {
      ctx.shadowColor = "rgba(248, 113, 113, 0.6)";
      ctx.shadowBlur = 6 * lightLevel;
      ctx.fillStyle = `rgba(255, 168, 148, ${0.85 * lightLevel})`;
    }
    ctx.fillRect(sx + 12, sy + 6, sw - 24, 3);
    ctx.shadowBlur = 0;

    // Bus stop sign post on the right side of bay
    const postX = bx + STOP_BAY_WIDTH - 22;
    const postBaseY = by - 4;
    ctx.fillStyle = "#1e2430";
    ctx.fillRect(postX - 1.5, postBaseY - 54, 3, 54);

    // Beacon dot on top of signpost
    if (safe) {
      ctx.fillStyle = "#34d399";
      ctx.shadowColor = "rgba(52, 211, 153, 0.9)";
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(postX, postBaseY - 67, 3.2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = `rgba(239, 68, 68, ${0.25 + 0.75 * lightLevel})`;
      ctx.shadowColor = "rgba(239, 68, 68, 0.85)";
      ctx.shadowBlur = 8 * lightLevel;
      ctx.beginPath();
      ctx.arc(postX, postBaseY - 67, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.shadowBlur = 0;

    // Sign plate
    ctx.fillStyle = safe ? "#16302d" : "#2b161b";
    ctx.fillRect(postX - 12, postBaseY - 62, 24, 18);
    ctx.strokeStyle = safe
      ? "rgba(110, 231, 183, 0.85)"
      : `rgba(239, 68, 68, ${0.35 + 0.55 * lightLevel})`;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(postX - 12, postBaseY - 62, 24, 18);

    ctx.font = 'bold 8px "Courier New", Courier, monospace';
    ctx.fillStyle = safe ? "#d1fae5" : `rgba(254, 202, 202, ${0.45 + 0.5 * lightLevel})`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`S${bay.number}`, postX, postBaseY - 53);

    // Clear visual training callouts on Level 1
    if (state.isTraining && state.mode === GameState.PLAYING && !bay.resolved) {
      const bob = Math.sin(state.totalTime * 4.2 + bay.flickerPhase) * 4;
      const tagX = bx + STOP_BAY_WIDTH / 2;
      const tagY = sy - 26 + bob;
      const label = safe ? "▼ SAFE • STOP HERE" : "✕ UNSAFE • SKIP";
      const pillW = safe ? 148 : 132;

      ctx.save();
      ctx.fillStyle = safe ? "rgba(10, 38, 30, 0.9)" : "rgba(42, 12, 16, 0.88)";
      ctx.strokeStyle = safe ? "#34d399" : "#f87171";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(tagX - pillW / 2, tagY - 12, pillW, 24, 12);
      ctx.fill();
      ctx.stroke();

      ctx.font = 'bold 11px "Courier New", Courier, monospace';
      ctx.fillStyle = safe ? "#a7f3d0" : "#fecaca";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, tagX, tagY + 0.5);
      ctx.restore();
    }
  }
}

function drawGuardrailsAndLaneMarkings() {
  // Subtle guardrail posts along the upper shoulder (skipped inside bus stop bays)
  for (let x = -state.guardrailScroll; x < WIDTH + GUARDRAIL_POST_SPACING; x += GUARDRAIL_POST_SPACING) {
    const insideBay = state.ambient.busStops.some(
      (bay) => x > bay.x - 42 && x < bay.x + STOP_BAY_WIDTH + 42
    );
    if (insideBay) continue;

    ctx.fillStyle = "#1d222d";
    ctx.fillRect(x - 2, ROAD_TOP - 15, 4, 12);
    // Faint amber reflector dot
    ctx.fillStyle = "rgba(210, 155, 65, 0.55)";
    ctx.fillRect(x - 1, ROAD_TOP - 12, 2, 2.5);
  }

  // Outer solid shoulder lines (muted chalk white)
  ctx.fillStyle = "rgba(182, 194, 214, 0.28)";
  ctx.fillRect(0, ROAD_TOP + 2, WIDTH, 3);
  ctx.fillRect(0, ROAD_BOTTOM - 5, WIDTH, 3);

  // Dashed lane dividers (amber/yellow)
  for (let lane = 1; lane < LANE_COUNT; lane++) {
    const ly = ROAD_TOP + LANE_HEIGHT * lane - 2;
    ctx.fillStyle = lane === 1 ? "rgba(212, 168, 72, 0.42)" : "rgba(186, 196, 212, 0.34)";
    for (let x = -96 - state.roadScroll; x < WIDTH + 96; x += 96) {
      ctx.fillRect(x, ly, 48, 4);

      // Tiny recessed cat's-eye reflector between dashes
      ctx.fillStyle = "rgba(255, 214, 128, 0.22)";
      ctx.fillRect(x + 71, ly + 1, 3, 2);
      ctx.fillStyle = lane === 1 ? "rgba(212, 168, 72, 0.42)" : "rgba(186, 196, 212, 0.34)";
    }
  }
}

function drawStreetlamps() {
  for (const lamp of state.ambient.streetlamps) {
    const lx = lamp.x;
    const baseY = SHOULDER_TOP + 18;

    // Slight horror flicker on selected lamps
    let intensity = 1;
    if (lamp.flickerChance) {
      const wave = Math.sin(state.totalTime * 9.5 + lamp.flickerPhase);
      intensity = wave > 0.72 ? 0.52 : 0.9 + 0.1 * wave;
    }

    // Light pool cast onto asphalt
    const poolY = ROAD_TOP + 46;
    const pool = ctx.createRadialGradient(lx + 18, poolY, 10, lx + 18, poolY, 132);
    pool.addColorStop(0, `rgba(255, 202, 118, ${0.22 * intensity})`);
    pool.addColorStop(0.5, `rgba(220, 165, 88, ${0.08 * intensity})`);
    pool.addColorStop(1, "rgba(220, 165, 88, 0)");
    ctx.save();
    ctx.translate(lx + 18, poolY);
    ctx.scale(1.15, 0.58);
    ctx.fillStyle = pool;
    ctx.beginPath();
    ctx.arc(0, 0, 132, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Volumetric cone descending from lamp fixture
    const bulbX = lx + 20;
    const bulbY = baseY - 122;
    const cone = ctx.createLinearGradient(bulbX, bulbY, bulbX, ROAD_TOP + 92);
    cone.addColorStop(0, `rgba(255, 212, 138, ${0.2 * intensity})`);
    cone.addColorStop(0.6, `rgba(235, 180, 102, ${0.06 * intensity})`);
    cone.addColorStop(1, "rgba(235, 180, 102, 0)");

    ctx.fillStyle = cone;
    ctx.beginPath();
    ctx.moveTo(bulbX - 6, bulbY + 2);
    ctx.lineTo(bulbX + 6, bulbY + 2);
    ctx.lineTo(bulbX + 102, ROAD_TOP + 92);
    ctx.lineTo(bulbX - 102, ROAD_TOP + 92);
    ctx.closePath();
    ctx.fill();

    // Metallic pole & curved arm
    ctx.fillStyle = "#1a202c";
    ctx.fillRect(lx - 2.5, bulbY - 4, 5, baseY - bulbY + 4);
    ctx.fillRect(lx - 2, bulbY - 4, 24, 3.5);
    // Lamp hood
    ctx.fillStyle = "#252d3c";
    ctx.fillRect(bulbX - 7, bulbY - 3, 14, 5);

    // Sodium bulb core & halo
    const bulbGlow = ctx.createRadialGradient(bulbX, bulbY + 2, 1, bulbX, bulbY + 2, 26);
    bulbGlow.addColorStop(0, `rgba(255, 232, 172, ${0.85 * intensity})`);
    bulbGlow.addColorStop(0.35, `rgba(255, 190, 100, ${0.3 * intensity})`);
    bulbGlow.addColorStop(1, "rgba(255, 190, 100, 0)");
    ctx.fillStyle = bulbGlow;
    ctx.beginPath();
    ctx.arc(bulbX, bulbY + 2, 26, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = `rgba(255, 240, 196, ${intensity})`;
    ctx.fillRect(bulbX - 4, bulbY + 1, 8, 2.5);
  }
}

function drawRoadFog() {
  for (const fog of state.ambient.roadFog) {
    const grad = ctx.createRadialGradient(fog.x, fog.y, 12, fog.x, fog.y, fog.radiusX);
    grad.addColorStop(0, `rgba(116, 134, 162, ${fog.alpha})`);
    grad.addColorStop(1, "rgba(116, 134, 162, 0)");
    ctx.save();
    ctx.translate(fog.x, fog.y);
    ctx.scale(1, fog.radiusY / fog.radiusX);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, fog.radiusX, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawFogParticles() {
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  for (const particle of state.ambient.fogParticles) {
    const pulse = 0.72 + 0.28 * Math.sin(state.totalTime * 0.35 + particle.phase);
    const grad = ctx.createRadialGradient(
      particle.x,
      particle.y,
      1,
      particle.x,
      particle.y,
      particle.radius
    );
    grad.addColorStop(0, `rgba(153, 169, 190, ${particle.alpha * pulse})`);
    grad.addColorStop(0.42, `rgba(116, 133, 158, ${particle.alpha * 0.62 * pulse})`);
    grad.addColorStop(1, "rgba(92, 109, 134, 0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(particle.x, particle.y, particle.radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawRain() {
  ctx.save();
  ctx.lineCap = "round";
  for (const streak of state.ambient.rain) {
    ctx.strokeStyle = `rgba(174, 196, 218, ${streak.alpha})`;
    ctx.lineWidth = streak.length > 17 ? 1.1 : 0.75;
    ctx.beginPath();
    ctx.moveTo(streak.x, streak.y);
    ctx.lineTo(streak.x + streak.drift * 0.035, streak.y + streak.length);
    ctx.stroke();
  }
  ctx.restore();
}

function drawBus() {
  const bus = state.bus;
  const flicker = bus.headlightFlicker;
  const hw = bus.width / 2;
  const hh = bus.height / 2;
  const roadBob = bus.speed > 5 ? Math.sin(state.roadScroll * 0.19) * 0.7 : 0;

  ctx.save();
  ctx.translate(bus.x, bus.y + roadBob);
  ctx.rotate(bus.tilt);

  if (bus.invulnTimer > 0 && Math.floor(bus.invulnTimer * 16) % 2 === 0) {
    ctx.globalAlpha = 0.45;
  }

  // Wide ambient headlight haze sweeping the dark highway
  const outerBeam = ctx.createLinearGradient(hw - 4, 0, hw + 380, 0);
  outerBeam.addColorStop(0, `rgba(255, 224, 152, ${0.24 * flicker})`);
  outerBeam.addColorStop(0.45, `rgba(215, 198, 145, ${0.1 * flicker})`);
  outerBeam.addColorStop(1, "rgba(215, 198, 145, 0)");
  ctx.fillStyle = outerBeam;
  ctx.beginPath();
  ctx.moveTo(hw - 2, -14);
  ctx.lineTo(hw + 380, -96);
  ctx.lineTo(hw + 380, 96);
  ctx.lineTo(hw - 2, 14);
  ctx.closePath();
  ctx.fill();

  // Dual focused glowing headlight cones (left & right lamps)
  for (const offsetY of [-10, 10]) {
    const coreBeam = ctx.createLinearGradient(hw, offsetY, hw + 260, offsetY);
    coreBeam.addColorStop(0, `rgba(255, 244, 200, ${0.42 * flicker})`);
    coreBeam.addColorStop(0.55, `rgba(255, 224, 148, ${0.14 * flicker})`);
    coreBeam.addColorStop(1, "rgba(255, 224, 148, 0)");
    ctx.fillStyle = coreBeam;
    ctx.beginPath();
    ctx.moveTo(hw - 1, offsetY - 4);
    ctx.lineTo(hw + 260, offsetY - 42);
    ctx.lineTo(hw + 260, offsetY + 42);
    ctx.lineTo(hw - 1, offsetY + 4);
    ctx.closePath();
    ctx.fill();
  }

  // Narrow cone beams add a readable cut-through of the fog.
  const beamPulse = 0.96 + 0.04 * Math.sin(state.totalTime * 7.3);
  for (const offsetY of [-10, 10]) {
    const cone = ctx.createLinearGradient(hw, offsetY, hw + 215, offsetY);
    cone.addColorStop(0, `rgba(255, 250, 218, ${0.52 * flicker * beamPulse})`);
    cone.addColorStop(0.4, `rgba(255, 229, 162, ${0.17 * flicker * beamPulse})`);
    cone.addColorStop(1, "rgba(255, 229, 162, 0)");
    ctx.fillStyle = cone;
    ctx.beginPath();
    ctx.moveTo(hw, offsetY - 2.5);
    ctx.lineTo(hw + 215, offsetY - 19);
    ctx.lineTo(hw + 215, offsetY + 19);
    ctx.lineTo(hw, offsetY + 2.5);
    ctx.closePath();
    ctx.fill();
  }

  // Ground contact shadow
  ctx.fillStyle = "rgba(0, 0, 0, 0.58)";
  ctx.beginPath();
  ctx.roundRect(-hw + 3, hh - 5, bus.width - 6, 10, 4);
  ctx.fill();

  // Wheels tucked along body edges
  ctx.fillStyle = "#0e1116";
  ctx.fillRect(-hw + 16, -hh - 2, 18, 4);
  ctx.fillRect(-hw + 16, hh - 2, 18, 4);
  ctx.fillRect(hw - 34, -hh - 2, 18, 4);
  ctx.fillRect(hw - 34, hh - 2, 18, 4);

  // Side mirrors
  ctx.fillStyle = "#1c222e";
  ctx.fillRect(hw - 10, -hh - 4, 4, 4);
  ctx.fillRect(hw - 10, hh, 4, 4);

  // Main rounded coach body
  ctx.fillStyle = "#262e3c";
  ctx.beginPath();
  ctx.roundRect(-hw, -hh, bus.width, bus.height, 6);
  ctx.fill();

  // Body outline trim
  ctx.strokeStyle = "rgba(110, 128, 158, 0.32)";
  ctx.lineWidth = 1;
  ctx.stroke();

  // Roof fairing & AC unit
  ctx.fillStyle = "#364054";
  ctx.beginPath();
  ctx.roundRect(-hw + 5, -hh + 4, bus.width - 14, bus.height - 8, 4);
  ctx.fill();

  ctx.fillStyle = "#212836";
  ctx.fillRect(-20, -hh + 8, 28, bus.height - 16);
  ctx.strokeStyle = "rgba(148, 163, 184, 0.18)";
  ctx.strokeRect(-20, -hh + 8, 28, bus.height - 16);

  // Warm dim interior passenger windows
  ctx.fillStyle = "rgba(235, 195, 118, 0.5)";
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.roundRect(-hw + 12 + i * 21, -hh + 6, 16, 6, 1.5);
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(-hw + 12 + i * 21, hh - 12, 16, 6, 1.5);
    ctx.fill();
  }

  // Front panoramic windshield
  ctx.fillStyle = "#131c29";
  ctx.beginPath();
  ctx.roundRect(hw - 13, -hh + 5, 9, bus.height - 10, 2);
  ctx.fill();

  // Warm amber LED roof destination bar near windshield
  ctx.fillStyle = `rgba(255, 194, 92, ${0.85 * flicker})`;
  ctx.shadowColor = "rgba(255, 170, 64, 0.7)";
  ctx.shadowBlur = 6;
  ctx.fillRect(hw - 17, -9, 3, 18);
  ctx.shadowBlur = 0;

  // Tail lights & dynamic brake glow
  const braking =
    bus.stopState === StopState.BRAKING ||
    bus.stopState === StopState.STOPPED ||
    bus.stopState === StopState.IN_BAY;
  if (braking) {
    ctx.shadowColor = "rgba(255, 48, 62, 0.95)";
    ctx.shadowBlur = 18;
    ctx.fillStyle = "#ff4452";
  } else {
    ctx.shadowColor = "rgba(180, 28, 38, 0.45)";
    ctx.shadowBlur = 6;
    ctx.fillStyle = "#d12c38";
  }
  ctx.fillRect(-hw - 2, -13, 3.5, 8);
  ctx.fillRect(-hw - 2, 5, 3.5, 8);
  ctx.shadowBlur = 0;

  // Glowing front headlight bulbs & radial bloom
  for (const offsetY of [-10, 10]) {
    const bulbHalo = ctx.createRadialGradient(hw, offsetY, 1, hw, offsetY, 16);
    bulbHalo.addColorStop(0, `rgba(255, 250, 224, ${0.95 * flicker})`);
    bulbHalo.addColorStop(0.4, `rgba(255, 220, 140, ${0.42 * flicker})`);
    bulbHalo.addColorStop(1, "rgba(255, 220, 140, 0)");
    ctx.fillStyle = bulbHalo;
    ctx.beginPath();
    ctx.arc(hw, offsetY, 16, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#fff8dc";
    ctx.fillRect(hw - 1.5, offsetY - 3, 3.5, 6);
  }

  ctx.restore();
}

function drawShadowEntity() {
  const ent = state.entity;
  const p = ent.proximity;
  const ex = ent.x;
  const ey = ent.y;
  const breathe = Math.sin(ent.pulsePhase) * 3;
  const scale = 0.72 + p * 0.52;

  ctx.save();

  // Creeping dark shadow bank trailing behind the entity
  const shadowMist = ctx.createRadialGradient(ex - 16, ey, 8, ex - 20, ey, 95 * scale);
  shadowMist.addColorStop(0, `rgba(2, 1, 5, ${0.78 + p * 0.2})`);
  shadowMist.addColorStop(0.55, `rgba(12, 4, 14, ${0.42 + p * 0.22})`);
  shadowMist.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = shadowMist;
  ctx.beginPath();
  ctx.arc(ex - 16, ey, 95 * scale, 0, Math.PI * 2);
  ctx.fill();

  // Wispy dark tendrils reaching toward the bus rear bumper
  ctx.strokeStyle = `rgba(8, 4, 12, ${0.55 + p * 0.35})`;
  ctx.lineWidth = 3 * scale;
  ctx.lineCap = "round";
  for (let i = -1; i <= 1; i++) {
    const reach = (18 + p * 26) * scale;
    const wave = Math.sin(ent.pulsePhase * 1.4 + i * 2.1) * (5 + p * 4);
    ctx.beginPath();
    ctx.moveTo(ex, ey + i * 11 * scale);
    ctx.quadraticCurveTo(
      ex + reach * 0.55,
      ey + i * 9 * scale + wave,
      ex + reach,
      ey + i * 6 * scale - wave * 0.4
    );
    ctx.stroke();
  }

  // Hunched shadowy body silhouette
  ctx.fillStyle = "#040206";
  ctx.beginPath();
  ctx.ellipse(ex - 4, ey + breathe * 0.4, 18 * scale, 26 * scale, 0.14, 0, Math.PI * 2);
  ctx.fill();

  // Head silhouette slightly leaning forward
  ctx.beginPath();
  ctx.ellipse(ex + 6 * scale, ey - 14 * scale + breathe * 0.5, 11 * scale, 13 * scale, 0.2, 0, Math.PI * 2);
  ctx.fill();

  // Piercing glowing crimson eyes tracking the bus
  const eyeGlow = 0.55 + 0.45 * Math.min(1, p + (ent.surgeTimer > 0 ? 0.4 : 0));
  const eyeRadius = (2.1 + p * 1.8) * Math.max(0.85, scale * 0.85);
  ctx.fillStyle = `rgba(255, 42, 62, ${eyeGlow})`;
  ctx.shadowColor = "rgba(255, 24, 48, 0.95)";
  ctx.shadowBlur = 10 + p * 14;
  ctx.beginPath();
  ctx.arc(ex + 9 * scale, ey - 16 * scale + breathe * 0.5, eyeRadius, 0, Math.PI * 2);
  ctx.arc(ex + 15 * scale, ey - 12 * scale + breathe * 0.5, eyeRadius * 0.9, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;

  // Left-edge crimson dread pulse when entity gets dangerously close
  if (p > 0.52) {
    const dangerAlpha = ((p - 0.52) / 0.48) * (0.28 + 0.12 * Math.sin(ent.pulsePhase * 1.8));
    const edgeGrad = ctx.createLinearGradient(0, 0, 200, 0);
    edgeGrad.addColorStop(0, `rgba(170, 14, 28, ${dangerAlpha})`);
    edgeGrad.addColorStop(1, "rgba(170, 14, 28, 0)");
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(0, 0, 200, HEIGHT);
  }

  ctx.restore();
}

function drawClickRipple() {
  const ripple = state.clickRipple;
  if (!ripple) return;
  const progress = 1 - ripple.life / ripple.maxLife;
  const radius = 6 + progress * 22;
  const alpha = (1 - progress) * 0.65;

  ctx.save();
  ctx.strokeStyle = `rgba(235, 210, 145, ${alpha})`;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(ripple.x, ripple.y, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawHazards() {
  for (const h of state.hazards) {
    ctx.save();
    if (h.type === "traffic") {
      const hw = h.width / 2;
      const hh = h.height / 2;

      // Oncoming cold headlight cones pointing left
      const beam = ctx.createLinearGradient(h.x - hw, h.y, h.x - hw - 135, h.y);
      beam.addColorStop(0, "rgba(215, 232, 255, 0.28)");
      beam.addColorStop(1, "rgba(215, 232, 255, 0)");
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(h.x - hw, h.y - 9);
      ctx.lineTo(h.x - hw - 135, h.y - 34);
      ctx.lineTo(h.x - hw - 135, h.y + 34);
      ctx.lineTo(h.x - hw, h.y + 9);
      ctx.closePath();
      ctx.fill();

      // Car shadow
      ctx.fillStyle = "rgba(0, 0, 0, 0.5)";
      ctx.beginPath();
      ctx.roundRect(h.x - hw + 2, h.y + hh - 4, h.width - 4, 7, 3);
      ctx.fill();

      // Sedan silhouette
      ctx.fillStyle = "#1d2432";
      ctx.beginPath();
      ctx.roundRect(h.x - hw, h.y - hh, h.width, h.height, 6);
      ctx.fill();
      ctx.strokeStyle = "rgba(130, 148, 178, 0.35)";
      ctx.lineWidth = 1;
      ctx.stroke();

      // Cabin roof & windshield
      ctx.fillStyle = "#2b3548";
      ctx.beginPath();
      ctx.roundRect(h.x - 14, h.y - hh + 4, 30, h.height - 8, 4);
      ctx.fill();
      ctx.fillStyle = "#101824";
      ctx.fillRect(h.x - 18, h.y - hh + 5, 6, h.height - 10);

      // Front cold headlights
      ctx.fillStyle = "#e0f2fe";
      ctx.shadowColor = "rgba(186, 230, 253, 0.9)";
      ctx.shadowBlur = 8;
      ctx.fillRect(h.x - hw - 1, h.y - 10, 3, 5);
      ctx.fillRect(h.x - hw - 1, h.y + 5, 3, 5);
      ctx.shadowBlur = 0;

      // Rear dim red taillights
      ctx.fillStyle = "#dc2626";
      ctx.fillRect(h.x + hw - 2, h.y - 10, 2.5, 5);
      ctx.fillRect(h.x + hw - 2, h.y + 5, 2.5, 5);
    } else if (h.type === "phantom") {
      const pulse = 0.65 + 0.35 * Math.sin(h.pulsePhase);

      // Trailing shadow aura
      const aura = ctx.createRadialGradient(h.x, h.y, 4, h.x, h.y, 28);
      aura.addColorStop(0, "rgba(10, 4, 14, 0.85)");
      aura.addColorStop(1, "rgba(10, 4, 14, 0)");
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(h.x, h.y, 28, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "rgba(16, 8, 22, 0.95)";
      ctx.beginPath();
      ctx.ellipse(h.x, h.y, h.width / 2, h.height / 2, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = `rgba(235, 52, 68, ${pulse})`;
      ctx.shadowColor = "rgba(235, 52, 68, 0.9)";
      ctx.shadowBlur = 11;
      ctx.beginPath();
      ctx.arc(h.x - 6, h.y - 3, 2.8, 0, Math.PI * 2);
      ctx.arc(h.x + 6, h.y - 3, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    } else {
      // Patrolling road barricade with pulsing amber hazard beacon
      const beacon = 0.45 + 0.55 * Math.abs(Math.sin(h.pulsePhase * 1.4));
      ctx.fillStyle = "#24191c";
      ctx.beginPath();
      ctx.roundRect(h.x - h.width / 2, h.y - h.height / 2, h.width, h.height, 3);
      ctx.fill();

      ctx.fillStyle = "#c43843";
      ctx.fillRect(h.x - h.width / 2 + 4, h.y - h.height / 2 + 4, h.width - 8, 5);
      ctx.fillRect(h.x - h.width / 2 + 4, h.y + h.height / 2 - 9, h.width - 8, 5);

      ctx.fillStyle = `rgba(251, 191, 36, ${beacon})`;
      ctx.shadowColor = "rgba(251, 191, 36, 0.9)";
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(h.x, h.y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    }
    ctx.restore();
  }
}

function drawIncomingHazardTelegraphs() {
  const bus = state.bus;

  for (const h of state.hazards) {
    if (!h.patrol || h.x < bus.x + 120 || h.x > WIDTH + 90) continue;

    const indicatorX = Math.min(WIDTH - 24, h.x);
    const pulse = 0.55 + Math.abs(Math.sin(h.pulsePhase * 1.8)) * 0.45;
    const proximityFade = Math.max(0.35, Math.min(1, (WIDTH + 60 - h.x) / 240));

    ctx.save();
    ctx.globalAlpha = pulse * proximityFade;

    if (h.x > WIDTH - 18) {
      ctx.strokeStyle = "#fb923c";
      ctx.fillStyle = "rgba(251, 146, 60, 0.16)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(WIDTH - 42, h.y - 18);
      ctx.lineTo(WIDTH - 10, h.y);
      ctx.lineTo(WIDTH - 42, h.y + 18);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.setLineDash([5, 7]);
      ctx.strokeStyle = "rgba(251, 146, 60, 0.58)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(indicatorX + 20, h.y);
      ctx.lineTo(h.x - h.width / 2 - 12, h.y);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.fillStyle = "#fff7ed";
    ctx.shadowColor = "#fb923c";
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.arc(indicatorX, h.y, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.fillStyle = "#7c2d12";
    ctx.font = "bold 12px Courier New";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("!", indicatorX, h.y + 0.5);
    ctx.restore();
  }
}

function drawParticles() {
  for (const p of state.particles) {
    const alpha = Math.max(0, p.life / p.maxLife);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
  }
  ctx.globalAlpha = 1;
}

function drawHUD() {
  activeButtons = [];
  ctx.save();

  // Clean dark translucent top HUD bar
  const hudH = 56;
  ctx.fillStyle = "rgba(5, 8, 15, 0.86)";
  ctx.fillRect(0, 0, WIDTH, hudH);
  ctx.fillStyle = "rgba(120, 140, 172, 0.24)";
  ctx.fillRect(0, hudH - 1, WIDTH, 1);

  const labelFont = 'bold 10px "Courier New", Courier, monospace';
  const valueFont = 'bold 16px "Courier New", Courier, monospace';

  // Helper to draw a crisp top-bar stat block
  function drawStatBlock(label, value, x, valueColor = "#e2e8f0", align = "left") {
    ctx.textAlign = align;
    ctx.textBaseline = "top";
    ctx.font = labelFont;
    ctx.fillStyle = "rgba(148, 166, 194, 0.72)";
    ctx.fillText(label, x, 10);
    ctx.font = valueFont;
    ctx.fillStyle = valueColor;
    ctx.fillText(value, x, 26);
  }

  // 1. Level
  drawStatBlock("LEVEL", `${state.level}/${MAX_LEVELS}`, 20, "#e2e8f0");

  // 2. Score
  drawStatBlock("SCORE", String(state.score).padStart(5, "0"), 126, "#f8fafc");

  // 3. Safe stops remaining
  const safeRemaining = Math.max(0, state.safeStopsGoal - state.safeStopsCleared);
  const safeColor = safeRemaining === 0 ? "#6ee7b7" : "#a7f3d0";
  drawStatBlock(
    "SAFE STOPS LEFT",
    `${safeRemaining}/${state.safeStopsGoal}`,
    264,
    safeColor
  );

  // Subtle vertical dividers
  ctx.fillStyle = "rgba(148, 163, 184, 0.16)";
  ctx.fillRect(108, 12, 1, 32);
  ctx.fillRect(246, 12, 1, 32);
  ctx.fillRect(422, 12, 1, 32);

  // 4. Pursuer proximity bar
  const p = Math.max(0, Math.min(1, state.entity.proximity));
  const barX = 442;
  const barW = 290;
  const barY = 30;
  const barH = 10;

  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.font = labelFont;
  ctx.fillStyle = p > 0.72 ? "#fca5a5" : p > 0.48 ? "#fdba74" : "rgba(196, 181, 253, 0.85)";
  ctx.fillText("PURSUER PROXIMITY", barX, 10);

  ctx.textAlign = "right";
  ctx.fillStyle = p > 0.72 ? "#f87171" : p > 0.48 ? "#fb923c" : "#cbd5e1";
  ctx.fillText(`${Math.round(p * 100)}%`, barX + barW, 10);

  // Bar track
  ctx.fillStyle = "rgba(255, 255, 255, 0.09)";
  ctx.beginPath();
  ctx.roundRect(barX, barY, barW, barH, 5);
  ctx.fill();

  // Bar fill
  if (p > 0.01) {
    const fillW = Math.max(6, barW * p);
    const fillColor = p > 0.75 ? "#ef4444" : p > 0.48 ? "#f97316" : "#8b5cf6";
    ctx.fillStyle = fillColor;
    if (p > 0.7) {
      ctx.shadowColor = "rgba(239, 68, 68, 0.85)";
      ctx.shadowBlur = 10;
    }
    ctx.beginPath();
    ctx.roundRect(barX, barY, fillW, barH, 5);
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  // 5. Visible clickable RESTART button
  const btnW = 148;
  const btnH = 34;
  const btnX = WIDTH - 20 - btnW;
  const btnY = (hudH - btnH) / 2;
  const muteW = 64;
  const muteX = btnX - muteW - 8;
  const muteHovered =
    pointerPos.x >= muteX &&
    pointerPos.x <= muteX + muteW &&
    pointerPos.y >= btnY &&
    pointerPos.y <= btnY + btnH;
  const restartHovered =
    pointerPos.x >= btnX &&
    pointerPos.x <= btnX + btnW &&
    pointerPos.y >= btnY &&
    pointerPos.y <= btnY + btnH;

  ctx.fillStyle = muteHovered ? "rgba(71, 85, 105, 0.42)" : "rgba(20, 27, 39, 0.9)";
  ctx.strokeStyle = muteHovered ? "#cbd5e1" : "rgba(100, 116, 139, 0.72)";
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.roundRect(muteX, btnY, muteW, btnH, 5);
  ctx.fill();
  ctx.stroke();

  ctx.font = 'bold 12px "Courier New", Courier, monospace';
  ctx.fillStyle = audioMuted ? "#f87171" : "#d1fae5";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(audioMuted ? "UNMUTE" : "MUTE", muteX + muteW / 2, btnY + btnH / 2);
  activeButtons.push({ x: muteX, y: btnY, w: muteW, h: btnH, onClick: toggleAudioMute });

  ctx.fillStyle = restartHovered ? "rgba(184, 53, 63, 0.34)" : "rgba(32, 16, 22, 0.9)";
  ctx.strokeStyle = restartHovered ? "#f87171" : "rgba(184, 53, 63, 0.82)";
  ctx.lineWidth = restartHovered ? 1.8 : 1.3;
  ctx.beginPath();
  ctx.roundRect(btnX, btnY, btnW, btnH, 5);
  ctx.fill();
  ctx.stroke();

  ctx.font = 'bold 13px "Courier New", Courier, monospace';
  ctx.fillStyle = restartHovered ? "#ffffff" : "#f1f5f9";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("↻ RESTART (R)", btnX + btnW / 2, btnY + btnH / 2 + 0.5);

  activeButtons.push({ x: btnX, y: btnY, w: btnW, h: btnH, onClick: handleInstantRestart });

  // Secondary compact telemetry strip just below the top bar
  ctx.font = '12px "Courier New", Courier, monospace';
  ctx.textBaseline = "top";
  ctx.textAlign = "left";

  const hearts = "■".repeat(state.bus.health) + "□".repeat(state.bus.maxHealth - state.bus.health);
  ctx.fillStyle = state.bus.health === 1 ? "#ef4444" : "#d9777f";
  ctx.fillText(`HULL ${hearts}`, 20, 66);

  const kmh = Math.round(state.bus.speed * 0.28);
  ctx.fillStyle = state.bus.slowdownTimer > 0 ? "#fb923c" : "rgba(195, 210, 232, 0.82)";
  ctx.fillText(
    state.bus.slowdownTimer > 0 ? `SPEED ${kmh} (SLOW)` : `SPEED ${kmh} KM/H`,
    126,
    66
  );

  const stopLabel = state.bus.stopState.replace("-", " ").toUpperCase();
  const stopColors = {
    [StopState.MOVING]: "#93c5fd",
    [StopState.BRAKING]: "#fbbf24",
    [StopState.STOPPED]: "#f87171",
    [StopState.IN_BAY]: "#6ee7b7",
  };
  ctx.fillStyle = stopColors[state.bus.stopState] || "#cbd5e1";
  ctx.fillText(`STATE ${stopLabel}`, 264, 66);

  const safetyColors = {
    [SafetyStatus.SAFE]: "#6ee7b7",
    [SafetyStatus.CAUTION]: "#fbbf24",
    [SafetyStatus.DANGER]: "#fb923c",
    [SafetyStatus.CRITICAL]: "#f87171",
  };
  ctx.fillStyle = safetyColors[state.bus.safetyStatus] || "#cbd5e1";
  ctx.fillText(`SAFETY ${state.bus.safetyStatus.toUpperCase()}`, 418, 66);

  ctx.textAlign = "right";
  if (state.timeRemaining !== null) {
    const secs = Math.ceil(state.timeRemaining);
    const mm = String(Math.floor(secs / 60)).padStart(2, "0");
    const ss = String(secs % 60).padStart(2, "0");
    const pulse = secs <= 10 ? (Math.sin(state.totalTime * 10) > 0 ? "#ef4444" : "#fca5a5") : secs <= 20 ? "#fbbf24" : "#e2e8f0";
    ctx.fillStyle = pulse;
    ctx.fillText(`TIME ${mm}:${ss}  •  ${fpsDisplay} FPS`, WIDTH - 20, 66);
  } else {
    ctx.fillStyle = "rgba(180, 195, 218, 0.72)";
    ctx.fillText(
      state.isTraining
        ? `TRAINING MODE  •  ${fpsDisplay} FPS`
        : `${Math.ceil(state.distanceRemaining)}m  •  ${fpsDisplay} FPS`,
      WIDTH - 20,
      66
    );
  }

  // Floating feedback notice below the telemetry strip (or training prompt when idle)
  if (state.notice) {
    const alpha = Math.min(1, state.notice.life / (state.notice.maxLife * 0.45));
    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.textAlign = "center";
    ctx.font = 'bold 15px "Courier New", Courier, monospace';
    ctx.fillStyle = state.notice.color;
    ctx.shadowColor = "rgba(0, 0, 0, 0.9)";
    ctx.shadowBlur = 10;
    ctx.fillText(state.notice.text, WIDTH / 2, 102);
    ctx.restore();
  } else if (state.isTraining && state.safeStopsCleared < state.safeStopsGoal) {
    ctx.save();
    ctx.textAlign = "center";
    ctx.font = 'bold 13px "Courier New", Courier, monospace';
    ctx.fillStyle = "rgba(167, 243, 208, 0.88)";
    const activeBay = getCurrentBusBay(state.bus);
    const prompt =
      activeBay && activeBay.isSafe
        ? "PRESS SPACE / ENTER TO STOP IN THE SAFE BAY"
        : "STEER UP (W / ↑) INTO THE LIT EMERALD BAY & PRESS SPACE TO STOP";
    ctx.fillText(prompt, WIDTH / 2, 102);
    ctx.restore();
  }

  // Bottom compact control hint bar
  const hintX = 166;
  const hintY = 568;
  const hintW = 628;
  const hintH = 25;
  ctx.fillStyle = "rgba(5, 8, 14, 0.88)";
  ctx.beginPath();
  ctx.roundRect(hintX, hintY, hintW, hintH, 5);
  ctx.fill();
  ctx.strokeStyle = "rgba(103, 120, 145, 0.32)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.textAlign = "left";
  ctx.font = '10px "Courier New", Courier, monospace';
  const hints = [
    ["W/S ↑/↓", "STEER"],
    ["SPACE/ENTER", "STOP"],
    ["R", "RESTART"],
    ["CLICK", "LANE/BUS"],
    ["ESC", "MENU"],
  ];
  let chipX = hintX + 10;
  for (const [key, label] of hints) {
    const keyWidth = ctx.measureText(key).width + 10;
    ctx.fillStyle = "rgba(27, 35, 49, 0.95)";
    ctx.shadowColor = "rgba(92, 120, 156, 0.35)";
    ctx.shadowBlur = 3;
    ctx.beginPath();
    ctx.roundRect(chipX, hintY + 5, keyWidth, 15, 3);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#d7dee8";
    ctx.fillText(key, chipX + 5, hintY + 16);
    chipX += keyWidth + 4;
    ctx.fillStyle = "rgba(155, 172, 198, 0.72)";
    ctx.fillText(label, chipX, hintY + 16);
    chipX += ctx.measureText(label).width + 13;
  }
  ctx.restore();

  // Pointer feedback when hovering the RESTART button
  canvas.style.cursor = restartHovered ? "pointer" : "crosshair";
}

function drawButton(label, cx, cy, w, h, onClick, accentColor = "#b8353f") {
  const x = cx - w / 2;
  const y = cy - h / 2;
  const hovered =
    pointerPos.x >= x &&
    pointerPos.x <= x + w &&
    pointerPos.y >= y &&
    pointerPos.y <= y + h;

  ctx.save();
  ctx.fillStyle = hovered ? "rgba(26, 36, 56, 0.96)" : "rgba(14, 20, 32, 0.9)";
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = hovered ? 2.2 : 1.5;
  ctx.fillRect(x, y, w, h);
  ctx.strokeRect(x, y, w, h);

  ctx.font = 'bold 16px "Courier New", Courier, monospace';
  ctx.fillStyle = hovered ? "#ffffff" : "#e2e8f0";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, cx, cy);
  ctx.restore();

  activeButtons.push({ x, y, w, h, onClick });
}

function drawOverlayPanel(title, subtitle, titleColor, shadowColor) {
  ctx.fillStyle = "rgba(4, 6, 12, 0.56)";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const flicker = 0.9 + 0.1 * Math.sin(state.totalTime * 2.3) * Math.sin(state.totalTime * 7.1);
  ctx.font = 'bold 54px "Courier New", Courier, monospace';
  ctx.fillStyle = titleColor;
  ctx.globalAlpha = flicker;
  ctx.shadowColor = shadowColor;
  ctx.shadowBlur = 22;
  ctx.fillText(title, WIDTH / 2, HEIGHT * 0.28);

  ctx.globalAlpha = 1;
  ctx.shadowBlur = 0;
  ctx.font = '16px "Courier New", Courier, monospace';
  ctx.fillStyle = "rgba(190, 205, 225, 0.85)";
  ctx.fillText(subtitle, WIDTH / 2, HEIGHT * 0.37);
  ctx.restore();
}

function drawBadge(label, cx, cy) {
  ctx.save();
  ctx.font = 'bold 12px "Courier New", Courier, monospace';
  const metrics = ctx.measureText(label);
  const padX = 16;
  const w = metrics.width + padX * 2;
  const h = 26;
  const x = cx - w / 2;
  const y = cy - h / 2;

  ctx.fillStyle = "rgba(38, 12, 18, 0.85)";
  ctx.strokeStyle = "rgba(184, 53, 63, 0.72)";
  ctx.lineWidth = 1.2;

  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 13);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "rgba(238, 180, 185, 0.94)";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, cx, cy + 0.5);
  ctx.restore();
}

function drawControlChip(keyText, descText, cx, cy) {
  ctx.save();
  ctx.font = 'bold 11px "Courier New", Courier, monospace';
  const keyW = ctx.measureText(keyText).width + 14;
  ctx.font = '11px "Courier New", Courier, monospace';
  const descW = ctx.measureText(descText).width;
  const gap = 8;
  const totalW = keyW + gap + descW;
  const startX = cx - totalW / 2;

  // Keycap box
  ctx.fillStyle = "rgba(20, 27, 42, 0.92)";
  ctx.strokeStyle = "rgba(130, 148, 178, 0.45)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(startX, cy - 11, keyW, 22, 4);
  ctx.fill();
  ctx.stroke();

  ctx.font = 'bold 11px "Courier New", Courier, monospace';
  ctx.fillStyle = "#e2e8f0";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(keyText, startX + keyW / 2, cy + 0.5);

  ctx.font = '11px "Courier New", Courier, monospace';
  ctx.fillStyle = "rgba(180, 195, 218, 0.78)";
  ctx.textAlign = "left";
  ctx.fillText(descText, startX + keyW + gap, cy + 0.5);
  ctx.restore();
}

function drawMenuOverlay() {
  // Atmospheric top-to-bottom tint letting the highway, lamps & fog breathe beneath
  const veil = ctx.createLinearGradient(0, 0, 0, HEIGHT);
  veil.addColorStop(0, "rgba(3, 5, 10, 0.82)");
  veil.addColorStop(0.55, "rgba(5, 8, 14, 0.62)");
  veil.addColorStop(1, "rgba(3, 5, 10, 0.52)");
  ctx.fillStyle = veil;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  // Centered dark menu panel
  const panelW = 540;
  const panelH = 292;
  const px = (WIDTH - panelW) / 2;
  const py = 58;

  ctx.save();
  ctx.fillStyle = "rgba(6, 9, 16, 0.78)";
  ctx.strokeStyle = "rgba(120, 138, 168, 0.22)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(px, py, panelW, panelH, 8);
  ctx.fill();
  ctx.stroke();

  // Subtle crimson top accent line
  const accentGrad = ctx.createLinearGradient(px + 60, py, px + panelW - 60, py);
  accentGrad.addColorStop(0, "rgba(184, 53, 63, 0)");
  accentGrad.addColorStop(0.5, "rgba(184, 53, 63, 0.75)");
  accentGrad.addColorStop(1, "rgba(184, 53, 63, 0)");
  ctx.fillStyle = accentGrad;
  ctx.fillRect(px + 60, py, panelW - 120, 2);
  ctx.restore();

  // Genre | Difficulty badge
  drawBadge("HORROR | EASY", WIDTH / 2, py + 40);

  // Main title: "Night Bus"
  ctx.save();
  const flicker = 0.9 + 0.1 * Math.sin(state.totalTime * 2.1) * Math.sin(state.totalTime * 7.3);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = 'bold 62px "Courier New", Courier, monospace';
  ctx.fillStyle = "rgba(232, 238, 248, 0.98)";
  ctx.globalAlpha = flicker;
  ctx.shadowColor = "rgba(165, 28, 42, 0.85)";
  ctx.shadowBlur = 26;
  ctx.fillText("Night Bus", WIDTH / 2, py + 104);
  ctx.restore();

  // Subtle divider
  ctx.fillStyle = "rgba(148, 163, 184, 0.18)";
  ctx.fillRect(WIDTH / 2 - 140, py + 144, 280, 1);

  // Brief control instructions
  drawControlChip("W/S or ↑/↓", "Steer", WIDTH / 2 - 115, py + 172);
  drawControlChip("SPACE / ENTER", "Stop", WIDTH / 2 + 115, py + 172);
  drawControlChip("R", "Restart", WIDTH / 2 - 115, py + 202);
  drawControlChip("CLICK", "Lane / Bus", WIDTH / 2 + 115, py + 202);

  // Functional Start Game button
  drawButton("START GAME", WIDTH / 2, py + 252, 240, 44, startNewGame, "#b8353f");
}

function drawEndOverlay(title, subtitle, accentColor, titleColor, shadowColor) {
  ctx.fillStyle = "rgba(3, 5, 10, 0.72)";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const panelW = 540;
  const panelH = 266;
  const px = (WIDTH - panelW) / 2;
  const py = 92;

  ctx.save();
  ctx.fillStyle = "rgba(6, 9, 16, 0.88)";
  ctx.strokeStyle = "rgba(120, 138, 168, 0.25)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(px, py, panelW, panelH, 8);
  ctx.fill();
  ctx.stroke();

  // Top glowing accent line
  const accentGrad = ctx.createLinearGradient(px + 50, py, px + panelW - 50, py);
  accentGrad.addColorStop(0, "rgba(0,0,0,0)");
  accentGrad.addColorStop(0.5, accentColor);
  accentGrad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = accentGrad;
  ctx.fillRect(px + 50, py, panelW - 100, 2);

  // Title
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = 'bold 46px "Courier New", Courier, monospace';
  ctx.fillStyle = titleColor;
  ctx.shadowColor = shadowColor;
  ctx.shadowBlur = 20;
  ctx.fillText(title, WIDTH / 2, py + 58);

  // Subtitle
  ctx.shadowBlur = 0;
  ctx.font = '14px "Courier New", Courier, monospace';
  ctx.fillStyle = "rgba(195, 210, 232, 0.85)";
  ctx.fillText(subtitle, WIDTH / 2, py + 98);

  // Divider
  ctx.fillStyle = "rgba(148, 163, 184, 0.16)";
  ctx.fillRect(px + 48, py + 122, panelW - 96, 1);

  // Compact stats row
  const stats = [
    { label: "LEVEL", value: `${state.level}/${MAX_LEVELS}` },
    { label: "SCORE", value: String(state.score).padStart(5, "0") },
    { label: "SAFE STOPS", value: `${state.safeStopsCleared}/${state.safeStopsGoal}` },
    { label: "UNSAFE", value: String(state.unsafeStopsHit) },
  ];
  const colW = (panelW - 80) / stats.length;
  stats.forEach((item, i) => {
    const cx = px + 40 + colW * (i + 0.5);
    ctx.font = 'bold 10px "Courier New", Courier, monospace';
    ctx.fillStyle = "rgba(148, 166, 194, 0.7)";
    ctx.fillText(item.label, cx, py + 144);
    ctx.font = 'bold 18px "Courier New", Courier, monospace';
    ctx.fillStyle = "#f1f5f9";
    ctx.fillText(item.value, cx, py + 166);
  });

  ctx.restore();
  return { px, py, panelW, panelH };
}

function drawFinalVictoryOverlay() {
  // Subtle warm dawn glow breaking along the horizon behind the victorious screen
  const dawn = ctx.createRadialGradient(WIDTH / 2, HORIZON_Y + 30, 30, WIDTH / 2, HORIZON_Y + 30, 560);
  dawn.addColorStop(0, "rgba(251, 191, 36, 0.28)");
  dawn.addColorStop(0.45, "rgba(217, 119, 6, 0.14)");
  dawn.addColorStop(1, "rgba(3, 5, 10, 0.82)");
  ctx.fillStyle = dawn;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const panelW = 580;
  const panelH = 310;
  const px = (WIDTH - panelW) / 2;
  const py = 74;

  ctx.save();
  ctx.fillStyle = "rgba(10, 12, 18, 0.88)";
  ctx.strokeStyle = "rgba(251, 191, 36, 0.42)";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.roundRect(px, py, panelW, panelH, 10);
  ctx.fill();
  ctx.stroke();

  // Gold top accent bar
  const barGrad = ctx.createLinearGradient(px + 60, py, px + panelW - 60, py);
  barGrad.addColorStop(0, "rgba(251, 191, 36, 0)");
  barGrad.addColorStop(0.5, "rgba(251, 191, 36, 0.92)");
  barGrad.addColorStop(1, "rgba(251, 191, 36, 0)");
  ctx.fillStyle = barGrad;
  ctx.fillRect(px + 60, py, panelW - 120, 2.5);

  // Celebratory badge
  ctx.font = 'bold 11px "Courier New", Courier, monospace';
  const badgeLabel = "DAWN REACHED  •  SURVIVED";
  const badgeW = ctx.measureText(badgeLabel).width + 30;
  ctx.fillStyle = "rgba(62, 42, 10, 0.85)";
  ctx.strokeStyle = "rgba(251, 191, 36, 0.78)";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(WIDTH / 2 - badgeW / 2, py + 24, badgeW, 24, 12);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#fde68a";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(badgeLabel, WIDTH / 2, py + 36.5);

  // Title
  ctx.font = 'bold 50px "Courier New", Courier, monospace';
  ctx.fillStyle = "#fef3c7";
  ctx.shadowColor = "rgba(245, 158, 11, 0.8)";
  ctx.shadowBlur = 24;
  ctx.fillText("FINAL VICTORY", WIDTH / 2, py + 88);

  // Subtitle
  ctx.shadowBlur = 0;
  ctx.font = '14px "Courier New", Courier, monospace';
  ctx.fillStyle = "rgba(226, 232, 240, 0.85)";
  ctx.fillText(
    "You outran the shadow and reached dawn safely.",
    WIDTH / 2,
    py + 128
  );

  // Divider
  ctx.fillStyle = "rgba(251, 191, 36, 0.2)";
  ctx.fillRect(px + 54, py + 150, panelW - 108, 1);

  // Stats grid
  const timeLeftStr =
    state.timeRemaining !== null
      ? `${String(Math.floor(Math.ceil(state.timeRemaining) / 60)).padStart(2, "0")}:${String(
          Math.ceil(state.timeRemaining) % 60
        ).padStart(2, "0")}`
      : "--:--";

  const stats = [
    { label: "FINAL SCORE", value: String(state.score).padStart(5, "0") },
    { label: "SAFE STOPS", value: `${state.safeStopsCleared}/${state.safeStopsGoal}` },
    { label: "TIME LEFT", value: timeLeftStr },
    { label: "UNSAFE STOPS", value: String(state.unsafeStopsHit) },
  ];
  const colW = (panelW - 80) / stats.length;
  stats.forEach((item, i) => {
    const cx = px + 40 + colW * (i + 0.5);
    ctx.font = 'bold 10px "Courier New", Courier, monospace';
    ctx.fillStyle = "rgba(253, 230, 138, 0.72)";
    ctx.fillText(item.label, cx, py + 178);
    ctx.font = 'bold 20px "Courier New", Courier, monospace';
    ctx.fillStyle = "#fffbeb";
    ctx.fillText(item.value, cx, py + 204);
  });

  ctx.restore();

  drawButton("PLAY AGAIN (ENTER)", WIDTH / 2 - 148, py + 266, 214, 42, startNewGame, "#d97706");
  drawButton("RESTART LVL 2 (R)", WIDTH / 2 + 54, py + 266, 166, 42, retryCurrentLevel, "#64748b");
  drawButton("MENU", WIDTH / 2 + 198, py + 266, 98, 42, returnToMenu, "#475569");
}

function drawStateOverlay() {
  activeButtons = [];

  if (state.mode === GameState.MENU) {
    drawMenuOverlay();
  } else if (state.mode === GameState.WIN) {
    const { py } = drawEndOverlay(
      `LEVEL ${state.level} CLEARED`,
      "All safe stops completed. Brace yourself for the darker stretch.",
      "#34d399",
      "rgba(209, 250, 229, 0.98)",
      "rgba(16, 185, 129, 0.75)"
    );
    drawButton("NEXT LEVEL (ENTER)", WIDTH / 2 - 140, py + 224, 210, 42, advanceLevel, "#34d399");
    drawButton("RESTART (R)", WIDTH / 2 + 52, py + 224, 146, 42, handleInstantRestart, "#64748b");
    drawButton("MENU", WIDTH / 2 + 188, py + 224, 98, 42, returnToMenu, "#475569");
  } else if (state.mode === GameState.FINAL_WIN) {
    drawFinalVictoryOverlay();
  } else if (state.mode === GameState.LOSE) {
    const loseSub =
      state.loseReason === "timeout"
        ? "Time ran out before all safe stops were cleared."
        : state.loseReason === "caught"
        ? "The shadowy pursuer caught your bus."
        : "Your bus hull was destroyed on the highway.";
    const { py } = drawEndOverlay(
      "BUS LOST",
      loseSub,
      "#ef4444",
      "rgba(254, 202, 202, 0.98)",
      "rgba(220, 38, 38, 0.9)"
    );
    drawButton("RESTART (R / ENTER)", WIDTH / 2 - 90, py + 224, 224, 42, handleInstantRestart, "#b8353f");
    drawButton("MENU (M)", WIDTH / 2 + 122, py + 224, 140, 42, returnToMenu, "#475569");
  }

  // Update cursor feedback when hovering any active button
  const hoveringAny = activeButtons.some(
    (b) =>
      pointerPos.x >= b.x &&
      pointerPos.x <= b.x + b.w &&
      pointerPos.y >= b.y &&
      pointerPos.y <= b.y + b.h
  );
  canvas.style.cursor = hoveringAny ? "pointer" : "default";
}

function drawVignette() {
  const isDarker = state.level >= 2 && state.mode === GameState.PLAYING;
  if (isDarker) {
    // Deeper midnight-crimson atmosphere wash for Level 2
    ctx.fillStyle = "rgba(3, 2, 8, 0.28)";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
  }

  const vignette = ctx.createRadialGradient(
    WIDTH / 2,
    HEIGHT / 2,
    isDarker ? HEIGHT * 0.21 : HEIGHT * 0.3,
    WIDTH / 2,
    HEIGHT / 2,
    isDarker ? WIDTH * 0.56 : WIDTH * 0.64
  );
  vignette.addColorStop(0, "rgba(0, 0, 0, 0)");
  vignette.addColorStop(1, isDarker ? "rgba(0, 0, 0, 0.88)" : "rgba(0, 0, 0, 0.74)");

  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const pursuerDanger = state.mode === GameState.PLAYING
    ? Math.max(0, Math.min(1, (state.entity.proximity - 0.46) / 0.54))
    : 0;
  if (pursuerDanger > 0.01) {
    const dangerGlow = ctx.createRadialGradient(
      WIDTH / 2,
      HEIGHT / 2,
      HEIGHT * 0.24,
      WIDTH / 2,
      HEIGHT / 2,
      WIDTH * 0.68
    );
    dangerGlow.addColorStop(0, "rgba(150, 10, 22, 0)");
    dangerGlow.addColorStop(0.48, `rgba(150, 10, 22, ${pursuerDanger * 0.12})`);
    dangerGlow.addColorStop(1, `rgba(190, 12, 26, ${pursuerDanger * 0.58})`);
    ctx.fillStyle = dangerGlow;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
  }
}

function render() {
  ctx.save();

  if (state.screenShake > 0.1) {
    const sx = (Math.random() - 0.5) * state.screenShake * 1.4;
    const sy = (Math.random() - 0.5) * state.screenShake * 1.4;
    ctx.translate(sx, sy);
  }

  drawSkyAndMoon();
  drawTreelineAndHorizonFog();
  drawHighwaySurface();
  drawBusStopBays();
  drawGuardrailsAndLaneMarkings();
  drawHazards();
  drawIncomingHazardTelegraphs();
  drawBus();
  drawShadowEntity();
  drawClickRipple();
  drawParticles();
  drawStreetlamps();
  drawRoadFog();
  drawFogParticles();
  drawVignette();
  drawRain();

  if (state.flashAlpha > 0.01) {
    ctx.fillStyle = `rgba(170, 20, 32, ${state.flashAlpha})`;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
  }

  ctx.restore();

  if (state.mode === GameState.PLAYING) {
    drawHUD();
  } else {
    drawStateOverlay();
  }

  if (state.screenTransition) {
    const progress = 1 - state.screenTransition.life / state.screenTransition.maxLife;
    const fade = progress < 0.5 ? progress * 2 : (1 - progress) * 2;
    const alpha = fade * fade * (3 - 2 * fade);
    ctx.fillStyle = `rgba(2, 3, 7, ${Math.max(0, Math.min(1, alpha))})`;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
  }
}

// ---------------------------------------------------------------------------
// 60 FPS Fixed-Timestep requestAnimationFrame Loop
// ---------------------------------------------------------------------------
function gameLoop(timestamp) {
  if (lastTimestamp === 0) {
    lastTimestamp = timestamp;
  }

  const rawDt = (timestamp - lastTimestamp) / 1000;
  lastTimestamp = timestamp;

  const clampedDt = Math.max(0, Math.min(rawDt, MAX_FRAME_DT));
  accumulator += clampedDt;

  fpsFrameCount += 1;
  fpsTimer += rawDt;
  if (fpsTimer >= 0.5) {
    fpsDisplay = Math.round(fpsFrameCount / fpsTimer);
    fpsFrameCount = 0;
    fpsTimer = 0;
  }

  while (accumulator >= FIXED_DT) {
    update(FIXED_DT);
    accumulator -= FIXED_DT;
  }

  render();
  rafId = requestAnimationFrame(gameLoop);
}

function startLoop() {
  if (rafId !== null) return;
  resetLoopTiming();
  rafId = requestAnimationFrame(gameLoop);
}

startLoop();
