import { FaceLandmarker, FilesetResolver } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/vision_bundle.mjs";

const $ = id => document.getElementById(id);
const video = $('video'), canvas = $('gameCanvas'), ctx = canvas.getContext('2d');
const startScreen = $('startScreen'), rotateScreen = $('rotateScreen'), loadingScreen = $('loadingScreen'), deniedScreen = $('deniedScreen');
const hpBar = $('hpBar'), p1HpEl = $('p1Hp'), p2HpEl = $('p2Hp');
const statusOverlay = $('statusOverlay'), statusText = $('statusText'), countdownText = $('countdownText');
const winScreen = $('winScreen'), winnerText = $('winnerText');

const MAX_HP = 3, HIT_COOLDOWN = 550, SMOOTHING = .15, GRACE_MS = 800;
const ATTACK_DIST = .05, THRUST_EXTEND = .75, THRUST_DUR = 180, VERT_SENS = 6;
const SWORD_REST = .25, SWORD_LEN = .35;

let phase = 'start', faceLandmarker = null, audioCtx = null, animFrame = null, lastTime = 0;
let countdownValue = 3, countdownInterval = null, effects = [];
let isLandscape = innerWidth > innerHeight;
let p1 = mkPlayer(), p2 = mkPlayer();

function mkPlayer() {
  return {
    hp: MAX_HP, swordExt: 0, swordTarget: 0, swordY: 0, swordTargetY: 0,
    cd: 0, flash: 0, neutralX: .5, neutralY: .5, on: false,
    noseX: .5, noseY: .5, headW: .1, headH: .1,
    prevNoseX: .5, trackX0: .5,
    attacking: false, attackDir: 0, attackTimer: 0, attackStartX: 0,
    lastSeen: 0, lostTimer: 0, faceCX: .5, faceCY: .5,
    shoulderX: .5, shoulderY: .5, hasPose: false,
    bodyX: .5, bodyY: .5
  };
}

function lerp(a, b, t) { return a + (b - a) * t; }
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

// ── Orientation ──

function checkOrientation() {
  isLandscape = innerWidth > innerHeight;
  if (phase === 'start' || phase === 'orientation') return;
  if (!isLandscape) { phase = 'orientation'; showRotate(); }
  else if (phase === 'orientation') { phase = 'detecting'; hideRotate(); showStatus("Show both players to the camera"); }
}
function showRotate() { rotateScreen.classList.remove('hidden'); }
function hideRotate() { rotateScreen.classList.add('hidden'); }

// ── MediaPipe ──

async function initMP() {
  try {
    const v = await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm");
    faceLandmarker = await FaceLandmarker.createFromOptions(v, {
      baseOptions: { modelAssetPath: "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task", delegate: "GPU" },
      outputFaceBlendshapes: false, runningMode: "VIDEO", numFaces: 2
    });
    return true;
  } catch (e) { console.error("MP fail:", e); return false; }
}

// ── Camera ──

async function initCam() {
  try {
    const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    video.srcObject = s; await video.play(); return true;
  } catch (e) { console.error("Cam fail:", e); return false; }
}

function resize() {
  const d = devicePixelRatio || 1;
  canvas.width = innerWidth * d; canvas.height = innerHeight * d;
  ctx.setTransform(d, 0, 0, d, 0, 0);
}

// ── Face Detection ──

function faceBBox(lm) {
  let x0 = 1, x1 = 0, y0 = 1, y1 = 0;
  for (const p of lm) { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; }
  return { x0, x1, y0, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
}

function detect() {
  if (!faceLandmarker || video.readyState < 2) return;
  let r; try { r = faceLandmarker.detectForVideo(video, performance.now()); } catch (e) { return; }
  const all = r.faceLandmarks || [];
  const now = performance.now();
  p1.on = false; p2.on = false;

  if (all.length >= 2) {
    const faces = all.map(l => ({ l, b: faceBBox(l) })).sort((a, b) => a.b.cx - b.b.cx);
    const fLow = faces[0], fHigh = faces[1];

    // High cx in raw = appears LEFT after CSS mirror = Player 1
    p1.on = true; p1.lastSeen = now; p1.lostTimer = 0;
    p1.faceCX = fHigh.b.cx; p1.faceCY = fHigh.b.cy;
    p1.headW = fHigh.b.w; p1.headH = fHigh.b.h;
    p1.noseX = fHigh.l[1].x; p1.noseY = fHigh.l[1].y;
    p1.shoulderX = (fHigh.l[2].x + fHigh.l[5].x) / 2;
    p1.shoulderY = (fHigh.l[2].y + fHigh.l[5].y) / 2;
    p1.bodyX = fHigh.b.cx; p1.bodyY = fHigh.b.cy + fHigh.b.h * .8;

    // Low cx in raw = appears RIGHT after CSS mirror = Player 2
    p2.on = true; p2.lastSeen = now; p2.lostTimer = 0;
    p2.faceCX = fLow.b.cx; p2.faceCY = fLow.b.cy;
    p2.headW = fLow.b.w; p2.headH = fLow.b.h;
    p2.noseX = fLow.l[1].x; p2.noseY = fLow.l[1].y;
    p2.shoulderX = (fLow.l[2].x + fLow.l[5].x) / 2;
    p2.shoulderY = (fLow.l[2].y + fLow.l[5].y) / 2;
    p2.bodyX = fLow.b.cx; p2.bodyY = fLow.b.cy + fLow.b.h * .8;
  } else if (all.length === 1) {
    const f = all[0]; const b = faceBBox(f);
    const cx = b.cx;
    if (cx >= .5) {
      p1.on = true; p1.lastSeen = now; p1.lostTimer = 0;
      p1.faceCX = b.cx; p1.faceCY = b.cy; p1.headW = b.w; p1.headH = b.h;
      p1.noseX = f[1].x; p1.noseY = f[1].y; p1.bodyX = b.cx; p1.bodyY = b.cy + b.h * .8;
    } else {
      p2.on = true; p2.lastSeen = now; p2.lostTimer = 0;
      p2.faceCX = b.cx; p2.faceCY = b.cy; p2.headW = b.w; p2.headH = b.h;
      p2.noseX = f[1].x; p2.noseY = f[1].y; p2.bodyX = b.cx; p2.bodyY = b.cy + b.h * .8;
    }
  }

  // Grace period: keep player active briefly after tracking lost
  if (!p1.on) { p1.lostTimer = now - p1.lastSeen; if (p1.lostTimer < GRACE_MS) p1.on = true; }
  if (!p2.on) { p2.lostTimer = now - p2.lastSeen; if (p2.lostTimer < GRACE_MS) p2.on = true; }
}

function updateDetect() {
  if (phase !== 'detecting') return;
  if (p1.on && p2.on) startCountdown();
  else if (p1.on || p2.on) setStatus("Waiting for Player 2...");
  else setStatus("Show both players to the camera");
}

// ── UI Helpers ──

function setStatus(m) { statusText.textContent = m; statusText.style.display = 'block'; countdownText.style.display = 'none'; }
function showNum(n) { statusText.style.display = 'none'; countdownText.style.display = 'block'; countdownText.textContent = n; countdownText.className = ''; countdownText.style.animation = 'none'; void countdownText.offsetHeight; countdownText.style.animation = ''; }
function showFight() { statusText.style.display = 'none'; countdownText.style.display = 'block'; countdownText.textContent = 'FIGHT!'; countdownText.className = 'fight'; countdownText.style.animation = 'none'; void countdownText.offsetHeight; countdownText.style.animation = ''; }

// ── Countdown ──

function startCountdown() {
  phase = 'countdown'; countdownValue = 3;
  p1.neutralX = p1.noseX; p1.neutralY = p1.noseY;
  p2.neutralX = p2.noseX; p2.neutralY = p2.noseY;
  p1.trackX0 = p1.noseX; p2.trackX0 = p2.noseX;
  p1.swordExt = 0; p1.swordTarget = 0; p1.swordY = 0; p1.swordTargetY = 0;
  p2.swordExt = 0; p2.swordTarget = 0; p2.swordY = 0; p2.swordTargetY = 0;
  p1.attacking = false; p1.attackTimer = 0; p2.attacking = false; p2.attackTimer = 0;
  p1.hp = MAX_HP; p2.hp = MAX_HP; p1.cd = 0; p2.cd = 0; p1.flash = 0; p2.flash = 0; effects = [];
  updateHP(); showNum(3);
  if (countdownInterval) clearInterval(countdownInterval);
  countdownInterval = setInterval(() => {
    countdownValue--;
    if (countdownValue > 0) showNum(countdownValue);
    else {
      clearInterval(countdownInterval); countdownInterval = null;
      showFight(); phase = 'fight';
      setTimeout(() => { if (phase === 'fight') statusOverlay.classList.add('hidden'); }, 900);
    }
  }, 1000);
}

// ── Sword / Attack Logic ──

function updateSwords(dt) {
  if (phase !== 'fight') return;

  function updateOne(pl, isP1) {
    if (!pl.on) return;
    const dx = pl.noseX - pl.trackX0;
    const forwardDir = isP1 ? -1 : 1; // Inverted for mirrored video
    const forwardMove = dx * forwardDir;

    // Trigger attack on deliberate forward movement
    if (forwardMove > ATTACK_DIST && !pl.attacking && pl.cd <= 0) {
      pl.attacking = true; pl.attackDir = forwardDir; pl.attackTimer = THRUST_DUR;
      pl.attackStartX = pl.noseX; pl.trackX0 = pl.noseX; // Reset neutral to prevent re-trigger
    }

    // Animate thrust: extend then retract
    if (pl.attacking) {
      pl.attackTimer -= dt;
      const t = 1 - Math.max(0, pl.attackTimer) / THRUST_DUR;
      if (t < .5) pl.swordTarget = lerp(0, THRUST_EXTEND, t * 2);
      else pl.swordTarget = lerp(THRUST_EXTEND, 0, (t - .5) * 2);
      if (pl.attackTimer <= 0) { pl.attacking = false; pl.swordTarget = 0; pl.attackTimer = 0; }
    }

    // Vertical sword control from head Y movement
    const vOffset = (pl.noseY - pl.neutralY) * VERT_SENS;
    pl.swordTargetY = clamp(vOffset, -.6, .6);

    // Smooth interpolation
    pl.swordExt = lerp(pl.swordExt, pl.swordTarget, SMOOTHING);
    pl.swordY = lerp(pl.swordY, pl.swordTargetY, SMOOTHING);
    pl.cd = Math.max(0, pl.cd - dt);
    pl.flash = Math.max(0, pl.flash - dt);
  }

  updateOne(p1, true);
  updateOne(p2, false);
  effects = effects.filter(e => { e.life -= dt; return e.life > 0; });
}

// ── Hit Detection ──

function checkHits() {
  if (phase !== 'fight') return;
  const w = innerWidth, h = innerHeight;
  const x1 = w * .28, x2 = w * .72;
  const sl = w * SWORD_LEN;

  function checkOne(attacker, defender, isP1, ax, dx) {
    if (!attacker.on || !defender.on) return;
    if (attacker.cd > 0) return;
    if (!attacker.attacking) return;
    const hr2 = Math.min(w, h) * .04;
    const armDir2 = isP1 ? 1 : -1;
    const handX2 = ax + hr2 * 2.5 * armDir2;
    const ext2 = SWORD_REST + attacker.swordExt;
    const tipX = handX2 + sl * ext2 * armDir2;
    const defBody = dx;
    const hitReach = isP1 ? tipX >= defBody - w * .06 : tipX <= defBody + w * .06;
    if (hitReach) {
      defender.hp = Math.max(0, defender.hp - 1); defender.flash = 250; attacker.cd = HIT_COOLDOWN;
      playHit(); addFx(dx, h * .45); updateHP();
      if (defender.hp <= 0) { phase = 'win'; setTimeout(() => showWin(isP1 ? 1 : 2), 600); }
    }
  }

  checkOne(p1, p2, true, x1, x2);
  checkOne(p2, p1, false, x2, x1);
}

// ── Effects & Win ──

function addFx(x, y) { effects.push({ x, y, life: 350, ml: 350 }); }
function showWin(w) {
  winScreen.classList.remove('hidden'); statusOverlay.classList.add('hidden');
  winnerText.textContent = 'PLAYER ' + w + ' WINS!';
  winnerText.className = w === 1 ? 'winner-p1' : 'winner-p2';
}
function updateHP() {
  p1HpEl.textContent = '\u2764\uFE0F'.repeat(p1.hp) + '\u2B1B'.repeat(MAX_HP - p1.hp);
  p2HpEl.textContent = '\u2764\uFE0F'.repeat(p2.hp) + '\u2B1B'.repeat(MAX_HP - p2.hp);
}

// ── Audio ──

function playHit() {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const t = audioCtx.currentTime;
    const o1 = audioCtx.createOscillator(), o2 = audioCtx.createOscillator(), g = audioCtx.createGain();
    o1.connect(g); o2.connect(g); g.connect(audioCtx.destination);
    o1.type = 'sawtooth'; o1.frequency.setValueAtTime(800, t); o1.frequency.exponentialRampToValueAtTime(200, t + .1);
    o2.type = 'square'; o2.frequency.setValueAtTime(400, t); o2.frequency.exponentialRampToValueAtTime(100, t + .12);
    g.gain.setValueAtTime(.15, t); g.gain.exponentialRampToValueAtTime(.001, t + .12);
    o1.start(t); o2.start(t); o1.stop(t + .12); o2.stop(t + .12);
  } catch (e) {}
}

// ── Rendering ──

function render() {
  const w = innerWidth, h = innerHeight; ctx.clearRect(0, 0, w, h);
  if (phase === 'fight' || phase === 'countdown' || phase === 'win') {
    drawDuelist(p1, w * .28, h * .5, true);
    drawDuelist(p2, w * .72, h * .5, false);
    drawSwords(w, h);
    drawFx();
  }
}

function drawDuelist(pl, x, y, isP1) {
  const w = innerWidth, h = innerHeight;
  const hr = Math.min(w, h) * .04, bl = h * .15, ll = h * .1;
  const hy = y - bl - hr, by = y + ll;
  const mc = isP1 ? '#4af' : '#f44', md = isP1 ? '#26a' : '#a22';
  ctx.save();
  if (pl.flash > 0 && Math.sin(pl.flash * .05) > 0) { ctx.shadowColor = '#fff'; ctx.shadowBlur = 30; }

  // HP bar above character
  const bw = w * .1, bh = 6, bx = x - bw / 2, bb = hy - hr - 16, r = pl.hp / MAX_HP;
  ctx.fillStyle = '#222'; ctx.beginPath(); ctx.roundRect(bx, bb, bw, bh, 3); ctx.fill();
  ctx.fillStyle = r > .5 ? '#4c4' : r > .25 ? '#ca2' : '#c33';
  ctx.beginPath(); ctx.roundRect(bx, bb, bw * r, bh, 3); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.roundRect(bx, bb, bw, bh, 3); ctx.stroke();
  ctx.fillStyle = mc; ctx.font = `bold ${Math.max(10, w * .018)}px Arial,sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
  ctx.fillText(isP1 ? 'P1' : 'P2', x, bb - 3);

  // Head (profile view)
  ctx.beginPath(); ctx.arc(x, hy, hr, 0, Math.PI * 2); ctx.fillStyle = '#fc8'; ctx.fill(); ctx.strokeStyle = '#a84'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#222';
  const eyeOff = isP1 ? hr * .15 : -hr * .15;
  ctx.beginPath(); ctx.arc(x + eyeOff, hy - hr * .08, hr * .1, 0, Math.PI * 2); ctx.fill();
  const noseOff = isP1 ? hr * .45 : -hr * .45;
  ctx.fillStyle = '#d93';
  ctx.beginPath(); ctx.arc(x + noseOff, hy + hr * .1, hr * .12, 0, Math.PI * 2); ctx.fill();

  // Body
  ctx.strokeStyle = mc; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x, hy + hr); ctx.lineTo(x, by - ll); ctx.stroke();
  ctx.fillStyle = mc; ctx.beginPath(); ctx.roundRect(x - 7, hy + hr + 3, 14, bl - 12, 3); ctx.fill();

  // Legs
  ctx.strokeStyle = md; ctx.lineWidth = 4;
  const legSpd = ll * .35;
  ctx.beginPath(); ctx.moveTo(x, by - ll); ctx.lineTo(x - legSpd, by); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x, by - ll); ctx.lineTo(x + legSpd, by); ctx.stroke();

  // Sword arm (extends toward opponent)
  const armDir = isP1 ? 1 : -1;
  const armX = x + hr * 2.5 * armDir;
  const armY = hy + bl * .4;
  ctx.strokeStyle = '#fc8'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(x, armY); ctx.lineTo(armX, armY); ctx.stroke();

  // Shield arm (opposite side)
  const shieldX = x - hr * 2 * armDir;
  ctx.beginPath(); ctx.moveTo(x, armY); ctx.lineTo(shieldX, armY + 4); ctx.stroke();
  ctx.fillStyle = md; ctx.beginPath(); ctx.arc(shieldX, armY + 4, 7, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();

  ctx.restore();
}

function drawSwords(w, h) {
  function drawSword(pl, x, cy, isP1) {
    if (!pl.on && pl.lostTimer > 200) return;
    const hr = Math.min(w, h) * .04;
    const bl = h * .15;
    const armDir = isP1 ? 1 : -1;
    const armY = cy - bl * .6 - hr;
    const handX = x + hr * 2.5 * armDir;
    const handY = armY;
    const sl = w * SWORD_LEN;
    const ext = SWORD_REST + pl.swordExt;
    const tipX = handX + sl * ext * armDir;
    const tipY = handY + pl.swordY * h * .08;

    ctx.save();
    if (pl.flash > 0 && Math.sin(pl.flash * .05) > 0) { ctx.shadowColor = '#ff0'; ctx.shadowBlur = 20; }

    // Arm line to hand
    ctx.strokeStyle = '#fc8'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(handX, handY); ctx.lineTo(tipX, tipY); ctx.stroke();

    // Sword blade (polygon)
    const bw = 4, bl2 = sl * ext;
    ctx.fillStyle = '#ddd';
    const ang = Math.atan2(tipY - handY, tipX - handX);
    ctx.save(); ctx.translate(handX, handY); ctx.rotate(ang);
    ctx.beginPath(); ctx.moveTo(0, -bw); ctx.lineTo(bl2, -bw * .6); ctx.lineTo(bl2 + 8, 0); ctx.lineTo(bl2, bw * .6); ctx.lineTo(0, bw); ctx.closePath();
    ctx.fill(); ctx.strokeStyle = '#999'; ctx.lineWidth = 1; ctx.stroke();
    ctx.restore();

    // Sword guard
    ctx.strokeStyle = '#8B4513'; ctx.lineWidth = 4;
    const gx = handX + Math.cos(ang) * 3, gy = handY + Math.sin(ang) * 3;
    ctx.beginPath(); ctx.moveTo(gx - Math.sin(ang) * 8, gy + Math.cos(ang) * 8); ctx.lineTo(gx + Math.sin(ang) * 8, gy - Math.cos(ang) * 8); ctx.stroke();

    // Attack spark effect
    if (pl.attacking) {
      const ap = 1 - Math.max(0, pl.attackTimer) / THRUST_DUR;
      const sparkR = 8 + ap * 15;
      ctx.globalAlpha = (1 - ap) * .7;
      ctx.strokeStyle = '#ff0'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(tipX, tipY, sparkR, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(tipX, tipY, sparkR * .5, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  const x1 = w * .28, x2 = w * .72, cy = h * .5;
  drawSword(p1, x1, cy, true);
  drawSword(p2, x2, cy, false);
}

function drawFx() {
  for (const e of effects) {
    const p = 1 - e.life / e.ml, r = 15 + p * 25, a = 1 - p;
    ctx.save(); ctx.globalAlpha = a;
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(e.x, e.y, r, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#ff0'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(e.x, e.y, r * .6, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
}

// ── Game Loop ──

function gameLoop(ts = 0) {
  const dt = ts - lastTime; lastTime = ts;
  detect(); updateDetect();
  if (phase === 'fight' || phase === 'countdown') { updateSwords(dt); checkHits(); }
  render(); animFrame = requestAnimationFrame(gameLoop);
}

// ── Reset ──

function resetGame() {
  p1 = mkPlayer(); p2 = mkPlayer(); effects = [];
  phase = isLandscape ? 'detecting' : 'orientation';
  winScreen.classList.add('hidden');
  if (isLandscape) {
    hideRotate(); statusOverlay.classList.remove('hidden'); hpBar.classList.remove('hidden');
    setStatus("Show both players to the camera"); updateHP();
  } else {
    showRotate(); statusOverlay.classList.add('hidden'); hpBar.classList.add('hidden');
  }
}

// ── Event Listeners ──

$('startBtn').addEventListener('click', async () => {
  startScreen.classList.add('hidden');
  if (!isLandscape) { phase = 'orientation'; showRotate(); return; }
  loadingScreen.classList.remove('hidden');
  const ok = await initMP();
  if (!ok) { loadingScreen.classList.add('hidden'); deniedScreen.classList.remove('hidden'); return; }
  loadingScreen.classList.add('hidden');
  const cam = await initCam();
  if (!cam) { deniedScreen.classList.remove('hidden'); return; }
  phase = 'detecting'; video.classList.remove('hidden'); canvas.classList.remove('hidden');
  hpBar.classList.remove('hidden'); statusOverlay.classList.remove('hidden');
  setStatus("Show both players to the camera"); resize(); updateHP();
  lastTime = performance.now(); gameLoop();
});

$('retryBtn').addEventListener('click', async () => {
  const cam = await initCam(); if (!cam) return;
  deniedScreen.classList.add('hidden'); phase = 'detecting';
  video.classList.remove('hidden'); canvas.classList.remove('hidden');
  hpBar.classList.remove('hidden'); statusOverlay.classList.remove('hidden');
  setStatus("Show both players to the camera"); resize(); updateHP();
  lastTime = performance.now(); gameLoop();
});

$('playAgainBtn').addEventListener('click', resetGame);

addEventListener('resize', () => { checkOrientation(); if (phase !== 'start' && phase !== 'orientation') resize(); });

checkOrientation();
