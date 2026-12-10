/* DEEP CORE: a one-table pinball game for the RailOS desktop.
 *
 * You're a scout orb dropped into a derelict mining station overrun by
 * something that glows. Light C-O-R-E on the top lanes to crack the core open,
 * then hit it. The pulsing pods are bumpers; the three eggs on the left wall
 * drop when hit and raise the multiplier when all three are down.
 *
 * The table is 320 x 480 units. Physics runs in fixed 1/240 s steps: gravity,
 * circle-against-segment collisions, and flippers whose own speed is added to
 * whatever they hit, which is what makes a flipper shot feel like a shot.
 *
 * Keys work only while the table has focus: Z / left arrow and / or right
 * arrow for the flippers, space or down arrow held to pull the plunger. On a
 * touch screen, each half of the table is a flipper, and holding anywhere
 * while the ball is in the launch lane pulls the plunger. */

const W = 320;
const H = 480;
const STEP = 1 / 240;
const GRAVITY = 820;
const BALL_R = 7;
const MAX_SPEED = 1500;
const FLIP_LEN = 52;
const FLIP_R = 5;
const FLIP_REST = 0.5;
const FLIP_UP = -0.48;
const FLIP_SPEED = 26;
const LANE = { x: 297, y: 456 };

const seg = (x1, y1, x2, y2, kick = 0, e = 0.45) => ({ x1, y1, x2, y2, kick, e });

/* The walls, drawn clockwise from the bottom of the left funnel. The top is an
 * ellipse so the launch shot curls round to the left. */
function walls() {
  const out = [
    seg(12, 380, 96, 446),
    seg(12, 150, 12, 380),
    seg(286, 380, 224, 446),
    seg(286, 178, 286, 380),
    seg(286, 380, 286, 480),
    seg(308, 150, 308, 480),
    seg(286, 470, 308, 470),
  ];
  const steps = 22;
  for (let i = 0; i < steps; i += 1) {
    const a = Math.PI + (Math.PI * i) / steps;
    const b = Math.PI + (Math.PI * (i + 1)) / steps;
    out.push(seg(160 + 148 * Math.cos(a), 150 + 135 * Math.sin(a), 160 + 148 * Math.cos(b), 150 + 135 * Math.sin(b), 0, 0.3));
  }
  // Slingshots: the faces above each flipper kick the ball back up.
  out.push(seg(44, 336, 80, 404, 330, 0.5), seg(44, 336, 44, 392), seg(44, 392, 80, 404));
  out.push(seg(254, 336, 218, 404, 330, 0.5), seg(254, 336, 254, 392), seg(254, 392, 218, 404));
  return out;
}

const PODS = [{ x: 118, y: 196 }, { x: 202, y: 196 }, { x: 160, y: 250 }];
const LANES = ["C", "O", "R", "E"].map((letter, i) => ({ letter, x: 115 + i * 30, y: 62 }));
const EGG_SPOTS = [{ x: 30, y: 232 }, { x: 30, y: 262 }, { x: 30, y: 292 }];
const CORE = { x: 160, y: 124, r: 11 };

export function createPinball(canvas, { onScore, highScore = 0 } = {}) {
  const g = canvas.getContext("2d");
  const WALLS = walls();
  const flippers = [
    { x: 98, y: 440, side: 1, a: FLIP_REST, w: 0, up: false },
    { x: 222, y: 440, side: -1, a: FLIP_REST, w: 0, up: false },
  ];

  let ball = null;
  let balls = 3;
  let score = 0;
  let high = highScore;
  let mult = 1;
  let lit = [false, false, false, false];
  let eggs = [true, true, true];
  let coreOpen = 0;
  let plunge = 0;
  let pulling = false;
  let flash = { text: "", until: 0 };
  let over = false;
  let paused = true;
  let clock = 0;
  let last = 0;
  let frame = 0;

  const say = (text, ms = 1600) => { flash = { text, until: clock + ms / 1000 }; };
  const add = (points) => {
    score += points * mult;
    if (score > high) high = score;
    onScore?.({ score, balls, high, mult, over });
  };

  function serve() {
    ball = { x: LANE.x, y: LANE.y, vx: 0, vy: 0, inLane: true };
    plunge = 0;
  }

  function newGame() {
    balls = 3;
    score = 0;
    mult = 1;
    lit = [false, false, false, false];
    eggs = [true, true, true];
    coreOpen = 0;
    over = false;
    serve();
    say("DROP IN");
    add(0);
  }

  /* ---------- Physics ---------- */

  function closest(px, py, s) {
    const dx = s.x2 - s.x1;
    const dy = s.y2 - s.y1;
    const t = Math.max(0, Math.min(1, ((px - s.x1) * dx + (py - s.y1) * dy) / (dx * dx + dy * dy || 1)));
    return { x: s.x1 + dx * t, y: s.y1 + dy * t };
  }

  /* Bounce the ball off a point at distance reach, moving at (sx, sy) itself. */
  function bounce(cx, cy, reach, e, sx = 0, sy = 0, kick = 0) {
    let nx = ball.x - cx;
    let ny = ball.y - cy;
    const d = Math.hypot(nx, ny);
    if (d >= reach || d === 0) return false;
    nx /= d;
    ny /= d;
    ball.x = cx + nx * reach;
    ball.y = cy + ny * reach;
    const rx = ball.vx - sx;
    const ry = ball.vy - sy;
    const vn = rx * nx + ry * ny;
    if (vn < 0) {
      ball.vx = rx - (1 + e) * vn * nx + sx;
      ball.vy = ry - (1 + e) * vn * ny + sy;
      if (kick && -vn > 40) {
        ball.vx += nx * kick;
        ball.vy += ny * kick;
      }
    }
    return true;
  }

  function flipperTip(f) {
    const angle = f.side === 1 ? f.a : Math.PI - f.a;
    return { x: f.x + Math.cos(angle) * FLIP_LEN, y: f.y + Math.sin(angle) * FLIP_LEN };
  }

  function step() {
    for (const f of flippers) {
      const target = f.up ? FLIP_UP : FLIP_REST;
      const before = f.a;
      const move = FLIP_SPEED * STEP * (f.up ? 1 : 0.7);
      f.a = target < f.a ? Math.max(target, f.a - move) : Math.min(target, f.a + move);
      // Angular speed on screen: the right flipper turns the other way.
      f.w = ((f.a - before) / STEP) * f.side;
    }
    if (!ball) return;

    if (ball.inLane) {
      if (pulling) plunge = Math.min(1, plunge + STEP * 1.1);
      ball.x = LANE.x;
      ball.y = LANE.y + plunge * 12;
      return;
    }

    ball.vy += GRAVITY * STEP;
    const speed = Math.hypot(ball.vx, ball.vy);
    if (speed > MAX_SPEED) {
      ball.vx *= MAX_SPEED / speed;
      ball.vy *= MAX_SPEED / speed;
    }
    ball.x += ball.vx * STEP;
    ball.y += ball.vy * STEP;

    for (const s of WALLS) {
      const c = closest(ball.x, ball.y, s);
      if (bounce(c.x, c.y, BALL_R, s.e, 0, 0, s.kick) && s.kick) add(10);
    }

    for (const f of flippers) {
      const tip = flipperTip(f);
      const c = closest(ball.x, ball.y, { x1: f.x, y1: f.y, x2: tip.x, y2: tip.y });
      // The flipper surface's own velocity where it touches the ball.
      bounce(c.x, c.y, BALL_R + FLIP_R, 0.35, -f.w * (c.y - f.y), f.w * (c.x - f.x));
    }

    PODS.forEach((pod, i) => {
      if (bounce(pod.x, pod.y, BALL_R + 17, 0.6, 0, 0, 420)) {
        pod.hit = clock;
        add(100);
        if (i === 2 && Math.random() < 0.2) say("IT'S MOVING", 900);
      }
    });

    eggs.forEach((up, i) => {
      if (!up) return;
      const egg = EGG_SPOTS[i];
      if (bounce(egg.x, egg.y, BALL_R + 9, 0.5)) {
        eggs[i] = false;
        add(500);
        if (eggs.every((e) => !e)) {
          mult = Math.min(5, mult + 1);
          eggs = [true, true, true];
          say(`NEST CLEARED  x${mult}`);
        } else say("EGG DOWN", 800);
      }
    });

    if (bounce(CORE.x, CORE.y, BALL_R + CORE.r, 0.5, 0, 0, 200)) {
      if (coreOpen > clock) {
        add(5000);
        coreOpen = 0;
        lit = [false, false, false, false];
        say("CORE BREACHED", 2400);
      } else {
        add(50);
        say("CORE SEALED", 700);
      }
    }

    LANES.forEach((lane, i) => {
      if (Math.hypot(ball.x - lane.x, ball.y - lane.y) < 10 && !lit[i]) {
        lit[i] = true;
        add(250);
        if (lit.every(Boolean)) {
          coreOpen = clock + 20;
          say("CORE OPEN", 2000);
        }
      }
    });

    if (ball.y > H + 20) {
      ball = null;
      balls -= 1;
      if (balls > 0) {
        say(`BALL LOST  ${balls} LEFT`, 1400);
        setTimeout(serve, 900);
      } else {
        over = true;
        say("SIGNAL LOST", 600000);
      }
      add(0);
    }
  }

  /* ---------- Drawing ---------- */

  function glowLine(points, color, width = 2) {
    g.save();
    g.strokeStyle = color;
    g.lineWidth = width;
    g.shadowColor = color;
    g.shadowBlur = 8;
    g.lineCap = "round";
    g.beginPath();
    for (const s of points) {
      g.moveTo(s.x1, s.y1);
      g.lineTo(s.x2, s.y2);
    }
    g.stroke();
    g.restore();
  }

  function draw() {
    const scale = canvas.width / W;
    g.setTransform(scale, 0, 0, scale, 0, 0);
    const bg = g.createRadialGradient(160, 220, 20, 160, 240, 320);
    bg.addColorStop(0, "#1b1030");
    bg.addColorStop(1, "#06040b");
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);

    // Cavern growths, fixed so they don't shimmer.
    g.fillStyle = "rgba(120, 255, 170, 0.05)";
    for (const [x, y, r] of [[60, 120, 40], [250, 300, 50], [90, 330, 30], [230, 110, 30]]) {
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }

    glowLine(WALLS.filter((s) => !s.kick), "#ff8a1e");
    glowLine(WALLS.filter((s) => s.kick), "#ffd24a", 3);

    g.font = "bold 11px monospace";
    g.textAlign = "center";
    LANES.forEach((lane, i) => {
      g.fillStyle = lit[i] ? "#7dffb0" : "rgba(125, 255, 176, 0.25)";
      g.shadowColor = "#7dffb0";
      g.shadowBlur = lit[i] ? 10 : 0;
      g.fillText(lane.letter, lane.x, lane.y + 4);
    });
    g.shadowBlur = 0;

    const open = coreOpen > clock;
    const coreGlow = open ? "#ff3d5a" : "#4a2a55";
    g.fillStyle = coreGlow;
    g.shadowColor = coreGlow;
    g.shadowBlur = open ? 18 + Math.sin(clock * 10) * 6 : 4;
    g.beginPath();
    g.arc(CORE.x, CORE.y, CORE.r, 0, Math.PI * 2);
    g.fill();
    g.shadowBlur = 0;

    for (const pod of PODS) {
      const hit = clock - (pod.hit || -9) < 0.15;
      const pulse = 1 + Math.sin(clock * 3 + pod.x) * 0.06;
      g.fillStyle = hit ? "#e8c6ff" : "#7b3fc4";
      g.shadowColor = "#b86bff";
      g.shadowBlur = hit ? 22 : 10;
      g.beginPath();
      g.arc(pod.x, pod.y, 17 * pulse, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#1b0d2e";
      g.shadowBlur = 0;
      g.beginPath();
      g.arc(pod.x, pod.y, 7, 0, Math.PI * 2);
      g.fill();
    }

    eggs.forEach((up, i) => {
      const egg = EGG_SPOTS[i];
      g.fillStyle = up ? "#c9ff5a" : "rgba(201, 255, 90, 0.15)";
      g.beginPath();
      g.ellipse(egg.x, egg.y, 7, 9, 0, 0, Math.PI * 2);
      g.fill();
    });

    for (const f of flippers) {
      const tip = flipperTip(f);
      g.save();
      g.strokeStyle = "#ffb15c";
      g.shadowColor = "#ff8a1e";
      g.shadowBlur = 10;
      g.lineWidth = FLIP_R * 2;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(f.x, f.y);
      g.lineTo(tip.x, tip.y);
      g.stroke();
      g.restore();
    }

    if (ball) {
      const shine = g.createRadialGradient(ball.x - 2, ball.y - 2, 1, ball.x, ball.y, BALL_R);
      shine.addColorStop(0, "#ffffff");
      shine.addColorStop(1, "#5ad8ff");
      g.fillStyle = shine;
      g.shadowColor = "#5ad8ff";
      g.shadowBlur = 12;
      g.beginPath();
      g.arc(ball.x, ball.y, BALL_R, 0, Math.PI * 2);
      g.fill();
      g.shadowBlur = 0;
    }

    // The plunger.
    g.fillStyle = "#ff8a1e";
    g.fillRect(LANE.x - 6, LANE.y + 9 + plunge * 12, 12, 4);

    if (flash.until > clock || over) {
      g.fillStyle = "rgba(6, 4, 11, 0.7)";
      g.fillRect(0, 300, W, 30);
      g.fillStyle = over ? "#ff3d5a" : "#7dffb0";
      g.font = "bold 14px monospace";
      g.fillText(over ? "SIGNAL LOST · F2 NEW GAME" : flash.text, 150, 320);
    }
    if (paused && !over) {
      g.fillStyle = "rgba(6, 4, 11, 0.6)";
      g.fillRect(0, 0, W, H);
      g.fillStyle = "#ffd24a";
      g.font = "bold 13px monospace";
      g.fillText("PAUSED · CLICK TO PLAY", 160, 240);
    }
  }

  function loop(now) {
    frame = requestAnimationFrame(loop);
    const elapsed = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    if (!paused) {
      let left = elapsed;
      while (left > 0) {
        step();
        clock += STEP;
        left -= STEP;
      }
    }
    draw();
  }

  /* ---------- Controls ---------- */

  function launch() {
    if (!ball?.inLane || plunge < 0.05) return;
    ball.inLane = false;
    ball.vy = -(520 + plunge * 820);
    ball.vx = 0;
    plunge = 0;
  }

  const keys = { left: ["z", "Z", "ArrowLeft"], right: ["/", "?", "ArrowRight"], plunge: [" ", "ArrowDown"] };
  const flip = (side, up) => { flippers[side].up = up; };

  canvas.addEventListener("keydown", (event) => {
    if (event.key === "F2") {
      event.preventDefault();
      newGame();
      paused = false;
      return;
    }
    if (event.key === "F3" || event.key === "p") {
      paused = !paused;
      return;
    }
    if (paused && !over) paused = false;
    if (keys.left.includes(event.key)) flip(0, true);
    else if (keys.right.includes(event.key)) flip(1, true);
    else if (keys.plunge.includes(event.key)) pulling = true;
    else return;
    event.preventDefault();
  });
  canvas.addEventListener("keyup", (event) => {
    if (keys.left.includes(event.key)) flip(0, false);
    else if (keys.right.includes(event.key)) flip(1, false);
    else if (keys.plunge.includes(event.key)) {
      pulling = false;
      launch();
    } else return;
    event.preventDefault();
  });
  canvas.addEventListener("blur", () => {
    flip(0, false);
    flip(1, false);
    pulling = false;
    paused = true;
  });

  const pointers = new Map();
  canvas.addEventListener("pointerdown", (event) => {
    canvas.focus({ preventScroll: true });
    if (paused) {
      paused = false;
      if (over) newGame();
      return;
    }
    canvas.setPointerCapture?.(event.pointerId);
    if (ball?.inLane) {
      pulling = true;
      pointers.set(event.pointerId, "plunge");
      return;
    }
    const box = canvas.getBoundingClientRect();
    const side = event.clientX - box.left < box.width / 2 ? 0 : 1;
    pointers.set(event.pointerId, side);
    flip(side, true);
  });
  const release = (event) => {
    const what = pointers.get(event.pointerId);
    pointers.delete(event.pointerId);
    if (what === "plunge") {
      pulling = false;
      launch();
    } else if (what !== undefined) flip(what, false);
  };
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);

  function resize() {
    const box = canvas.parentElement.getBoundingClientRect();
    const scale = Math.max(0.4, Math.min(box.width / W, box.height / H));
    const dpr = window.devicePixelRatio || 1;
    canvas.style.width = `${Math.floor(W * scale)}px`;
    canvas.style.height = `${Math.floor(H * scale)}px`;
    canvas.width = Math.floor(W * scale * dpr);
    canvas.height = Math.floor(H * scale * dpr);
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas.parentElement);

  newGame();
  frame = requestAnimationFrame(loop);

  return {
    newGame: () => { newGame(); paused = false; canvas.focus(); },
    pause: () => { paused = true; },
    destroy: () => { cancelAnimationFrame(frame); observer.disconnect(); },
    // For tests: drive the table without a person.
    debug: {
      flippers,
      get ball() { return ball; },
      set ball(value) { ball = value; },
      get score() { return score; },
      get balls() { return balls; },
      launchAt: (p) => { plunge = p; launch(); },
      advance: (seconds) => {
        for (let t = 0; t < seconds; t += STEP) { step(); clock += STEP; }
        draw();
      },
    },
  };
}
