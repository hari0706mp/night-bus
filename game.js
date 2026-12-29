const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

const WIDTH = canvas.width;   // 960
const HEIGHT = canvas.height; // 600

// Drifting fog particles for the midnight atmosphere
const fogLayers = Array.from({ length: 18 }, (_, i) => ({
  x: Math.random() * WIDTH,
  y: HEIGHT * 0.55 + Math.random() * (HEIGHT * 0.45),
  radius: 80 + Math.random() * 140,
  speed: 8 + Math.random() * 18,
  alpha: 0.025 + (i % 3) * 0.015,
}));

// Static stars with subtle twinkle phases
const stars = Array.from({ length: 70 }, () => ({
  x: Math.random() * WIDTH,
  y: Math.random() * HEIGHT * 0.52,
  size: Math.random() < 0.8 ? 1 : 1.8,
  phase: Math.random() * Math.PI * 2,
  speed: 0.8 + Math.random() * 1.8,
}));

// Distant treeline silhouettes
const trees = Array.from({ length: 34 }, (_, i) => ({
  x: (i / 33) * (WIDTH + 60) - 30,
  height: 55 + Math.sin(i * 1.7) * 22 + Math.cos(i * 3.1) * 14,
  width: 24 + (i % 4) * 10,
}));

let lastTime = 0;
let elapsed = 0;

function update(dt) {
  elapsed += dt;

  for (const fog of fogLayers) {
    fog.x -= fog.speed * dt;
    if (fog.x + fog.radius < 0) {
      fog.x = WIDTH + fog.radius;
    }
  }
}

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
  for (const star of stars) {
    const twinkle = 0.35 + 0.65 * Math.abs(Math.sin(elapsed * star.speed + star.phase));
    ctx.fillStyle = `rgba(195, 210, 235, ${twinkle * 0.7})`;
    ctx.beginPath();
    ctx.arc(star.x, star.y, star.size, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawMoon() {
  const mx = WIDTH * 0.78;
  const my = HEIGHT * 0.22;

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

  // Subtle shadow crater for crescent/eerie look
  ctx.fillStyle = "rgba(12, 18, 30, 0.22)";
  ctx.beginPath();
  ctx.arc(mx - 8, my - 5, 10, 0, Math.PI * 2);
  ctx.fill();
}

function drawTreelineAndRoad() {
  const horizonY = HEIGHT * 0.68;

  ctx.fillStyle = "#06090f";
  for (const tree of trees) {
    ctx.beginPath();
    ctx.moveTo(tree.x, horizonY - tree.height);
    ctx.lineTo(tree.x - tree.width / 2, horizonY + 12);
    ctx.lineTo(tree.x + tree.width / 2, horizonY + 12);
    ctx.closePath();
    ctx.fill();
  }

  // Ground / road silhouette
  ctx.fillStyle = "#07090e";
  ctx.fillRect(0, horizonY, WIDTH, HEIGHT - horizonY);

  ctx.fillStyle = "#0e121a";
  ctx.fillRect(0, horizonY + 62, WIDTH, 90);

  // Dashed lane line
  ctx.fillStyle = "rgba(175, 148, 86, 0.22)";
  for (let x = -40; x < WIDTH + 60; x += 90) {
    ctx.fillRect(x, horizonY + 104, 44, 4);
  }
}

function drawFog() {
  for (const fog of fogLayers) {
    const grad = ctx.createRadialGradient(fog.x, fog.y, 10, fog.x, fog.y, fog.radius);
    grad.addColorStop(0, `rgba(110, 130, 160, ${fog.alpha})`);
    grad.addColorStop(1, "rgba(110, 130, 160, 0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(fog.x, fog.y, fog.radius, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawTitle() {
  const flicker = 0.88 + 0.12 * Math.sin(elapsed * 2.1) * Math.sin(elapsed * 7.3);

  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  ctx.font = 'bold 54px "Courier New", Courier, monospace';
  ctx.fillStyle = `rgba(210, 220, 235, ${0.9 * flicker})`;
  ctx.shadowColor = "rgba(130, 20, 32, 0.7)";
  ctx.shadowBlur = 18;
  ctx.fillText("NIGHT BUS", WIDTH / 2, HEIGHT * 0.42);

  ctx.shadowBlur = 0;
  ctx.font = '15px "Courier New", Courier, monospace';
  ctx.fillStyle = "rgba(150, 165, 190, 0.65)";
  ctx.fillText("960 × 600 CANVAS READY", WIDTH / 2, HEIGHT * 0.51);
  ctx.restore();
}

function drawVignette() {
  const vignette = ctx.createRadialGradient(
    WIDTH / 2,
    HEIGHT / 2,
    HEIGHT * 0.3,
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
  drawBackground();
  drawStars();
  drawMoon();
  drawTreelineAndRoad();
  drawFog();
  drawTitle();
  drawVignette();
}

function loop(timestamp) {
  const dt = lastTime ? Math.min((timestamp - lastTime) / 1000, 0.05) : 0;
  lastTime = timestamp;

  update(dt);
  render();
  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
