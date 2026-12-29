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
const MAX_LEVELS = 3;

const GameState = Object.freeze({
  MENU: "menu",
  PLAYING: "playing",
  WIN: "win",
  FINAL_WIN: "final-win",
  LOSE: "lose",
});

// Road layout constants
const ROAD_TOP = 395;
const ROAD_BOTTOM = 555;
const ROAD_HEIGHT = ROAD_BOTTOM - ROAD_TOP;
const LANE_COUNT = 3;
const LANE_HEIGHT = ROAD_HEIGHT / LANE_COUNT;

function getLaneCenterY(laneIndex) {
  return ROAD_TOP + LANE_HEIGHT * (laneIndex + 0.5);
}

// ---------------------------------------------------------------------------
// Static / Ambient Scene Assets (re-seeded safely on reset)
// ---------------------------------------------------------------------------
function createAmbientEntities() {
  return {
    fogLayers: Array.from({ length: 18 }, (_, i) => ({
      x: Math.random() * WIDTH,
      y: HEIGHT * 0.52 + Math.random() * (HEIGHT * 0.48),
      radius: 80 + Math.random() * 140,
      speed: 14 + Math.random() * 24,
      alpha: 0.025 + (i % 3) * 0.015,
    })),
    stars: Array.from({ length: 70 }, () => ({
      x: Math.random() * WIDTH,
      y: Math.random() * HEIGHT * 0.5,
      size: Math.random() < 0.8 ? 1 : 1.8,
      phase: Math.random() * Math.PI * 2,
      speed: 0.8 + Math.random() * 1.8,
    })),
    trees: Array.from({ length: 36 }, (_, i) => ({
      x: (i / 35) * (WIDTH + 120) - 60,
      height: 55 + Math.sin(i * 1.7) * 22 + Math.cos(i * 3.1) * 14,
      width: 24 + (i % 4) * 10,
      speed: 45 + (i % 3) * 12,
    })),
  };
}

// ---------------------------------------------------------------------------
// Reliable State Factory & Resets
// ---------------------------------------------------------------------------
function createInitialState(level = 1) {
  const targetDistance = 1200 + (level - 1) * 450;

  return {
    mode: GameState.MENU,
    level,
    score: 0,
    totalTime: 0,
    stateTime: 0,
    roadScroll: 0,
    screenShake: 0,
    flashAlpha: 0,
    distanceRemaining: targetDistance,
    targetDistance,
    baseSpeed: 260 + (level - 1) * 55,
    spawnTimer: 0.8,
    bus: {
      x: 190,
      y: getLaneCenterY(1),
      width: 112,
      height: 36,
      vx: 0,
      vy: 0,
      maxHealth: 3,
      health: 3,
      invulnTimer: 0,
      headlightFlicker: 1,
    },
    hazards: [],
    particles: [],
    ambient: createAmbientEntities(),
  };
}

let state = createInitialState(1);

// Input tracking (separated into held keys and one-shot edge triggers)
const keysHeld = new Set();
const keysJustPressed = new Set();

// Loop timing state
let rafId = null;
let lastTimestamp = 0;
let accumulator = 0;
let fpsDisplay = 60;
let fpsFrameCount = 0;
let fpsTimer = 0;

// UI button hit-test rects updated on render
let activeButtons = [];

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
  const code = event.code;
  if (PREVENT_DEFAULT_KEYS.has(code) || PREVENT_DEFAULT_KEYS.has(event.key)) {
    event.preventDefault();
  }
  if (!keysHeld.has(code)) {
    keysJustPressed.add(code);
  }
  keysHeld.add(code);
});

window.addEventListener("keyup", (event) => {
  keysHeld.delete(event.code);
});

window.addEventListener("blur", () => {
  keysHeld.clear();
  clearTransientInput();
});

canvas.addEventListener("click", (event) => {
  const rect = canvas.getBoundingClientRect();
  const scaleX = WIDTH / rect.width;
  const scaleY = HEIGHT / rect.height;
  const mx = (event.clientX - rect.left) * scaleX;
  const my = (event.clientY - rect.top) * scaleY;

  for (const btn of activeButtons) {
    if (mx >= btn.x && mx <= btn.x + btn.w && my >= btn.y && my <= btn.y + btn.h) {
      btn.onClick();
      break;
    }
  }
});

// ---------------------------------------------------------------------------
// Update Logic (Fixed 60 Hz Step)
// ---------------------------------------------------------------------------
function updateAmbient(dt, speedMultiplier = 1) {
  for (const fog of state.ambient.fogLayers) {
    fog.x -= fog.speed * speedMultiplier * dt;
    if (fog.x + fog.radius < 0) {
      fog.x = WIDTH + fog.radius;
    }
  }

  for (const tree of state.ambient.trees) {
    tree.x -= tree.speed * speedMultiplier * dt;
    if (tree.x + tree.width < -20) {
      tree.x = WIDTH + 40;
    }
  }
}

function spawnHazard() {
  const lane = Math.floor(Math.random() * LANE_COUNT);
  const type = Math.random() < 0.5 ? "phantom" : "barrier";
  state.hazards.push({
    x: WIDTH + 70,
    y: getLaneCenterY(lane),
    width: type === "phantom" ? 36 : 44,
    height: type === "phantom" ? 28 : 26,
    speed: state.baseSpeed * (type === "phantom" ? 1.18 : 1.0),
    type,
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

function rectsOverlap(a, b) {
  return (
    a.x - a.width / 2 < b.x + b.width / 2 &&
    a.x + a.width / 2 > b.x - b.width / 2 &&
    a.y - a.height / 2 < b.y + b.height / 2 &&
    a.y + a.height / 2 > b.y - b.height / 2
  );
}

function updatePlaying(dt) {
  if (keysJustPressed.has("Escape")) {
    returnToMenu();
    return;
  }

  const bus = state.bus;

  // Player movement
  let moveX = 0;
  let moveY = 0;
  if (keysHeld.has("KeyW") || keysHeld.has("ArrowUp")) moveY -= 1;
  if (keysHeld.has("KeyS") || keysHeld.has("ArrowDown")) moveY += 1;
  if (keysHeld.has("KeyA") || keysHeld.has("ArrowLeft")) moveX -= 1;
  if (keysHeld.has("KeyD") || keysHeld.has("ArrowRight")) moveX += 1;

  if (moveX !== 0 && moveY !== 0) {
    const inv = 1 / Math.SQRT2;
    moveX *= inv;
    moveY *= inv;
  }

  const lateralSpeed = 240;
  const verticalSpeed = 210;
  bus.vx = moveX * lateralSpeed;
  bus.vy = moveY * verticalSpeed;

  bus.x = Math.max(90, Math.min(WIDTH * 0.58, bus.x + bus.vx * dt));
  bus.y = Math.max(
    ROAD_TOP + bus.height / 2 + 6,
    Math.min(ROAD_BOTTOM - bus.height / 2 - 6, bus.y + bus.vy * dt)
  );

  // Subtle headlight flicker
  bus.headlightFlicker =
    0.92 + 0.08 * Math.sin(state.totalTime * 11.3) * Math.sin(state.totalTime * 27.1);

  if (bus.invulnTimer > 0) {
    bus.invulnTimer = Math.max(0, bus.invulnTimer - dt);
  }

  // Forward travel speed
  const driveSpeed = state.baseSpeed + (moveX > 0 ? 75 : moveX < 0 ? -60 : 0);
  state.roadScroll = (state.roadScroll + driveSpeed * dt) % 90;
  state.distanceRemaining = Math.max(0, state.distanceRemaining - driveSpeed * dt);
  state.score += Math.round(driveSpeed * dt * 0.25);

  updateAmbient(dt, driveSpeed / 120);

  // Spawn hazards until right before the stop
  state.spawnTimer -= dt;
  if (state.spawnTimer <= 0 && state.distanceRemaining > 260) {
    spawnHazard();
    const minInterval = Math.max(0.55, 1.25 - (state.level - 1) * 0.22);
    state.spawnTimer = minInterval + Math.random() * 0.55;
  }

  // Update hazards & collisions
  for (let i = state.hazards.length - 1; i >= 0; i--) {
    const hazard = state.hazards[i];
    hazard.x -= hazard.speed * dt;
    hazard.pulsePhase += dt * 4.5;

    if (hazard.x + hazard.width < -60) {
      state.hazards.splice(i, 1);
      continue;
    }

    if (bus.invulnTimer <= 0 && rectsOverlap(bus, hazard)) {
      bus.health -= 1;
      bus.invulnTimer = 1.25;
      state.screenShake = 12;
      state.flashAlpha = 0.45;
      spawnSparks(hazard.x, hazard.y, "#e03e4d", 18);
      state.hazards.splice(i, 1);

      if (bus.health <= 0) {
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

  // Stop reached -> win or final-win
  if (state.distanceRemaining <= 0) {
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

  switch (state.mode) {
    case GameState.MENU:
      state.roadScroll = (state.roadScroll + 65 * dt) % 90;
      updateAmbient(dt, 0.7);
      if (keysJustPressed.has("Enter") || keysJustPressed.has("Space")) {
        startNewGame();
      }
      break;

    case GameState.PLAYING:
      updatePlaying(dt);
      break;

    case GameState.WIN:
      updateAmbient(dt, 0.35);
      state.flashAlpha = Math.max(0, state.flashAlpha - dt * 1.4);
      if (keysJustPressed.has("Enter") || keysJustPressed.has("Space")) {
        advanceLevel();
      } else if (keysJustPressed.has("KeyM") || keysJustPressed.has("Escape")) {
        returnToMenu();
      }
      break;

    case GameState.FINAL_WIN:
      updateAmbient(dt, 0.25);
      if (keysJustPressed.has("Enter") || keysJustPressed.has("Space")) {
        startNewGame();
      } else if (keysJustPressed.has("KeyM") || keysJustPressed.has("Escape")) {
        returnToMenu();
      }
      break;

    case GameState.LOSE:
      updateAmbient(dt, 0.2);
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
// Rendering
// ---------------------------------------------------------------------------
function drawBackground() {
  const sky = ctx.createLinearGradient(0, 0, 0, HEIGHT);
  sky.addColorStop(0, "#04060b");
  sky.addColorStop(0.55, "#0a101b");
  sky.addColorStop(0.8, "#0e1522");
  sky.addColorStop(1, "#05070c");

  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
}

function drawStars() {
  for (const star of state.ambient.stars) {
    const twinkle =
      0.35 + 0.65 * Math.abs(Math.sin(state.totalTime * star.speed + star.phase));
    ctx.fillStyle = `rgba(195, 210, 235, ${twinkle * 0.7})`;
    ctx.beginPath();
    ctx.arc(star.x, star.y, star.size, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawMoon() {
  const mx = WIDTH * 0.78;
  const my = HEIGHT * 0.2;

  const halo = ctx.createRadialGradient(mx, my, 18, mx, my, 130);
  halo.addColorStop(0, "rgba(180, 200, 230, 0.22)");
  halo.addColorStop(0.4, "rgba(100, 125, 165, 0.08)");
  halo.addColorStop(1, "rgba(10, 16, 27, 0)");

  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(mx, my, 130, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#c8d4e6";
  ctx.beginPath();
  ctx.arc(mx, my, 28, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "rgba(12, 18, 30, 0.22)";
  ctx.beginPath();
  ctx.arc(mx - 8, my - 5, 10, 0, Math.PI * 2);
  ctx.fill();
}

function drawTreelineAndRoad() {
  const horizonY = ROAD_TOP - 22;

  ctx.fillStyle = "#06090f";
  for (const tree of state.ambient.trees) {
    ctx.beginPath();
    ctx.moveTo(tree.x, horizonY - tree.height);
    ctx.lineTo(tree.x - tree.width / 2, horizonY + 14);
    ctx.lineTo(tree.x + tree.width / 2, horizonY + 14);
    ctx.closePath();
    ctx.fill();
  }

  // Ground
  ctx.fillStyle = "#07090e";
  ctx.fillRect(0, horizonY, WIDTH, HEIGHT - horizonY);

  // Asphalt road
  ctx.fillStyle = "#10141d";
  ctx.fillRect(0, ROAD_TOP, WIDTH, ROAD_HEIGHT);

  // Road edges
  ctx.fillStyle = "rgba(130, 145, 175, 0.16)";
  ctx.fillRect(0, ROAD_TOP, WIDTH, 2);
  ctx.fillRect(0, ROAD_BOTTOM - 2, WIDTH, 2);

  // Lane dashes
  ctx.fillStyle = "rgba(185, 154, 88, 0.28)";
  for (let lane = 1; lane < LANE_COUNT; lane++) {
    const ly = ROAD_TOP + LANE_HEIGHT * lane - 2;
    for (let x = -90 - state.roadScroll; x < WIDTH + 90; x += 90) {
      ctx.fillRect(x, ly, 44, 4);
    }
  }
}

function drawFog() {
  for (const fog of state.ambient.fogLayers) {
    const grad = ctx.createRadialGradient(fog.x, fog.y, 10, fog.x, fog.y, fog.radius);
    grad.addColorStop(0, `rgba(110, 130, 160, ${fog.alpha})`);
    grad.addColorStop(1, "rgba(110, 130, 160, 0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(fog.x, fog.y, fog.radius, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawBus() {
  const bus = state.bus;
  const flicker = bus.headlightFlicker;

  // Blink during invulnerability
  if (bus.invulnTimer > 0 && Math.floor(bus.invulnTimer * 16) % 2 === 0) {
    ctx.globalAlpha = 0.45;
  }

  // Headlight beam
  const beamStartX = bus.x + bus.width / 2 - 4;
  const beamGrad = ctx.createLinearGradient(beamStartX, bus.y, beamStartX + 320, bus.y);
  beamGrad.addColorStop(0, `rgba(255, 228, 165, ${0.3 * flicker})`);
  beamGrad.addColorStop(0.55, `rgba(215, 200, 150, ${0.1 * flicker})`);
  beamGrad.addColorStop(1, "rgba(215, 200, 150, 0)");

  ctx.fillStyle = beamGrad;
  ctx.beginPath();
  ctx.moveTo(beamStartX, bus.y - 12);
  ctx.lineTo(beamStartX + 320, bus.y - 72);
  ctx.lineTo(beamStartX + 320, bus.y + 72);
  ctx.lineTo(beamStartX, bus.y + 12);
  ctx.closePath();
  ctx.fill();

  // Ground shadow
  ctx.fillStyle = "rgba(0, 0, 0, 0.5)";
  ctx.fillRect(bus.x - bus.width / 2 + 4, bus.y + bus.height / 2 - 4, bus.width - 8, 8);

  // Bus body
  ctx.fillStyle = "#2b323f";
  ctx.fillRect(bus.x - bus.width / 2, bus.y - bus.height / 2, bus.width, bus.height);

  // Roof trim
  ctx.fillStyle = "#3c4557";
  ctx.fillRect(bus.x - bus.width / 2 + 4, bus.y - bus.height / 2 + 3, bus.width - 8, 6);

  // Warm dim interior windows
  ctx.fillStyle = "rgba(235, 195, 115, 0.45)";
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(bus.x - bus.width / 2 + 12 + i * 20, bus.y - 6, 14, 10);
  }

  // Front windshield
  ctx.fillStyle = "#192231";
  ctx.fillRect(bus.x + bus.width / 2 - 14, bus.y - bus.height / 2 + 4, 10, bus.height - 8);

  // Tail lights & headlights
  ctx.fillStyle = "#d12c38";
  ctx.fillRect(bus.x - bus.width / 2 - 2, bus.y - 12, 3, 7);
  ctx.fillRect(bus.x - bus.width / 2 - 2, bus.y + 5, 3, 7);

  ctx.fillStyle = "#fff1c2";
  ctx.fillRect(bus.x + bus.width / 2 - 1, bus.y - 12, 3, 6);
  ctx.fillRect(bus.x + bus.width / 2 - 1, bus.y + 6, 3, 6);

  ctx.globalAlpha = 1;
}

function drawHazards() {
  for (const h of state.hazards) {
    if (h.type === "phantom") {
      const pulse = 0.65 + 0.35 * Math.sin(h.pulsePhase);
      ctx.fillStyle = "rgba(18, 12, 22, 0.92)";
      ctx.beginPath();
      ctx.ellipse(h.x, h.y, h.width / 2, h.height / 2, 0, 0, Math.PI * 2);
      ctx.fill();

      // Glowing red eyes
      ctx.fillStyle = `rgba(235, 52, 68, ${pulse})`;
      ctx.shadowColor = "rgba(235, 52, 68, 0.85)";
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(h.x - 6, h.y - 3, 2.8, 0, Math.PI * 2);
      ctx.arc(h.x + 6, h.y - 3, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    } else {
      // Road barrier
      ctx.fillStyle = "#2b1d20";
      ctx.fillRect(h.x - h.width / 2, h.y - h.height / 2, h.width, h.height);
      ctx.fillStyle = "#b8353f";
      ctx.fillRect(h.x - h.width / 2 + 4, h.y - h.height / 2 + 4, h.width - 8, 5);
      ctx.fillRect(h.x - h.width / 2 + 4, h.y + h.height / 2 - 9, h.width - 8, 5);
    }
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
  ctx.save();
  ctx.font = '14px "Courier New", Courier, monospace';
  ctx.textBaseline = "top";

  // Top-left: Stop & Health
  ctx.textAlign = "left";
  ctx.fillStyle = "rgba(210, 222, 240, 0.88)";
  ctx.fillText(`STOP ${state.level}/${MAX_LEVELS}`, 24, 18);

  const hearts = "■".repeat(state.bus.health) + "□".repeat(state.bus.maxHealth - state.bus.health);
  ctx.fillStyle = state.bus.health === 1 ? "#ef4444" : "#d9777f";
  ctx.fillText(`HULL ${hearts}`, 24, 40);

  // Top-center: Progress bar to stop
  const progress = 1 - state.distanceRemaining / state.targetDistance;
  const barW = 260;
  const barX = (WIDTH - barW) / 2;
  ctx.fillStyle = "rgba(255, 255, 255, 0.1)";
  ctx.fillRect(barX, 24, barW, 8);
  ctx.fillStyle = "#c8d4e6";
  ctx.fillRect(barX, 24, barW * Math.max(0, Math.min(1, progress)), 8);

  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(180, 195, 218, 0.72)";
  ctx.fillText(`${Math.ceil(state.distanceRemaining)}m`, WIDTH / 2, 38);

  // Top-right: Score & FPS
  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(210, 222, 240, 0.88)";
  ctx.fillText(`SCORE ${state.score}`, WIDTH - 24, 18);

  ctx.fillStyle = "rgba(140, 160, 190, 0.6)";
  ctx.fillText(`${fpsDisplay} FPS`, WIDTH - 24, 40);

  // Bottom hint
  ctx.textAlign = "center";
  ctx.font = '12px "Courier New", Courier, monospace';
  ctx.fillStyle = "rgba(145, 160, 185, 0.45)";
  ctx.fillText("WASD / ARROWS to drive  •  ESC menu", WIDTH / 2, HEIGHT - 24);
  ctx.restore();
}

function drawButton(label, cx, cy, w, h, onClick, accentColor = "#b8353f") {
  const x = cx - w / 2;
  const y = cy - h / 2;

  ctx.save();
  ctx.fillStyle = "rgba(14, 20, 32, 0.9)";
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 1.5;
  ctx.fillRect(x, y, w, h);
  ctx.strokeRect(x, y, w, h);

  ctx.font = 'bold 16px "Courier New", Courier, monospace';
  ctx.fillStyle = "#e2e8f0";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, cx, cy);
  ctx.restore();

  activeButtons.push({ x, y, w, h, onClick });
}

function drawOverlayPanel(title, subtitle, titleColor, shadowColor) {
  ctx.fillStyle = "rgba(4, 6, 12, 0.64)";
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
  ctx.fillText(title, WIDTH / 2, HEIGHT * 0.34);

  ctx.globalAlpha = 1;
  ctx.shadowBlur = 0;
  ctx.font = '16px "Courier New", Courier, monospace';
  ctx.fillStyle = "rgba(190, 205, 225, 0.82)";
  ctx.fillText(subtitle, WIDTH / 2, HEIGHT * 0.44);
  ctx.restore();
}

function drawStateOverlay() {
  activeButtons = [];

  if (state.mode === GameState.MENU) {
    drawOverlayPanel(
      "NIGHT BUS",
      "Survive all 3 midnight stops.",
      "rgba(220, 230, 245, 0.96)",
      "rgba(150, 22, 36, 0.8)"
    );
    drawButton("START SHIFT (ENTER)", WIDTH / 2, HEIGHT * 0.56, 250, 46, startNewGame, "#9c2834");
  } else if (state.mode === GameState.WIN) {
    drawOverlayPanel(
      `STOP ${state.level} CLEARED`,
      `Score: ${state.score}  •  Press ENTER for next stop`,
      "rgba(210, 235, 220, 0.95)",
      "rgba(42, 130, 96, 0.75)"
    );
    drawButton("NEXT STOP (ENTER)", WIDTH / 2 - 125, HEIGHT * 0.56, 220, 44, advanceLevel, "#3b8a6b");
    drawButton("MENU (M)", WIDTH / 2 + 125, HEIGHT * 0.56, 170, 44, returnToMenu, "#4b5b73");
  } else if (state.mode === GameState.FINAL_WIN) {
    drawOverlayPanel(
      "ROUTE COMPLETE",
      `You survived the night. Final Score: ${state.score}`,
      "rgba(245, 228, 175, 0.98)",
      "rgba(190, 145, 45, 0.8)"
    );
    drawButton("PLAY AGAIN (ENTER)", WIDTH / 2 - 125, HEIGHT * 0.56, 220, 44, startNewGame, "#b88d3a");
    drawButton("MENU (M)", WIDTH / 2 + 125, HEIGHT * 0.56, 170, 44, returnToMenu, "#4b5b73");
  } else if (state.mode === GameState.LOSE) {
    drawOverlayPanel(
      "SIGNAL LOST",
      `Bus lost on Stop ${state.level}/${MAX_LEVELS}  •  Score: ${state.score}`,
      "rgba(240, 110, 120, 0.96)",
      "rgba(180, 24, 38, 0.9)"
    );
    drawButton("RETRY STOP (ENTER)", WIDTH / 2 - 125, HEIGHT * 0.56, 220, 44, retryCurrentLevel, "#b8353f");
    drawButton("MENU (M)", WIDTH / 2 + 125, HEIGHT * 0.56, 170, 44, returnToMenu, "#4b5b73");
  }
}

function drawVignette() {
  const vignette = ctx.createRadialGradient(
    WIDTH / 2,
    HEIGHT / 2,
    HEIGHT * 0.28,
    WIDTH / 2,
    HEIGHT / 2,
    WIDTH * 0.62
  );
  vignette.addColorStop(0, "rgba(0, 0, 0, 0)");
  vignette.addColorStop(1, "rgba(0, 0, 0, 0.78)");

  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
}

function render() {
  ctx.save();

  if (state.screenShake > 0.1) {
    const sx = (Math.random() - 0.5) * state.screenShake * 1.4;
    const sy = (Math.random() - 0.5) * state.screenShake * 1.4;
    ctx.translate(sx, sy);
  }

  drawBackground();
  drawStars();
  drawMoon();
  drawTreelineAndRoad();
  drawHazards();
  drawBus();
  drawParticles();
  drawFog();
  drawVignette();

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

  // Clamp dt to prevent huge jumps when returning from background tabs
  const clampedDt = Math.max(0, Math.min(rawDt, MAX_FRAME_DT));
  accumulator += clampedDt;

  // Rolling FPS measurement
  fpsFrameCount += 1;
  fpsTimer += rawDt;
  if (fpsTimer >= 0.5) {
    fpsDisplay = Math.round(fpsFrameCount / fpsTimer);
    fpsFrameCount = 0;
    fpsTimer = 0;
  }

  // Run fixed 60 Hz simulation ticks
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
