/* =====================================================================
   МАТВЕЙ-СИТИ — игра-подарок на 12-летие
   Всё написано на чистом JavaScript + Three.js (3D).
   Внизу ничего менять не нужно, а вот эти настройки — можно!
   ===================================================================== */
const CONFIG = {
  heroName: 'Матвей',
  brotherName: 'Брат',
  finaleTitle: 'С ДНЁМ РОЖДЕНИЯ, МАТВЕЙ!',
  finaleText: 'Тебе исполнилось 12! Желаем быть самым быстрым, самым смелым и самым счастливым — и в игре, и в жизни. ' +
              'Пусть каждый год будет ярче, чем этот город. Ты классный брат! Твой брат.',
};

(() => {
'use strict';

/* ---------- утилиты ---------- */
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const wrapA = a => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };
const el = id => document.getElementById(id);
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const rnd = mulberry32(12012012);
const pick = (arr, r = rnd) => arr[Math.floor(r() * arr.length)];

/* ---------- параметры города ---------- */
const G = 8, S = 80, RW = 16, CITY = G * S / 2;     // 8x8 кварталов, дороги шириной 16 м
const roadAt = i => (i - G / 2) * S;                // линия дороги №i (0..G)
const blockC = i => (i + 0.5 - G / 2) * S;          // центр квартала №i (0..G-1)
const LIM = CITY + 50;                              // граница карты
const GRAV = 20;

/* ---------- three.js ---------- */
THREE.ColorManagement.enabled = false;
const canvas = el('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
const scene = new THREE.Scene();
const SKY = 0x9fd4ff;
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 110, 560);
const camera = new THREE.PerspectiveCamera(74, 1, 0.1, 1000);
camera.rotation.order = 'YXZ';
scene.add(new THREE.HemisphereLight(0xffffff, 0x8a9a7a, 0.66));
const sun = new THREE.DirectionalLight(0xfff0cc, 0.5);
sun.position.set(120, 220, 80);
scene.add(sun);
function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

function canvasTex(w, h, draw, rep = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
const IMG = {}, FACE = {};
const loadImg = src => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = src; });

/* =====================================================================
   КОЛЛИЗИИ
   ===================================================================== */
const boxes = [];      // {x0,x1,z0,z1,top}
const circles = [];    // {x,z,r}
function addBox(cx, cz, w, d, top) { boxes.push({ x0: cx - w / 2, x1: cx + w / 2, z0: cz - d / 2, z1: cz + d / 2, top }); }

function pushOut(p, r, y) {
  let nxs = 0, nzs = 0, hit = false;
  for (let k = 0; k < boxes.length; k++) {
    const b = boxes[k];
    if (y > b.top) continue;
    if (p.x < b.x0 - r || p.x > b.x1 + r || p.z < b.z0 - r || p.z > b.z1 + r) continue;
    const cx = clamp(p.x, b.x0, b.x1), cz = clamp(p.z, b.z0, b.z1);
    const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
    if (d2 < r * r) {
      let nx, nz, pen;
      if (d2 > 1e-6) { const d = Math.sqrt(d2); nx = dx / d; nz = dz / d; pen = r - d; }
      else {
        const l = p.x - b.x0, rr = b.x1 - p.x, t = p.z - b.z0, bt = b.z1 - p.z, m = Math.min(l, rr, t, bt);
        if (m === l) { nx = -1; nz = 0; pen = l + r; } else if (m === rr) { nx = 1; nz = 0; pen = rr + r; }
        else if (m === t) { nx = 0; nz = -1; pen = t + r; } else { nx = 0; nz = 1; pen = bt + r; }
      }
      p.x += nx * pen; p.z += nz * pen; nxs += nx; nzs += nz; hit = true;
    }
  }
  for (let k = 0; k < circles.length; k++) {
    const c = circles[k];
    const dx = p.x - c.x, dz = p.z - c.z, rr = r + c.r;
    if (dx * dx + dz * dz < rr * rr) {
      const d = Math.sqrt(dx * dx + dz * dz) || 0.001;
      const nx = dx / d, nz = dz / d, pen = rr - d;
      p.x += nx * pen; p.z += nz * pen; nxs += nx; nzs += nz; hit = true;
    }
  }
  if (!hit) return null;
  const l = Math.hypot(nxs, nzs) || 1;
  return { nx: nxs / l, nz: nzs / l };
}

/* трамплин */
const ramps = [{ x: 160, z: 104, a: 0, L: 16, W: 8, H: 4.2 }];
function terrainH(x, z) {
  for (const r of ramps) {
    const dx = x - r.x, dz = z - r.z, s = Math.sin(r.a), c = Math.cos(r.a);
    const u = dx * s + dz * c, w = dx * c - dz * s;
    if (Math.abs(w) < r.W / 2 && u > -r.L / 2 && u < r.L / 2) return r.H * (u + r.L / 2) / r.L;
  }
  return 0;
}
const LAND = { x: 160, z: 142, r: 17 };   // зона приземления

/* =====================================================================
   МИР
   ===================================================================== */
const WINDOW_BASES = ['#d8c9b0', '#c7d2dc', '#e3b6a4', '#b8c9b0', '#d9d3c3', '#a9b4c2', '#e8d7a8', '#c5a9a0'];
const wallMats = WINDOW_BASES.map(base => {
  const tex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let cy = 0; cy < 4; cy++) for (let cx = 0; cx < 4; cx++) {
      const r = Math.random();
      g.fillStyle = r < 0.22 ? '#ffe9a0' : r < 0.65 ? '#5b8fb9' : '#3d6283';
      g.fillRect(cx * 64 + 12, cy * 64 + 12, 40, 36);
      g.fillStyle = 'rgba(255,255,255,.28)'; g.fillRect(cx * 64 + 12, cy * 64 + 12, 40, 7);
    }
    g.fillStyle = 'rgba(0,0,0,.08)'; for (let i = 0; i < 4; i++) g.fillRect(0, i * 64 + 58, w, 3);
  });
  return new THREE.MeshLambertMaterial({ map: tex });
});
const roofMat = new THREE.MeshLambertMaterial({ color: 0x8b8f94 });

function buildBox(cx, cz, w, d, h, mat) {
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, T = 16;
  for (let i = 0; i < 24; i++) {
    let u = uv.getX(i), v = uv.getY(i); const f = Math.floor(i / 4);
    if (f === 0 || f === 1) { u *= d / T; v *= h / T; } else if (f === 4 || f === 5) { u *= w / T; v *= h / T; }
    uv.setXY(i, u, v);
  }
  const m = new THREE.Mesh(g, [mat, mat, roofMat, roofMat, mat, mat]);
  m.position.set(cx, h / 2 + 0.25, cz);
  scene.add(m);
  addBox(cx, cz, w, d, h + 0.25);
  return m;
}

function labelTex(text, bg, fg, w = 512, h = 128, font = 'Impact, Arial Black, sans-serif', size = 80) {
  return canvasTex(w, h, (g) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.fillStyle = fg; g.font = size + 'px ' + font; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 4);
  }, false);
}
function makeLabel(text, color = '#fff') {
  const t = canvasTex(256, 64, (g) => {
    g.font = 'bold 38px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 8; g.strokeStyle = '#000'; g.strokeText(text, 128, 34);
    g.fillStyle = color; g.fillText(text, 128, 34);
  }, false);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false }));
  s.scale.set(2.6, 0.65, 1);
  return s;
}

/* земля, дороги, тротуары */
function buildGround() {
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(5000, 5000), new THREE.MeshLambertMaterial({ color: 0x7bb36a }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.06; scene.add(ground);

  const roadTex = canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#383b3e'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 500; i++) { g.fillStyle = 'rgba(0,0,0,' + (Math.random() * 0.14) + ')'; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    g.fillStyle = '#e9e9e9'; g.fillRect(6, 0, 3, h); g.fillRect(w - 9, 0, 3, h);
    g.fillStyle = '#f2c230'; g.fillRect(w / 2 - 1.5, 0, 3, h / 2);
  });
  const len = 2 * CITY + RW;
  roadTex.repeat.set(1, len / 16);
  const roadMat = new THREE.MeshLambertMaterial({ map: roadTex });
  const geo = new THREE.PlaneGeometry(RW, len);
  for (let i = 0; i <= G; i++) {
    const a = new THREE.Mesh(geo, roadMat); a.rotation.x = -Math.PI / 2; a.position.set(roadAt(i), 0.02, 0); scene.add(a);
    const b = new THREE.Mesh(geo, roadMat); b.rotation.set(-Math.PI / 2, 0, Math.PI / 2); b.position.set(0, 0.02, roadAt(i)); scene.add(b);
  }
  const inter = new THREE.InstancedMesh(new THREE.BoxGeometry(RW, 0.04, RW), new THREE.MeshLambertMaterial({ color: 0x383b3e }), (G + 1) * (G + 1));
  const slab = new THREE.InstancedMesh(new THREE.BoxGeometry(S - RW, 0.25, S - RW), new THREE.MeshLambertMaterial({ color: 0xa8a498 }), G * G);
  const m4 = new THREE.Matrix4(); let n = 0, k = 0;
  for (let i = 0; i <= G; i++) for (let j = 0; j <= G; j++) { m4.setPosition(roadAt(i), 0.04, roadAt(j)); inter.setMatrixAt(n++, m4); }
  for (let i = 0; i < G; i++) for (let j = 0; j < G; j++) { m4.setPosition(blockC(i), 0.125, blockC(j)); slab.setMatrixAt(k++, m4); }
  scene.add(inter); scene.add(slab);

  /* пешеходные переходы */
  const zebraMat = new THREE.MeshBasicMaterial({ color: 0xf0f0f0 });
  const zebra = new THREE.InstancedMesh(new THREE.BoxGeometry(1.1, 0.03, 4), zebraMat, (G + 1) * (G + 1) * 4 * 7);
  let zi = 0; const zm = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(1, 1, 1), ps = new THREE.Vector3();
  for (let i = 0; i <= G; i++) for (let j = 0; j <= G; j++) {
    for (const side of [0, 1, 2, 3]) {
      for (let s = -3; s <= 3; s++) {
        const cx = roadAt(i), cz = roadAt(j);
        if (side === 0) { ps.set(cx + s * 2, 0.06, cz - 11); q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0); }
        else if (side === 1) { ps.set(cx + s * 2, 0.06, cz + 11); q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0); }
        else if (side === 2) { ps.set(cx - 11, 0.06, cz + s * 2); q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2); }
        else { ps.set(cx + 11, 0.06, cz + s * 2); q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2); }
        zm.compose(ps, q, sc); zebra.setMatrixAt(zi++, zm);
      }
    }
  }
  scene.add(zebra);
}

/* пальмы */
function mergeGeos(list) {
  let pc = 0, ic = 0;
  list.forEach(g => { pc += g.attributes.position.count; ic += g.index.count; });
  const pos = new Float32Array(pc * 3), nor = new Float32Array(pc * 3), idx = new Uint32Array(ic);
  let po = 0, io = 0, vo = 0;
  list.forEach(g => {
    pos.set(g.attributes.position.array, po * 3); nor.set(g.attributes.normal.array, po * 3);
    for (let i = 0; i < g.index.count; i++) idx[io + i] = g.index.array[i] + vo;
    po += g.attributes.position.count; io += g.index.count; vo += g.attributes.position.count;
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}
function buildPalms(list) {
  const fr = [];
  for (let k = 0; k < 8; k++) {
    const g = new THREE.BoxGeometry(0.8, 0.08, 4.6); g.translate(0, 0, 2.3);
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.5, k * Math.PI / 4, 0, 'YXZ')));
    fr.push(g);
  }
  const crownGeo = mergeGeos(fr);
  const trunkGeo = new THREE.CylinderGeometry(0.2, 0.34, 7, 6); trunkGeo.translate(0, 3.5, 0);
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: 0x8a6a45 }), list.length);
  const crowns = new THREE.InstancedMesh(crownGeo, new THREE.MeshLambertMaterial({ color: 0x2f9142, side: THREE.DoubleSide }), list.length);
  const m = new THREE.Matrix4(), mc = new THREE.Matrix4();
  list.forEach((p, i) => {
    const s = p.s;
    m.makeScale(1, s, 1).setPosition(p.x, 0.25, p.z);
    trunks.setMatrixAt(i, m);
    mc.makeRotationY(p.r); mc.scale(new THREE.Vector3(s, s, s)); mc.setPosition(p.x, 0.25 + 7 * s, p.z);
    crowns.setMatrixAt(i, mc);
    circles.push({ x: p.x, z: p.z, r: 0.45 });
  });
  scene.add(trunks); scene.add(crowns);
}
function buildLamps(list) {
  const pole = new THREE.CylinderGeometry(0.1, 0.14, 7, 6); pole.translate(0, 3.5, 0);
  const head = new THREE.BoxGeometry(1.3, 0.18, 0.4); head.translate(0.5, 7, 0);
  const a = new THREE.InstancedMesh(pole, new THREE.MeshLambertMaterial({ color: 0x4a4f55 }), list.length);
  const b = new THREE.InstancedMesh(head, new THREE.MeshBasicMaterial({ color: 0xfff3c0 }), list.length);
  const m = new THREE.Matrix4();
  list.forEach((p, i) => {
    m.makeRotationY(p.r).setPosition(p.x, 0.25, p.z); a.setMatrixAt(i, m); b.setMatrixAt(i, m);
    circles.push({ x: p.x, z: p.z, r: 0.3 });
  });
  scene.add(a); scene.add(b);
}

/* особые места */
function polaroid(g, img, x, y, s, rot) {
  g.save(); g.translate(x, y); g.rotate(rot);
  g.fillStyle = '#fff'; g.fillRect(-s / 2 - 12, -s / 2 - 12, s + 24, s + 64);
  g.drawImage(img, -s / 2, -s / 2, s, s); g.restore();
}
function billboardTex(kind) {
  const cols = [['#ff8a3d', '#d83a7a'], ['#2bb3ff', '#6a3df0'], ['#ffd33d', '#ff5a4d']][kind];
  return canvasTex(1024, 512, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, cols[0]); gr.addColorStop(1, cols[1]);
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 60; i++) { g.fillStyle = 'hsla(' + (i * 47 % 360) + ',90%,65%,.7)'; g.fillRect(Math.random() * w, Math.random() * h, 12, 20); }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const T = (txt, x, y, sz, col = '#fff') => { g.font = sz + 'px Impact, Arial Black, sans-serif'; g.lineWidth = 12; g.strokeStyle = '#000'; g.strokeText(txt, x, y); g.fillStyle = col; g.fillText(txt, x, y); };
    if (kind === 0) { polaroid(g, IMG.hero, 220, 235, 280, -0.07); T('МАТВЕЙ', 680, 150, 130); T('12 ЛЕТ!', 680, 290, 170, '#ffe15a'); T('ЛЕГЕНДА ГОРОДА', 680, 410, 62); }
    else if (kind === 1) { polaroid(g, IMG.bro, 800, 235, 280, 0.07); T('ЛУЧШИЙ', 340, 130, 120); T('БРАТ ГОДА', 340, 260, 130, '#ffe15a'); T('поздравляет Матвея!', 340, 390, 60); }
    else { polaroid(g, IMG.hero, 200, 240, 240, -0.08); polaroid(g, IMG.bro, 830, 240, 240, 0.08); T('ВМЕСТЕ —', 515, 130, 110); T('КОМАНДА!', 515, 260, 140, '#fff'); T('С ДНЁМ РОЖДЕНИЯ!', 515, 400, 80, '#111'); }
  }, false);
}
function addBillboard(x, z, rotY, kind) {
  const grp = new THREE.Group();
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(24, 12), new THREE.MeshBasicMaterial({ map: billboardTex(kind), side: THREE.DoubleSide }));
  panel.position.y = 15; grp.add(panel);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(24.8, 12.8, 0.4), new THREE.MeshLambertMaterial({ color: 0x222222 }));
  frame.position.set(0, 15, -0.3); grp.add(frame);
  for (const sx of [-7, 7]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 9, 6), new THREE.MeshLambertMaterial({ color: 0x555555 })); p.position.set(sx, 4.5, -0.6); grp.add(p); }
  grp.position.set(x, 0.25, z); grp.rotation.y = rotY; scene.add(grp);
  addBox(x, z, 1, 1, 12);
}

const special = {};   // координаты важных мест
function buildSpecials() {
  /* ПЕКАРНЯ (квартал 6,2) */
  {
    const cx = 184, cz = -120;
    const pink = new THREE.MeshLambertMaterial({ color: 0xffa6c9 });
    const sign = new THREE.MeshBasicMaterial({ map: labelTex('ПЕКАРНЯ', '#ff5a9d', '#fff', 512, 160, undefined, 100) });
    const b = new THREE.Mesh(new THREE.BoxGeometry(24, 10, 22), [pink, sign, roofMat, roofMat, pink, pink]);
    b.position.set(cx, 5.25, cz); scene.add(b); addBox(cx, cz, 24, 22, 10.25);
    const aw = new THREE.Mesh(new THREE.BoxGeometry(3, 0.4, 14), new THREE.MeshLambertMaterial({ color: 0xff3d7f }));
    aw.position.set(cx - 13.2, 4.2, cz); aw.rotation.z = 0.35; scene.add(aw);
    /* торт на крыше */
    const cake = new THREE.Group();
    const cols = [0xfff0f5, 0xff8fbf, 0xffd36b];
    [[4.2, 2.2], [3.2, 2], [2.2, 1.8]].forEach(([r, h], i) => {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 20), new THREE.MeshLambertMaterial({ color: cols[i] }));
      c.position.y = [1.1, 3.2, 5.1][i]; cake.add(c);
    });
    for (let i = 0; i < 5; i++) {
      const cd = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 1.2, 6), new THREE.MeshLambertMaterial({ color: 0x5ad0ff }));
      const a = i / 5 * TAU; cd.position.set(Math.cos(a) * 1.0, 6.6, Math.sin(a) * 1.0); cake.add(cd);
      const fl = new THREE.Mesh(new THREE.SphereGeometry(0.2, 6, 6), new THREE.MeshBasicMaterial({ color: 0xffd83a })); fl.position.set(cd.position.x, 7.4, cd.position.z); cake.add(fl);
    }
    cake.position.set(cx, 10.25, cz); scene.add(cake); special.cake = cake;
    special.bakery = { x: 160, z: -120 };
  }
  /* ДОМ ДЛЯ ВЕЧЕРИНКИ (квартал 1,5) */
  {
    const cx = -186, cz = 120;
    const yellow = new THREE.MeshLambertMaterial({ color: 0xffe27a });
    const banner = new THREE.MeshBasicMaterial({ map: canvasTex(1024, 320, (g, w, h) => {
      g.fillStyle = '#ff3d7f'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 70; i++) { g.fillStyle = 'hsl(' + (i * 53 % 360) + ',90%,60%)'; g.fillRect(Math.random() * w, Math.random() * h, 14, 22); }
      g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = '88px Impact, Arial Black, sans-serif'; g.lineWidth = 10; g.strokeStyle = '#000';
      g.strokeText('С ДНЁМ РОЖДЕНИЯ!', w / 2, 90); g.fillText('С ДНЁМ РОЖДЕНИЯ!', w / 2, 90);
      g.fillStyle = '#ffe15a'; g.font = '110px Impact, Arial Black, sans-serif';
      g.strokeText('МАТВЕЙ 12', w / 2, 232); g.fillText('МАТВЕЙ 12', w / 2, 232);
    }, false) });
    const b = new THREE.Mesh(new THREE.BoxGeometry(24, 12, 22), [banner, yellow, roofMat, roofMat, yellow, yellow]);
    b.position.set(cx, 6.25, cz); scene.add(b); addBox(cx, cz, 24, 22, 12.25);
    const cols = [0xff4d6d, 0x4dabff, 0xffd33d, 0x6ee86e, 0xc86bff, 0xff944d];
    for (let i = 0; i < 16; i++) {
      const bal = new THREE.Mesh(new THREE.SphereGeometry(1.1, 10, 10), new THREE.MeshLambertMaterial({ color: cols[i % cols.length] }));
      bal.scale.y = 1.25;
      bal.position.set(cx - 11 + (i % 8) * 3.1, 15.5 + (i % 3) * 1.2 + (i > 7 ? 2.5 : 0), cz + (i < 8 ? -8 : 8));
      scene.add(bal);
      const str = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 3.2, 3), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      str.position.set(bal.position.x, bal.position.y - 2.4, bal.position.z); scene.add(str);
    }
    const num = new THREE.Sprite(new THREE.SpriteMaterial({ map: canvasTex(256, 256, (g) => {
      g.font = '230px Impact, Arial Black, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 16; g.strokeStyle = '#000';
      g.strokeText('12', 128, 140); g.fillStyle = '#ffe15a'; g.fillText('12', 128, 140);
    }, false), transparent: true }));
    num.scale.set(15, 15, 1); num.position.set(cx, 21, cz); scene.add(num);
    special.party = { x: -160, z: 120, hx: cx, hz: cz };
  }
  /* ТРАМПЛИН и автобусы (дорога x=160, z от 96 до 152) */
  {
    const r = ramps[0];
    const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.lineTo(r.L, 0); sh.lineTo(r.L, r.H); sh.lineTo(0, 0);
    const geo = new THREE.ExtrudeGeometry(sh, { depth: r.W, bevelEnabled: false });
    geo.translate(-r.L / 2, 0, -r.W / 2);
    const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0xffb21a }));
    m.rotation.y = r.a - Math.PI / 2; m.position.set(r.x, 0.03, r.z); scene.add(m);
    const busCols = [0xffc107, 0xe53935, 0x1e88e5];
    [[158, 121, 0], [162, 121, 1]].forEach(([bx, bz, ci]) => {
      const bus = new THREE.Mesh(new THREE.BoxGeometry(3, 3, 11), new THREE.MeshLambertMaterial({ color: busCols[ci] }));
      bus.position.set(bx, 1.55, bz); scene.add(bus);
      const win = new THREE.Mesh(new THREE.BoxGeometry(3.05, 0.9, 9.4), new THREE.MeshLambertMaterial({ color: 0x23394d }));
      win.position.set(bx, 2.1, bz); scene.add(win);
      addBox(bx, bz, 3, 11, 3.1);
    });
    const sg = new THREE.Mesh(new THREE.PlaneGeometry(9, 2.2), new THREE.MeshBasicMaterial({ map: labelTex('ТРАМПЛИН!', '#e53935', '#fff', 512, 128, undefined, 90), side: THREE.DoubleSide }));
    sg.position.set(160, 8, 88); sg.rotation.y = Math.PI; scene.add(sg);
    const p1 = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 8, 6), new THREE.MeshLambertMaterial({ color: 0x555555 })); p1.position.set(155.5, 4, 88); scene.add(p1);
    const p2 = p1.clone(); p2.position.x = 164.5; scene.add(p2);
    special.stunt = { rx: r.x, rz: r.z, endZ: r.z + r.L / 2 };
  }
  /* билборды */
  addBillboard(-40, -62, 0, 0);
  const edge = (i, j, side, kind) => {
    const cx = blockC(i), cz = blockC(j), o = 29.5;
    if (side === 'W') addBillboard(cx - o, cz, -Math.PI / 2, kind);
    else if (side === 'E') addBillboard(cx + o, cz, Math.PI / 2, kind);
    else if (side === 'N') addBillboard(cx, cz - o, Math.PI, kind);
    else addBillboard(cx, cz + o, 0, kind);
  };
  edge(4, 3, 'W', 2); edge(2, 3, 'E', 1); edge(5, 4, 'S', 0); edge(6, 5, 'W', 1);
  edge(2, 6, 'N', 2); edge(3, 1, 'S', 0); edge(5, 1, 'E', 2); edge(0, 4, 'E', 0);
}

function buildCity() {
  buildGround();
  const palms = [], lamps = [];
  const sp = { '3,3': 'park', '6,2': 'bakery', '1,5': 'party' };
  for (let i = 0; i < G; i++) for (let j = 0; j < G; j++) {
    const cx = blockC(i), cz = blockC(j), key = i + ',' + j, type = sp[key];
    if (!type) {
      const d = Math.hypot(cx, cz);
      for (const [ox, oz] of [[-14, -14], [14, -14], [-14, 14], [14, 14]]) {
        if (rnd() < 0.08) continue;
        const w = 16 + rnd() * 8, dd = 16 + rnd() * 8;
        let h = 10 + rnd() * 14;
        if (d < 200) h += (1 - d / 200) * rnd() * 55;
        if (rnd() < 0.15) h = 6 + rnd() * 6;
        buildBox(cx + ox, cz + oz, w, dd, h, pick(wallMats));
      }
    }
    if (type !== 'party' && type !== 'bakery') {
      for (const side of [0, 1, 2, 3]) for (let t = -20; t <= 20; t += 13.3) {
        if (rnd() < 0.3) continue;
        const o = 29, lx = (side < 2 ? t : (side === 2 ? -o : o)), lz = (side < 2 ? (side === 0 ? -o : o) : t);
        palms.push({ x: cx + lx + (rnd() - .5), z: cz + lz + (rnd() - .5), s: 0.85 + rnd() * 0.45, r: rnd() * TAU });
      }
    }
    if (type === 'park') {
      for (let k = 0; k < 18; k++) palms.push({ x: cx + (rnd() - .5) * 52, z: cz + (rnd() - .5) * 52, s: 0.8 + rnd() * 0.6, r: rnd() * TAU });
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) lamps.push({ x: cx + sx * 30, z: cz + sz * 30, r: sx > 0 ? Math.PI : 0 });
  }
  /* не сажаем пальмы у старта */
  const clean = palms.filter(p => !(Math.abs(p.x + 14) < 12 && Math.abs(p.z + 30) < 12));
  buildPalms(clean);
  buildLamps(lamps);
  buildSpecials();

  /* облака */
  for (let i = 0; i < 18; i++) {
    const c = new THREE.Group();
    for (let k = 0; k < 4; k++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(14 + rnd() * 10, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92, fog: false }));
      s.position.set(k * 18 - 28, rnd() * 6, rnd() * 10); s.scale.y = 0.45; c.add(s);
    }
    c.position.set((rnd() - .5) * 1400, 150 + rnd() * 70, (rnd() - .5) * 1400);
    c.userData.v = 2 + rnd() * 3; scene.add(c); clouds.push(c);
  }
}
const clouds = [];

/* =====================================================================
   ЛЮДИ (голова с настоящим фото!)
   ===================================================================== */
function makePerson(faceTex, o = {}) {
  const g = new THREE.Group();
  const M = c => new THREE.MeshLambertMaterial({ color: c });
  const skin = 0xf1c9a5, shirt = o.shirt ?? 0x4a90d9, pants = o.pants ?? 0x2b3a55, hair = o.hair ?? 0x3b2a1e;
  const part = (w, h, d, c, x, y, z, parent = g) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), M(c)); m.position.set(x, y, z); parent.add(m); return m; };
  part(0.56, 0.72, 0.32, shirt, 0, 1.2, 0);
  const legL = new THREE.Group(); legL.position.set(-0.14, 0.82, 0); g.add(legL); part(0.24, 0.82, 0.26, pants, 0, -0.41, 0, legL);
  const legR = new THREE.Group(); legR.position.set(0.14, 0.82, 0); g.add(legR); part(0.24, 0.82, 0.26, pants, 0, -0.41, 0, legR);
  const armL = new THREE.Group(); armL.position.set(-0.38, 1.5, 0); g.add(armL); part(0.16, 0.66, 0.18, shirt, 0, -0.3, 0, armL);
  const armR = new THREE.Group(); armR.position.set(0.38, 1.5, 0); g.add(armR); part(0.16, 0.66, 0.18, shirt, 0, -0.3, 0, armR);
  const faceMat = new THREE.MeshBasicMaterial({ map: faceTex });
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.52, 0.48), [M(skin), M(skin), M(hair), M(skin), faceMat, M(hair)]);
  head.position.y = 1.82; g.add(head);
  if (o.hat !== undefined) {
    const h = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.45, 8), M(o.hat)); h.position.set(0, 2.3, 0); g.add(h);
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6), M(0xffffff)); pom.position.set(0, 2.55, 0); g.add(pom);
  }
  return { g, head, armL, armR, legL, legR };
}

/* =====================================================================
   МАШИНЫ
   ===================================================================== */
const shadowGeo = new THREE.PlaneGeometry(2.4, 4.8);
const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false });
function newCar(color, plate, opt = {}) {
  const g = new THREE.Group(); g.rotation.order = 'YXZ';
  const bm = new THREE.MeshLambertMaterial({ color });
  const dark = new THREE.MeshLambertMaterial({ color: 0x17191c });
  const glass = new THREE.MeshLambertMaterial({ color: 0x2a4258, transparent: true, opacity: 0.38 });
  const add = (geo, mat, x, y, z, parent = g) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); parent.add(m); return m; };
  add(new THREE.BoxGeometry(1.95, 0.6, 4.3), bm, 0, 0.62, 0);
  add(new THREE.BoxGeometry(1.8, 0.14, 4.1), dark, 0, 0.3, 0);
  add(new THREE.BoxGeometry(1.7, 0.86, 2.1), glass, 0, 1.36, -0.25);
  add(new THREE.BoxGeometry(1.78, 0.08, 2.2), bm, 0, 1.81, -0.25);
  const lining = add(new THREE.PlaneGeometry(1.7, 2.1), new THREE.MeshBasicMaterial({ color: 0x80848a }), 0, 1.75, -0.25);
  lining.rotation.x = Math.PI / 2;
  for (const sx of [-1, 1]) { add(new THREE.BoxGeometry(0.08, 0.88, 0.1), bm, sx * 0.86, 1.37, 0.8); add(new THREE.BoxGeometry(0.08, 0.88, 0.14), bm, sx * 0.86, 1.37, -1.3); }
  const hl = new THREE.MeshBasicMaterial({ color: 0xfff3b0 }), tl = new THREE.MeshBasicMaterial({ color: 0xff2a2a });
  for (const sx of [-1, 1]) { add(new THREE.BoxGeometry(0.42, 0.16, 0.05), hl, sx * 0.62, 0.7, 2.16); add(new THREE.BoxGeometry(0.42, 0.14, 0.05), tl, sx * 0.62, 0.72, -2.16); }
  const ptex = labelTex(plate, '#f4f4f4', '#111', 256, 64, 'Arial Black, Arial', 40);
  const pf = add(new THREE.PlaneGeometry(0.56, 0.14), new THREE.MeshBasicMaterial({ map: ptex }), 0, 0.46, 2.17);
  const pr = add(new THREE.PlaneGeometry(0.56, 0.14), new THREE.MeshBasicMaterial({ map: ptex }), 0, 0.5, -2.17); pr.rotation.y = Math.PI;
  const wheels = [], pivots = [];
  const wg = new THREE.CylinderGeometry(0.37, 0.37, 0.3, 14); wg.rotateZ(Math.PI / 2);
  const wm = new THREE.MeshLambertMaterial({ color: 0x15161a }), hub = new THREE.MeshLambertMaterial({ color: 0xcfd3d8 });
  for (const fz of [1.35, -1.3]) for (const fx of [-1, 1]) {
    const p = new THREE.Group(); p.position.set(fx * 0.98, 0.37, fz); g.add(p);
    const w = new THREE.Mesh(wg, wm); p.add(w); wheels.push(w);
    const h = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.32, 8).rotateZ(Math.PI / 2), hub); w.add(h);
    if (fz > 0) pivots.push(p);
  }
  let interior = null, wheel = null;
  if (opt.interior) {
    interior = new THREE.Group(); g.add(interior);
    add(new THREE.BoxGeometry(1.75, 0.2, 0.55), new THREE.MeshLambertMaterial({ color: 0x1b1d21 }), 0, 0.8, 0.62, interior);
    add(new THREE.BoxGeometry(1.75, 0.07, 0.3), new THREE.MeshLambertMaterial({ color: 0x24272c }), 0, 0.93, 0.78, interior);
    wheel = new THREE.Group(); wheel.position.set(0.42, 1.0, 0.4); wheel.rotation.x = -0.5; interior.add(wheel);
    const tor = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.026, 8, 20), new THREE.MeshLambertMaterial({ color: 0x111214 })); wheel.add(tor);
    add(new THREE.BoxGeometry(0.3, 0.025, 0.025), new THREE.MeshLambertMaterial({ color: 0x111214 }), 0, 0, 0, wheel);
    add(new THREE.BoxGeometry(0.025, 0.15, 0.025), new THREE.MeshLambertMaterial({ color: 0x111214 }), 0, -0.075, 0, wheel);
    add(new THREE.BoxGeometry(0.26, 0.06, 0.04), new THREE.MeshLambertMaterial({ color: 0x1b1d21 }), 0, 1.7, 0.55, interior);
  }
  if (opt.head) {
    const hm = [new THREE.MeshLambertMaterial({ color: 0xf1c9a5 }), new THREE.MeshLambertMaterial({ color: 0xf1c9a5 }), new THREE.MeshLambertMaterial({ color: 0x3b2a1e }), new THREE.MeshLambertMaterial({ color: 0xf1c9a5 }), new THREE.MeshLambertMaterial({ color: 0x3b2a1e }), new THREE.MeshBasicMaterial({ map: opt.head })];
    const hd = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.48, 0.44), hm); hd.position.set(0.42, 1.28, -0.25); g.add(hd);
    const sh = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.5, 0.3), new THREE.MeshLambertMaterial({ color: 0x4a90d9 })); sh.position.set(0.42, 0.95, -0.2); g.add(sh);
  }
  scene.add(g);
  const shadow = new THREE.Mesh(shadowGeo, shadowMat); shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.06; scene.add(shadow);
  return { g, wheels, pivots, interior, wheel, shadow, x: 0, z: 0, y: 0, vx: 0, vz: 0, vy: 0, h: 0, steer: 0, pitch: 0, spin: 0,
    air: false, airT: 0, lastVyG: 0, onRamp: false, fromRamp: false, takeoff: null, maxSpeed: opt.maxSpeed ?? 46, accel: opt.accel ?? 17, isPlayer: !!opt.interior, vf: 0, slip: 0, ud: {} };
}
function placeCar(c, x, z, h) { c.x = x; c.z = z; c.h = h; c.y = 0; c.vx = c.vz = c.vy = 0; c.steer = 0; c.pitch = 0; c.air = false; c.lastVyG = 0; c.onRamp = false; c.fromRamp = false; syncCar(c); }
function syncCar(c) {
  c.g.position.set(c.x, c.y, c.z);
  c.g.rotation.set(c.pitch, c.h, 0);
  c.g.updateMatrixWorld(true);
  for (const w of c.wheels) w.rotation.x = c.spin;
  for (const p of c.pivots) p.rotation.y = c.steer;
  if (c.wheel) c.wheel.rotation.z = -c.steer * 3;
  c.shadow.position.set(c.x, 0.07, c.z); c.shadow.rotation.set(-Math.PI / 2, c.h, 0, 'YXZ');
}

/* физика машины (аркадная): inp = {thr:-1..1, steer:-1..1 (+1 = влево), hb:bool} */
function stepCar(c, inp, dt) {
  let sh = Math.sin(c.h), ch = Math.cos(c.h);
  let fx = sh, fz = ch, lx = ch, lz = -sh;
  let vf = c.vx * fx + c.vz * fz, vl = c.vx * lx + c.vz * lz;
  if (!c.air) {
    const sp = Math.abs(vf);
    const maxS = lerp(0.62, 0.11, clamp(sp / 38, 0, 1));
    c.steer += (inp.steer * maxS - c.steer) * Math.min(1, dt * 7);
    if (inp.thr > 0) {
      if (vf < -0.5) vf += 34 * dt; else vf += inp.thr * c.accel * (1 - clamp(vf / c.maxSpeed, 0, 1)) * dt;
    } else if (inp.thr < 0) {
      if (vf > 0.5) vf -= 40 * dt; else vf += inp.thr * 10 * (1 - clamp(-vf / 12, 0, 1)) * dt;
    } else {
      const dec = Math.min(Math.abs(vf), 4.2 * dt); vf -= Math.sign(vf) * dec;
    }
    vf -= vf * Math.abs(vf) * 0.0008 * dt;
    if (inp.hb) vf *= Math.exp(-0.55 * dt);
    c.vx = fx * vf + lx * vl; c.vz = fz * vf + lz * vl;
    c.h += (vf / 2.7) * Math.tan(c.steer) * dt * (inp.hb ? 1.2 : 1);
    sh = Math.sin(c.h); ch = Math.cos(c.h); fx = sh; fz = ch; lx = ch; lz = -sh;
    vf = c.vx * fx + c.vz * fz; vl = c.vx * lx + c.vz * lz;
    const grip = inp.hb ? 1.3 : 8.5;
    c.slip = Math.abs(vl);
    vl *= Math.exp(-grip * dt);
    c.vx = fx * vf + lx * vl; c.vz = fz * vf + lz * vl;
  }
  c.vf = vf;
  c.x += c.vx * dt; c.z += c.vz * dt;
  if (!c.air) c.spin += vf * dt / 0.37;
  c.x = clamp(c.x, -LIM, LIM); c.z = clamp(c.z, -LIM, LIM);

  /* высота, трамплин, прыжки */
  const gh = terrainH(c.x, c.z);
  if (!c.air) {
    const vyG = (gh - c.y) / Math.max(dt, 0.001);
    if (gh < c.y - 0.03 && c.lastVyG > 1.0) {
      c.air = true; c.vy = c.lastVyG; c.airT = 0; c.fromRamp = c.onRamp; c.takeoff = { x: c.x, z: c.z };
    } else { c.y = gh; c.lastVyG = lerp(c.lastVyG, vyG, 0.6); c.onRamp = gh > 0.05; }
  }
  if (c.air) {
    c.vy -= GRAV * dt; c.y += c.vy * dt; c.airT += dt;
    c.spin += c.vf * dt / 0.37;
    if (c.y <= gh) { const imp = -c.vy; c.y = gh; c.vy = 0; c.air = false; c.lastVyG = 0; onLanded(c, imp); }
  }
  const pt = !c.air ? Math.atan(c.lastVyG / Math.max(Math.abs(vf), 3)) * (vf >= 0 ? 1 : -1) : Math.atan2(c.vy, Math.max(Math.abs(vf), 6)) * 0.7;
  c.pitch += (-pt - c.pitch) * Math.min(1, dt * 7);

  /* столкновения: два круга на машину */
  if (c.y < 3.5) {
    const off = 1.1;
    for (const sgn of [1, -1]) {
      const px = c.x + fx * off * sgn, pz = c.z + fz * off * sgn, p = { x: px, z: pz };
      const hit = pushOut(p, 1.1, c.y);
      if (hit) {
        c.x += p.x - px; c.z += p.z - pz;
        const vn = c.vx * hit.nx + c.vz * hit.nz;
        if (vn < 0) {
          c.vx -= (1.25) * vn * hit.nx; c.vz -= (1.25) * vn * hit.nz;
          c.vx *= 0.88; c.vz *= 0.88;
          onCrash(c, -vn);
        }
      }
    }
  }
}

/* =====================================================================
   ЗВУК
   ===================================================================== */
const Snd = {
  ctx: null, master: null, muted: false, eng: null, skid: null, horn: null, radio: null, rIdx: 0, rStep: 0, rNext: 0, rTimer: 0, rGain: 0,
  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain(); this.master.gain.value = 0.8; this.master.connect(ctx.destination);
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 50;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420;
    const g = ctx.createGain(); g.gain.value = 0; o.connect(f); f.connect(g); g.connect(this.master); o.start();
    const o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = 25; const g2 = ctx.createGain(); g2.gain.value = 0.35; o2.connect(g2); g2.connect(f); o2.start();
    this.eng = { o, o2, f, g };
    const len = ctx.sampleRate; const buf = ctx.createBuffer(1, len, ctx.sampleRate); const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1; this.noise = buf;
    const n = ctx.createBufferSource(); n.buffer = buf; n.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1700; bp.Q.value = 1.5;
    const sg = ctx.createGain(); sg.gain.value = 0; n.connect(bp); bp.connect(sg); sg.connect(this.master); n.start(); this.skid = sg;
    this.radio = ctx.createGain(); this.radio.gain.value = 0; this.radio.connect(this.master);
    this.rTimer = setInterval(() => this.radioTick(), 30);
  },
  setMute(m) { this.muted = m; if (this.master) this.master.gain.value = m ? 0 : 0.8; },
  tone(freq, dur, type = 'square', vol = 0.15, delay = 0, dest) {
    if (!this.ctx) return; const ctx = this.ctx, t = ctx.currentTime + delay;
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest || this.master); o.start(t); o.stop(t + dur + 0.05);
  },
  hit(dur, vol, freq = 600, delay = 0, dest, type = 'lowpass') {
    if (!this.ctx) return; const ctx = this.ctx, t = ctx.currentTime + delay;
    const s = ctx.createBufferSource(); s.buffer = this.noise; const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest || this.master); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
  },
  crash(imp) { this.hit(0.35, clamp(imp / 20, 0.15, 0.9), 500); this.tone(70, 0.25, 'sine', 0.4); },
  pickup() { this.tone(880, 0.12, 'square', 0.12); this.tone(1320, 0.18, 'square', 0.12, 0.08); },
  cp() { this.tone(660, 0.1, 'triangle', 0.2); this.tone(990, 0.2, 'triangle', 0.2, 0.08); },
  count(go) { this.tone(go ? 1040 : 520, go ? 0.5 : 0.2, 'square', 0.18); },
  ring() { this.tone(980, 0.08, 'sine', 0.12); this.tone(980, 0.08, 'sine', 0.12, 0.14); },
  fanfare() { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => this.tone(f, 0.28, 'square', 0.14, i * 0.14)); },
  fail() { [392, 330, 262].forEach((f, i) => this.tone(f, 0.3, 'sawtooth', 0.15, i * 0.2)); },
  hornOn() {
    if (!this.ctx || this.horn) return; const ctx = this.ctx;
    const g = ctx.createGain(); g.gain.value = 0.12; g.connect(this.master);
    const a = ctx.createOscillator(), b = ctx.createOscillator(); a.type = b.type = 'square'; a.frequency.value = 392; b.frequency.value = 494;
    a.connect(g); b.connect(g); a.start(); b.start(); this.horn = { a, b, g };
  },
  hornOff() { if (!this.horn) return; this.horn.a.stop(); this.horn.b.stop(); this.horn.g.disconnect(); this.horn = null; },
  engine(on, speed, thr) {
    if (!this.eng) return; const t = this.ctx.currentTime, e = this.eng;
    const sp = Math.abs(speed);
    const gear = Math.floor(sp / 9), rev = (sp % 9) / 9;
    const f = 38 + sp * 1.4 + rev * 35 + thr * 14 - Math.min(gear, 3) * 6;
    e.o.frequency.setTargetAtTime(f, t, 0.05); e.o2.frequency.setTargetAtTime(f / 2, t, 0.05);
    e.f.frequency.setTargetAtTime(300 + sp * 9 + thr * 300, t, 0.08);
    e.g.gain.setTargetAtTime(on ? 0.05 + 0.05 * Math.abs(thr) + sp * 0.0012 : 0, t, 0.1);
  },
  skidVol(v) { if (this.skid) this.skid.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); },
  birthday(vol = 0.16) {
    if (!this.ctx) return 0;
    const n = [[7, .75], [7, .25], [9, 1], [7, 1], [12, 1], [11, 2], [7, .75], [7, .25], [9, 1], [7, 1], [14, 1], [12, 2],
      [7, .75], [7, .25], [19, 1], [16, 1], [12, 1], [11, 1], [9, 2], [17, .75], [17, .25], [16, 1], [12, 1], [14, 1], [12, 2]];
    let t = 0; const beat = 0.42;
    n.forEach(([s, d]) => { const f = 261.63 * Math.pow(2, s / 12); this.tone(f, d * beat * 0.95, 'triangle', vol, t); this.tone(f * 2, d * beat * 0.9, 'square', vol * 0.25, t); t += d * beat; });
    return t;
  },
  /* радио */
  stations: [
    { name: 'Birthday FM 120', bpm: 120, roots: [0, 5, 9, 7], minor: [0, 0, 1, 0], arp: [0, 2, 1, 2, 0, 2, 1, 2, 3, 2, 1, 2, 0, 2, 4, 2], wave: 'square', hat: 2 },
    { name: 'Retro Wave 98', bpm: 98, roots: [9, 5, 0, 7], minor: [1, 0, 0, 0], arp: [0, 1, 2, 3, 2, 1, 0, 1, 2, 3, 4, 3, 2, 1, 2, 1], wave: 'sawtooth', hat: 1 },
    { name: 'Chill Beats 80', bpm: 80, roots: [2, 7, 0, 9], minor: [1, 0, 0, 1], arp: [-1, 2, -1, 1, -1, 2, -1, 3, -1, 1, -1, 2, -1, 0, -1, 1], wave: 'triangle', hat: 4 },
  ],
  setRadio(i) { this.rIdx = i; this.rStep = 0; if (this.ctx) this.rNext = this.ctx.currentTime + 0.05; },
  radioTick() {
    if (!this.ctx || this.rIdx === 0 || this.rGain < 0.01) { if (this.ctx && this.rNext < this.ctx.currentTime) this.rNext = this.ctx.currentTime + 0.05; return; }
    const st = this.stations[this.rIdx - 1], ctx = this.ctx, stepT = 60 / st.bpm / 4;
    while (this.rNext < ctx.currentTime + 0.15) {
      const s = this.rStep, bar = Math.floor(s / 16) % 4, i = s % 16, t = Math.max(0, this.rNext - ctx.currentTime);
      const root = st.roots[bar], minor = st.minor[bar];
      const mf = m => 440 * Math.pow(2, (m - 69) / 12);
      const R = this.radio;
      if (this.rIdx === 3 ? (i === 0 || i === 10) : (i % 4 === 0)) this.kick(t, R);
      if (i === 4 || i === 12) this.hit(0.12, 0.28, 1800, t, R, 'highpass');
      if (i % st.hat === 0) this.hit(0.035, 0.12, 7000, t, R, 'highpass');
      if (i % 8 === 0 || i % 8 === 3) this.tone(mf(36 + root + (i % 8 === 3 ? 12 : 0)), 0.22, 'sawtooth', 0.22, t, R);
      const ch = [0, minor ? 3 : 4, 7, 11];
      const a = st.arp[i];
      if (a >= 0) this.tone(mf(60 + root + ch[a % 4] + 12 * Math.floor(a / 4)), 0.18, st.wave, 0.11, t, R);
      if (this.rIdx === 3 && i === 0) [0, ch[1], 7].forEach(x => this.tone(mf(48 + root + x), 1.4, 'triangle', 0.1, t, R));
      this.rNext += stepT; this.rStep++;
    }
  },
  kick(delay, dest) {
    const ctx = this.ctx, t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.14);
    g.gain.setValueAtTime(0.7, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + 0.25);
  },
};

/* =====================================================================
   МАРКЕРЫ
   ===================================================================== */
const markers = [];
function addMarker(x, z, o = {}) {
  const color = o.color ?? 0xffd33d, r = o.r ?? 6;
  const grp = new THREE.Group(); grp.position.set(x, 0, z);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.35, 8, 40), new THREE.MeshBasicMaterial({ color, fog: false }));
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.5; grp.add(ring);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.85, r * 0.85, o.h ?? 70, 20, 1, true),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false, fog: false }));
  beam.position.y = (o.h ?? 70) / 2; grp.add(beam);
  let gift = null;
  if (o.gift) {
    gift = new THREE.Group();
    const bx = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.3, 1.5), new THREE.MeshLambertMaterial({ color: o.color ?? 0xff4da6 }));
    const rb1 = new THREE.Mesh(new THREE.BoxGeometry(1.56, 1.36, 0.3), new THREE.MeshLambertMaterial({ color: 0xffe15a }));
    const rb2 = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.36, 1.56), new THREE.MeshLambertMaterial({ color: 0xffe15a }));
    const bow = new THREE.Mesh(new THREE.SphereGeometry(0.4, 8, 8), new THREE.MeshLambertMaterial({ color: 0xffe15a })); bow.position.y = 0.85;
    gift.add(bx, rb1, rb2, bow); gift.position.y = 2; grp.add(gift);
  }
  scene.add(grp);
  const m = { x, z, r, color, grp, ring, gift, mini: o.mini !== false, big: !!o.big };
  markers.push(m); return m;
}
function removeMarker(m) { if (!m) return; scene.remove(m.grp); const k = markers.indexOf(m); if (k >= 0) markers.splice(k, 1); }

/* =====================================================================
   ИГРОК И СОСТОЯНИЕ
   ===================================================================== */
const game = { state: 'menu', money: 0, done: 0, lock: false, time: 0, started: false };
const P = { x: -18, z: -28, y: 0, vy: 0, yaw: -Math.PI / 2 + 0.25, pitch: 0, car: null, bob: 0, look: { yaw: 0, pitch: -0.04 }, wvx: 0, wvz: 0 };
let view = 'first', shake = 0;
const keys = {};
const later = []; // [{t, fn}]
function after(sec, fn) { later.push({ t: sec, fn }); }

let playerCar, rivalCar, brotherNPC, guests = [];
const traffic = [];

/* =====================================================================
   ИНТЕРФЕЙС
   ===================================================================== */
const ui = { bannerT: 0, passedT: 0, promptOn: false };
function setObjective(t, s) { el('objTitle').textContent = t || ''; el('objSub').textContent = s || ''; el('objective').style.display = t ? '' : 'none'; }
function banner(html, dur = 1.2) { const b = el('banner'); b.innerHTML = html; b.classList.remove('hidden'); b.style.animation = 'none'; void b.offsetWidth; b.style.animation = ''; ui.bannerT = dur; }
function setPrompt(t) { const p = el('prompt'); if (t) { if (p.textContent !== t) p.textContent = t; p.classList.remove('hidden'); } else p.classList.add('hidden'); }
function setTimer(s, warn) { const t = el('timer'); if (s == null) { t.classList.add('hidden'); return; } t.classList.remove('hidden'); const m = Math.floor(s / 60), ss = Math.floor(s % 60); t.textContent = m + ':' + String(ss).padStart(2, '0'); t.classList.toggle('low', !!warn && s < 15); }
function updMoney() { el('money').textContent = '$' + game.money.toLocaleString('ru-RU'); }
function updProg() { el('progFill').style.width = (game.done / 5 * 100) + '%'; el('progText').textContent = 'День рождения: ' + game.done + '/5'; }
function flash() { const f = el('flash'); f.classList.add('on'); setTimeout(() => f.classList.remove('on'), 60); }

const dlg = { q: [], t: 0, cur: null };
function say(who, text, dur) { dlg.q.push({ who, text, dur: Math.max(dur || 0, text.length * 0.055 + 1.6) }); }
function clearSay() { dlg.q.length = 0; dlg.cur = null; dlg.t = 0; el('call').classList.add('hidden'); }
function updDlg(dt) {
  if (dlg.cur) { dlg.t -= dt; if (dlg.t <= 0) { dlg.cur = null; if (!dlg.q.length) el('call').classList.add('hidden'); } }
  if (!dlg.cur && dlg.q.length) {
    dlg.cur = dlg.q.shift(); dlg.t = dlg.cur.dur;
    const hero = dlg.cur.who === 'hero';
    el('callImg').src = hero ? PHOTOS.hero : PHOTOS.bro;
    el('callName').textContent = hero ? CONFIG.heroName : CONFIG.brotherName;
    el('callText').textContent = dlg.cur.text;
    el('call').classList.remove('hidden'); Snd.ring();
  }
}

/* =====================================================================
   МИССИИ
   ===================================================================== */
let mi = -1, cur = null;
function nextMission() {
  mi++;
  if (mi >= missions.length) { finale(); return; }
  cur = missions[mi]; cur.start();
}
function passMission(name, reward) {
  const m = cur; cur = null; if (m.cleanup) m.cleanup();
  game.money += reward; game.done++; updMoney(); updProg();
  setObjective(''); setTimer(null); el('cakeBox').classList.add('hidden');
  el('passedName').textContent = name; el('passedReward').textContent = '+$' + reward.toLocaleString('ru-RU');
  el('passed').classList.remove('hidden');
  const pe = el('passed'); pe.style.animation = 'none'; void pe.offsetWidth; pe.style.animation = '';
  Snd.fanfare();
  after(5, () => { el('passed').classList.add('hidden'); nextMission(); });
}
function failMission(text, sub, fn) {
  Snd.fail(); banner(text + '<small>' + sub + '</small>', 3.5);
  game.lock = true; after(3.6, () => { game.lock = false; fn(); });
}
const dist = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
const who = () => P.car ? { x: P.car.x, z: P.car.z } : { x: P.x, z: P.z };

/* ---- маршрут гонки ---- */
const PI = (i, j) => ({ x: roadAt(i), z: roadAt(j) });
const RACE_PTS = [PI(4, 2), PI(6, 2), PI(6, 4), PI(3, 4), PI(3, 6), PI(1, 6), PI(1, 3), PI(4, 3), PI(4, 2)];
function buildPath(pts) {
  const out = [], ptS = [0], R = 11;
  out.push({ x: pts[0].x, z: pts[0].z });
  const corner = [];
  for (let k = 1; k < pts.length - 1; k++) {
    const p0 = pts[k - 1], p1 = pts[k], p2 = pts[k + 1];
    const d1 = { x: Math.sign(p1.x - p0.x), z: Math.sign(p1.z - p0.z) }, d2 = { x: Math.sign(p2.x - p1.x), z: Math.sign(p2.z - p1.z) };
    out.push({ x: p1.x - d1.x * R, z: p1.z - d1.z * R });
    const A = out[out.length - 1], B = { x: p1.x + d2.x * R, z: p1.z + d2.z * R };
    for (let t = 1; t < 8; t++) { const u = t / 8, a = (1 - u) * (1 - u), b = 2 * (1 - u) * u, c = u * u; out.push({ x: a * A.x + b * p1.x + c * B.x, z: a * A.z + b * p1.z + c * B.z }); }
    out.push(B);
    corner.push({ k, idx: out.length - 5 });
  }
  const last = pts[pts.length - 1]; out.push({ x: last.x, z: last.z });
  let s = 0; out[0].s = 0;
  for (let i = 1; i < out.length; i++) { s += dist(out[i].x, out[i].z, out[i - 1].x, out[i - 1].z); out[i].s = s; }
  /* накопленные длины контрольных точек */
  const cpS = [0];
  for (let k = 1; k < pts.length - 1; k++) { const c = corner.find(q => q.k === k); cpS.push(out[c.idx].s); }
  cpS.push(s);
  out.forEach(p => { p.v = 31; });
  corner.forEach(c => { const Sc = out[c.idx].s; out.forEach(p => { const d = Sc - p.s; if (d < 55 && d > -14) { const lim = d > 0 ? 15 + (d / 55) * 16 : 15 + (-d / 14) * 6; p.v = Math.min(p.v, lim); } }); });
  return { path: out, total: s, cpS };
}

const missions = [];

/* --- 1. Первый выезд --- */
missions.push({
  start() {
    this.ph = 0;
    setObjective('Сядь в машину', 'Подойди к красной тачке и нажми E');
    this.mk = addMarker(playerCar.x, playerCar.z, { color: 0xff4455, r: 3.2, big: true });
    say('bro', 'Эй, ' + CONFIG.heroName + '! С днём рождения, братишка! Тебе уже 12!');
    say('bro', 'Сегодня весь город твой. Запрыгивай в тачку — у меня для тебя целый день заданий!');
    say('hero', 'Ура! Погнали!');
  },
  update() {
    if (this.ph === 0 && P.car === playerCar) {
      removeMarker(this.mk); this.ph = 1;
      const t = PI(4, 2); this.mk = addMarker(t.x, t.z, { color: 0xffd33d, r: 9 });
      setObjective('Доедь до жёлтой метки', 'W — газ, S — тормоз/назад, A/D — руль, Пробел — ручник');
      say('bro', 'Мышкой можно оглядываться, H — гудок, R — радио. Ждут тебя на перекрёстке!');
    } else if (this.ph === 1 && P.car === playerCar && dist(P.car.x, P.car.z, this.mk.x, this.mk.z) < 11) {
      passMission('Первый выезд', 500);
    }
  },
  cleanup() { removeMarker(this.mk); },
});

/* --- 2. Гонка с братом --- */
const RACE = buildPath(RACE_PTS);
missions.push({
  start() {
    this.cps = RACE_PTS.slice(1);
    this.begin(true);
  },
  begin(first) {
    this.idx = 0; this.phase = 'count'; this.cd = 4.0; this.lastN = 4; this.t = 0; this.rIdx = 0; this.stuck = 0; this.rivalDone = false; this.stuckT = 0;
    clearSay();
    if (first) {
      say('bro', 'Думаешь, ты быстрый? Гонка! Обгони меня и проедь все 8 чекпоинтов.');
      say('bro', 'Проиграешь — с тебя мороженое!');
      say('hero', 'Ха! Держись, братан!');
    }
    setObjective('Гонка с братом', 'Приготовься...');
    removeMarker(this.mk); removeMarker(this.mk2);
    /* расстановка на старте */
    const s = RACE_PTS[0];
    if (P.car !== playerCar) enterCar(playerCar);
    placeCar(playerCar, s.x - 14, s.z + 3.2, Math.PI / 2);
    placeCar(rivalCar, s.x - 14, s.z - 3.2, Math.PI / 2);
    rivalCar.g.visible = rivalCar.shadow.visible = true; rivalCar.ud.label.visible = true;
    P.look.yaw = 0; game.lock = true;
    this.mk = addMarker(this.cps[0].x, this.cps[0].z, { color: 0xffd33d, r: 10 });
    this.mk2 = addMarker(this.cps[1].x, this.cps[1].z, { color: 0x4dc3ff, r: 5, h: 25 });
    setTimer(null);
  },
  update(dt) {
    if (this.phase === 'count') {
      this.cd -= dt; const n = Math.ceil(this.cd);
      if (n !== this.lastN && n >= 0) { this.lastN = n; if (n > 0) { banner(String(n), 0.9); Snd.count(false); } }
      if (this.cd <= 0) { this.phase = 'race'; game.lock = false; banner('ПОЕХАЛИ!', 1.1); Snd.count(true); }
      return;
    }
    if (this.phase === 'lose') return;
    this.t += dt;
    const cp = this.cps[this.idx];
    if (dist(playerCar.x, playerCar.z, cp.x, cp.z) < 14) {
      this.idx++; Snd.cp();
      removeMarker(this.mk); removeMarker(this.mk2); this.mk = this.mk2 = null;
      if (this.idx >= this.cps.length) {
        if (!this.rivalDone) { this.phase = 'win'; say('bro', 'Ладно-ладно, ты быстрее! Но я ещё отыграюсь!'); passMission('Гонка с братом', 2500); return; }
      } else {
        this.mk = addMarker(this.cps[this.idx].x, this.cps[this.idx].z, { color: this.idx === this.cps.length - 1 ? 0x6ee86e : 0xffd33d, r: 10 });
        if (this.idx + 1 < this.cps.length) this.mk2 = addMarker(this.cps[this.idx + 1].x, this.cps[this.idx + 1].z, { color: 0x4dc3ff, r: 5, h: 25 });
      }
    }
    /* ИИ брата */
    const path = RACE.path, c = rivalCar;
    let best = this.rIdx, bd = 1e9;
    for (let i = this.rIdx; i < Math.min(path.length, this.rIdx + 12); i++) { const d = dist(c.x, c.z, path[i].x, path[i].z); if (d < bd) { bd = d; best = i; } }
    this.rIdx = best;
    const look = 11 + Math.abs(c.vf) * 0.35; let ti = best; while (ti < path.length - 1 && path[ti].s - path[best].s < look) ti++;
    const tg = path[ti];
    const dh = wrapA(Math.atan2(tg.x - c.x, tg.z - c.z) - c.h);
    /* прогресс для «резиновой ленты» */
    const pk = clamp(this.idx, 0, this.cps.length - 1), cpS = RACE.cpS;
    const legLen = cpS[pk + 1] - cpS[pk];
    const pProg = this.idx >= this.cps.length ? RACE.total : cpS[pk] + clamp(legLen - dist(playerCar.x, playerCar.z, this.cps[pk].x, this.cps[pk].z), 0, legLen);
    const rProg = path[best].s;
    const scale = clamp(1 + (pProg - rProg) / 450, 0.78, 1.04);
    let vt = path[best].v * scale; if (Math.abs(dh) > 0.7) vt = Math.min(vt, 9);
    const inp = { thr: clamp((vt - c.vf) * 0.35, -1, 1), steer: clamp(dh * 2.6, -1, 1), hb: false };
    stepCar(c, inp, dt); syncCar(c);
    if (c.vf < 1.5) this.stuckT += dt; else this.stuckT = 0;
    if (this.stuckT > 2.2) { const p = path[Math.min(best + 2, path.length - 1)], q = path[Math.min(best + 4, path.length - 1)]; placeCar(c, p.x, p.z, Math.atan2(q.x - p.x, q.z - p.z)); this.stuckT = 0; }
    if (!this.rivalDone && best >= path.length - 3) { this.rivalDone = true; }
    if (this.rivalDone && this.idx < this.cps.length) {
      this.phase = 'lose'; game.lock = true;
      say('bro', 'Я первый! Ха-ха! Давай ещё раз — у тебя получится!');
      failMission('БРАТ ПОБЕДИЛ', 'Попробуй ещё раз!', () => this.begin(false));
      return;
    }
    const pos = pProg >= rProg ? 1 : 2;
    setObjective('Гонка с братом', 'Чекпоинт ' + Math.min(this.idx + 1, this.cps.length) + '/' + this.cps.length + '  •  Позиция ' + pos + '/2');
    setTimer(this.t);
  },
  cleanup() {
    removeMarker(this.mk); removeMarker(this.mk2);
    rivalCar.g.visible = rivalCar.shadow.visible = false; rivalCar.ud.label.visible = false; setTimer(null); game.lock = false;
    rivalCar.x = 9999;
  },
});

/* --- 3. Трюк --- */
missions.push({
  start() {
    this.tries = 0;
    const r = ramps[0];
    this.mk = addMarker(r.x, r.z - 16, { color: 0xffb21a, r: 6, h: 45 });
    this.mk2 = addMarker(LAND.x, LAND.z, { color: 0x6ee86e, r: LAND.r - 1, h: 30 });
    setObjective('Перепрыгни автобусы!', 'Разгонись по дороге и взлети с оранжевого трамплина. Приземлись на дороге за автобусами.');
    say('bro', 'Видишь жёлтый трамплин на дороге? За ним — два автобуса!');
    say('bro', 'Разгонись как следует и перелети! Приземлись за ними — тогда это настоящий трюк.');
    say('hero', 'Это будет эпично!');
  },
  update() {
    const r = ramps[0];
    if (P.car === playerCar && playerCar.air && playerCar.fromRamp) { const d = dist(playerCar.x, playerCar.z, playerCar.takeoff.x, playerCar.takeoff.z); this.jd = d; setObjective('В ПОЛЁТЕ!', 'Прыжок: ' + Math.round(d) + ' м'); }
  },
  onLand(c, imp) {
    if (c !== playerCar || !c.fromRamp) return;
    const d = dist(c.x, c.z, c.takeoff.x, c.takeoff.z);
    const ok = c.airT > 0.5 && c.z > 128 && Math.abs(c.x - LAND.x) < 14;
    if (ok) { say('bro', 'Невероятно! Целых ' + Math.round(d) + ' метров! Каскадёр года!'); passMission('Трюк на ' + Math.round(d) + ' м', 2000); }
    else {
      this.tries++;
      banner('НЕ ДОТЯНУЛ!<small>Нужно быстрее! Попробуй ещё раз</small>', 2.8); Snd.fail();
      setObjective('Перепрыгни автобусы!', 'Разгонись как можно сильнее (хотя бы 90 км/ч) и перелети автобусы.');
      if (this.tries === 2) say('bro', 'Совет: разгоняйся с самого начала дороги и держи W до трамплина!');
    }
  },
  cleanup() { removeMarker(this.mk); removeMarker(this.mk2); },
});

/* --- 4. 12 подарков --- */
function giftSpots() {
  const out = [], r = mulberry32(77);
  for (const sp of [90, 70, 50, 30]) {
    let guard = 0;
    while (out.length < 12 && guard++ < 3000) {
      const ax = r() < 0.5, li = Math.floor(r() * (G + 1)), t = (r() * 2 - 1) * (CITY - 12);
      const x = ax ? t : roadAt(li), z = ax ? roadAt(li) : t;
      if (!ax && li === 6 && z > 70 && z < 175) continue;
      if (dist(x, z, 0, -30) < 60) continue;
      if (out.every(p => dist(p.x, p.z, x, z) > sp)) out.push({ x, z });
    }
  }
  return out;
}
missions.push({
  start() {
    this.t = 240; this.got = 0; this.gifts = [];
    const cols = [0xff4da6, 0x4dabff, 0xffd33d, 0x6ee86e, 0xc86bff, 0xff944d];
    giftSpots().forEach((p, i) => { const m = addMarker(p.x, p.z, { color: cols[i % 6], r: 2.6, h: 40, gift: true }); this.gifts.push(m); });
    this.total = this.gifts.length;
    say('bro', 'Матвей, беда! Кто-то разбросал по городу 12 подарков — по одному на каждый год!');
    say('bro', 'Собери все за 4 минуты. Они отмечены на карте розовыми и цветными точками. Можно и пешком, и на машине!');
    setObjective('Собери 12 подарков', 'Подарки: 0/' + this.total);
  },
  update(dt) {
    this.t -= dt; setTimer(this.t, true);
    const w = who();
    for (let i = this.gifts.length - 1; i >= 0; i--) {
      const g = this.gifts[i];
      if (dist(w.x, w.z, g.x, g.z) < 4.2) { removeMarker(g); this.gifts.splice(i, 1); this.got++; Snd.pickup(); game.money += 100; updMoney(); banner('ПОДАРОК ' + this.got + '/' + this.total, 0.8); setObjective('Собери 12 подарков', 'Подарки: ' + this.got + '/' + this.total); }
    }
    if (this.got >= this.total) { say('bro', 'Все подарки у тебя! Ты просто машина по сбору подарков!'); passMission('12 подарков', 3000 - 100 * this.total); return; }
    if (this.t <= 0) { const m = this; failMission('ВРЕМЯ ВЫШЛО', 'Собрано ' + m.got + '/' + m.total + '. Давай заново!', () => { m.cleanup(); m.start(); }); this.t = 9999; }
  },
  cleanup() { this.gifts.forEach(removeMarker); this.gifts = []; setTimer(null); },
});

/* --- 5. Торт --- */
missions.push({
  start() {
    this.ph = 0; this.hp = 100; this.t = 0;
    this.mk = addMarker(special.bakery.x, special.bakery.z, { color: 0xff7ab8, r: 8 });
    setObjective('Забери торт', 'Поезжай в пекарню (розовая метка)');
    say('bro', 'Последнее дело! Мама заказала торт в пекарне. Забери его и привези в дом на вечеринку.');
    say('bro', 'Только аккуратно! Каждый удар и каждый жёсткий прыжок портят торт. И успей за 2 минуты после пекарни!');
    this.cake = null;
  },
  update(dt) {
    if (this.ph === -1) return;
    if (this.ph === 0) {
      if (P.car === playerCar && dist(playerCar.x, playerCar.z, this.mk.x, this.mk.z) < 9.5) {
        this.ph = 1; this.hp = 100; this.t = 130; Snd.pickup();
        removeMarker(this.mk); this.mk = addMarker(special.party.x, special.party.z, { color: 0xffd33d, r: 8 });
        this.cake = new THREE.Group();
        [[0.7, 0.4, 0xfff0f5], [0.5, 0.35, 0xff8fbf]].forEach(([r, h, c], i) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 14), new THREE.MeshLambertMaterial({ color: c })); m.position.y = 0.2 + i * 0.38; this.cake.add(m); });
        const cd = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.4, 5), new THREE.MeshLambertMaterial({ color: 0x5ad0ff })); cd.position.y = 0.95; this.cake.add(cd);
        this.cake.position.set(0, 1.9, -0.25); playerCar.g.add(this.cake);
        el('cakeBox').classList.remove('hidden');
        say('hero', 'Торт у меня! Еду очень аккуратно.');
        banner('ТОРТ ЗАГРУЖЕН!<small>Теперь — к дому на вечеринку</small>', 2.2);
      } else if (P.car !== playerCar) setObjective('Забери торт', 'Сядь в машину (E) и поезжай в пекарню');
      else setObjective('Забери торт', 'Поезжай в пекарню (розовая метка)');
      return;
    }
    this.t -= dt; setTimer(this.t, true);
    el('cakeFill').style.width = Math.max(0, this.hp) + '%';
    setObjective('Отвези торт', 'Торт ' + Math.round(Math.max(0, this.hp)) + '% • езжай к дому с шариками (жёлтая метка)');
    if (this.hp <= 0) { this.reset('ТОРТ РАЗБИТ', 'Вернись в пекарню за новым'); return; }
    if (this.t <= 0) { this.reset('ВРЕМЯ ВЫШЛО', 'Гости заждались! Забери новый торт'); return; }
    if (P.car === playerCar && dist(playerCar.x, playerCar.z, this.mk.x, this.mk.z) < 10) {
      say('bro', 'Торт цел! Вот это водитель!');
      passMission('Доставка торта', 4000);
    }
  },
  reset(t, s) { const m = this; this.ph = -1; failMission(t, s, () => { m.cleanup(); m.start(); }); },
  onCrash(c, imp) { if (this.ph === 1 && c === playerCar && imp > 4) { this.hp -= (imp - 3) * 3.5; flash(); } },
  onLand(c, imp) { if (this.ph === 1 && c === playerCar && imp > 7) { this.hp -= (imp - 6) * 5; } },
  cleanup() { removeMarker(this.mk); if (this.cake) { playerCar.g.remove(this.cake); this.cake = null; } el('cakeBox').classList.add('hidden'); setTimer(null); },
});

function onCrash(c, imp) {
  if (imp < 2.5) return;
  if (c === playerCar) { Snd.crash(imp); shake = Math.min(1, shake + imp / 22); }
  if (cur && cur.onCrash) cur.onCrash(c, imp);
}
function onLanded(c, imp) {
  if (c === playerCar) { if (imp > 4) { Snd.crash(imp * 0.6); shake = Math.min(1, shake + imp / 25); } }
  if (cur && cur.onLand) cur.onLand(c, imp);
}

/* =====================================================================
   ФИНАЛ
   ===================================================================== */
const fireworks = []; let fwTimer = 0, fwActive = 0;
function burst(x, y, z, color) {
  const n = 110, pos = new Float32Array(n * 3), vel = [];
  for (let i = 0; i < n; i++) {
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    const th = Math.random() * TAU, ph = Math.acos(2 * Math.random() - 1), sp = 12 + Math.random() * 12;
    vel.push(Math.sin(ph) * Math.cos(th) * sp, Math.cos(ph) * sp, Math.sin(ph) * Math.sin(th) * sp);
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ color, size: 3.2, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; scene.add(pts);
  fireworks.push({ pts, vel, age: 0 });
  Snd.hit(0.4, 0.25, 900, 0.3); Snd.tone(300 + Math.random() * 200, 0.3, 'sine', 0.08, 0.28);
}
function updFireworks(dt) {
  if (fwActive > 0) {
    fwActive -= dt; fwTimer -= dt;
    if (fwTimer <= 0) { fwTimer = 0.28 + Math.random() * 0.3; const c = special.party; burst(c.hx + (Math.random() - .5) * 120, 55 + Math.random() * 55, c.hz + (Math.random() - .5) * 120, new THREE.Color().setHSL(Math.random(), 1, 0.6).getHex()); }
  }
  for (let i = fireworks.length - 1; i >= 0; i--) {
    const f = fireworks[i]; f.age += dt;
    const p = f.pts.geometry.attributes.position.array;
    for (let k = 0; k < f.vel.length / 3; k++) {
      f.vel[k * 3 + 1] -= 9 * dt; f.vel[k * 3] *= 0.985; f.vel[k * 3 + 1] *= 0.985; f.vel[k * 3 + 2] *= 0.985;
      p[k * 3] += f.vel[k * 3] * dt; p[k * 3 + 1] += f.vel[k * 3 + 1] * dt; p[k * 3 + 2] += f.vel[k * 3 + 2] * dt;
    }
    f.pts.geometry.attributes.position.needsUpdate = true;
    f.pts.material.opacity = Math.max(0, 1 - f.age / 2.4);
    if (f.age > 2.4) { scene.remove(f.pts); f.pts.geometry.dispose(); f.pts.material.dispose(); fireworks.splice(i, 1); }
  }
}
const confetti = { on: false, parts: [], c: null, g: null };
function startConfetti() {
  const c = confetti.c = el('confetti'); c.width = window.innerWidth; c.height = window.innerHeight; confetti.g = c.getContext('2d'); confetti.on = true;
  confetti.parts = Array.from({ length: 160 }, () => ({ x: Math.random() * c.width, y: Math.random() * -c.height, vy: 90 + Math.random() * 160, vx: (Math.random() - .5) * 60, r: Math.random() * TAU, vr: (Math.random() - .5) * 8, w: 8 + Math.random() * 8, h: 12 + Math.random() * 8, col: 'hsl(' + Math.floor(Math.random() * 360) + ',90%,60%)' }));
}
function updConfetti(dt) {
  if (!confetti.on) return; const g = confetti.g, c = confetti.c; g.clearRect(0, 0, c.width, c.height);
  for (const p of confetti.parts) {
    p.y += p.vy * dt; p.x += p.vx * dt + Math.sin(p.y * 0.02) * 0.5; p.r += p.vr * dt; if (p.y > c.height + 20) { p.y = -20; p.x = Math.random() * c.width; }
    g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.fillStyle = p.col; g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); g.restore();
  }
}
function finale() {
  game.state = 'finale'; game.lock = true; cur = null;
  setObjective(''); clearSay(); setPrompt(null); setTimer(null);
  if (document.pointerLockElement) document.exitPointerLock();
  el('finTitle').textContent = CONFIG.finaleTitle;
  el('finText').textContent = CONFIG.finaleText;
  el('finHero').src = PHOTOS.hero; el('finBro').src = PHOTOS.bro;
  el('finHeroName').textContent = CONFIG.heroName.toUpperCase(); el('finBroName').textContent = CONFIG.brotherName.toUpperCase();
  el('finale').classList.remove('hidden'); startConfetti();
  fwActive = 9999; Snd.birthday(0.2);
  after(11, () => Snd.birthday(0.12));
}
el('btnContinue').addEventListener('click', () => {
  el('finale').classList.add('hidden'); confetti.on = false;
  game.state = 'play'; game.lock = false; fwActive = 40;
  setObjective('Свободная игра', 'Катайся где хочешь! B — «С днём рождения» гудком');
  canvas.requestPointerLock && canvas.requestPointerLock();
});

/* =====================================================================
   ТРАФИК
   ===================================================================== */
const blockedSeg = (ax, li, a, b) => ax === 'z' && li === 6 && Math.min(a, b) === 5;
const dirOf = (ax, sg) => ax === 'x' ? { x: sg, z: 0 } : { x: 0, z: sg };
const rightOf = d => ({ x: -d.z, z: d.x });
function spawnTraffic(n) {
  const cols = [0xf2f2f2, 0x2d6cdf, 0xffd23d, 0x1fa05a, 0x8e44ad, 0xff8a3d, 0x30343a, 0xc0392b];
  let tries = 0;
  while (traffic.length < n && tries++ < 200) {
    const ax = rnd() < 0.5 ? 'x' : 'z', sg = rnd() < 0.5 ? 1 : -1, li = Math.floor(rnd() * (G + 1));
    const t = (rnd() * 2 - 1) * (CITY - 30);
    const d = dirOf(ax, sg), R = rightOf(d);
    const x = (ax === 'x' ? t : roadAt(li)) + R.x * 4, z = (ax === 'x' ? roadAt(li) : t) + R.z * 4;
    if (dist(x, z, P.x, P.z) < 70) continue;
    /* следующий перекрёсток */
    const along = ax === 'x' ? t : t; let ni = sg > 0 ? Math.ceil((along + CITY) / S + 0.0001) : Math.floor((along + CITY) / S - 0.0001);
    ni = clamp(ni, 0, G);
    if (blockedSeg(ax, li, ni, ni - sg) || (ax === 'z' && li === 6 && along > 70 && along < 175)) continue;
    const car = newCar(pick(cols), String(100 + Math.floor(rnd() * 899)) + 'ABC'.charAt(Math.floor(rnd() * 3)));
    placeCar(car, x, z, Math.atan2(d.x, d.z));
    traffic.push({ car, ax, sg, li, ni, speed: 9 + rnd() * 4, v: 0, turn: null });
  }
}
function updTraffic(dt) {
  const pw = who();
  for (const T of traffic) {
    const c = T.car;
    if (T.turn) {
      const tn = T.turn; tn.t += T.v * dt / tn.len;
      const t = Math.min(tn.t, 1), a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, cc = t * t;
      const nx = a * tn.P0.x + b * tn.P1.x + cc * tn.P2.x, nz = a * tn.P0.z + b * tn.P1.z + cc * tn.P2.z;
      const dx = 2 * (1 - t) * (tn.P1.x - tn.P0.x) + 2 * t * (tn.P2.x - tn.P1.x), dz = 2 * (1 - t) * (tn.P1.z - tn.P0.z) + 2 * t * (tn.P2.z - tn.P1.z);
      c.x = nx; c.z = nz; c.h = Math.atan2(dx, dz);
      if (tn.t >= 1) { T.ax = tn.ax; T.sg = tn.sg; T.li = tn.li; T.ni = tn.ni; T.turn = null; }
    } else {
      const d = dirOf(T.ax, T.sg);
      c.x += d.x * T.v * dt; c.z += d.z * T.v * dt; c.h = Math.atan2(d.x, d.z);
      const ic = roadAt(T.ni), pos = T.ax === 'x' ? c.x : c.z;
      if ((ic - pos) * T.sg <= 8) {
        /* выбираем манёвр */
        const ix = T.ax === 'x' ? T.ni : T.li, iz = T.ax === 'x' ? T.li : T.ni;
        const opts = [];
        const nn = T.ni + T.sg;
        if (nn >= 0 && nn <= G && !blockedSeg(T.ax, T.li, T.ni, nn)) opts.push({ ax: T.ax, sg: T.sg, li: T.li, ni: nn, w: 6 });
        const oax = T.ax === 'x' ? 'z' : 'x';
        for (const s2 of [1, -1]) {
          const n2 = T.li + s2; if (n2 < 0 || n2 > G) continue; if (blockedSeg(oax, T.ni, T.li, n2)) continue;
          opts.push({ ax: oax, sg: s2, li: T.ni, ni: n2, w: 2 });
        }
        if (opts.length) {
          let tot = opts.reduce((a, o) => a + o.w, 0), r = rnd() * tot, o = opts[0];
          for (const q of opts) { r -= q.w; if (r <= 0) { o = q; break; } }
          const B = { x: roadAt(ix), z: roadAt(iz) }, d1 = d, d2 = dirOf(o.ax, o.sg), R1 = rightOf(d1), R2 = rightOf(d2);
          const P0 = { x: c.x, z: c.z }, P2 = { x: B.x + d2.x * 8 + R2.x * 4, z: B.z + d2.z * 8 + R2.z * 4 };
          const same = o.ax === T.ax;
          const P1 = same ? { x: (P0.x + P2.x) / 2, z: (P0.z + P2.z) / 2 } : { x: B.x + R1.x * 4 + R2.x * 4, z: B.z + R1.z * 4 + R2.z * 4 };
          T.turn = { P0, P1, P2, t: 0, len: Math.max(8, (dist(P0.x, P0.z, P1.x, P1.z) + dist(P1.x, P1.z, P2.x, P2.z)) * 0.95), ax: o.ax, sg: o.sg, li: o.li, ni: o.ni };
        } else { T.sg *= -1; T.ni = clamp(T.ni + T.sg * 2, 0, G); }
      }
    }
    /* сенсор: стоим, если впереди игрок или соперник */
    let target = T.turn ? 6.5 : T.speed;
    const fx = Math.sin(c.h), fz = Math.cos(c.h);
    const objs = [pw, ...(rivalCar.g.visible ? [rivalCar] : [])];
    for (const o of objs) { const dx = o.x - c.x, dz = o.z - c.z, f = dx * fx + dz * fz, l = dx * fz - dz * fx; if (f > 0 && f < 13 && Math.abs(l) < 2.6) target = 0; }
    T.v += clamp(target - T.v, -18 * dt, 6 * dt);
    c.vf = T.v; c.spin += T.v * dt / 0.37; c.steer = 0; c.pitch = 0; c.y = 0; c.vx = fx * T.v; c.vz = fz * T.v;
    syncCar(c);
    c.g.visible = c.shadow.visible = dist(c.x, c.z, camera.position.x, camera.position.z) < 420;
  }
}

/* =====================================================================
   ВХОД / ВЫХОД ИЗ МАШИНЫ, УПРАВЛЕНИЕ
   ===================================================================== */
function enterCar(c) { P.car = c; P.look.yaw = 0; P.look.pitch = -0.04; c.g.userData.occupied = true; }
function exitCar() {
  const c = P.car; if (!c) return;
  const lx = Math.cos(c.h), lz = -Math.sin(c.h);
  P.x = c.x + lx * 2.6; P.z = c.z + lz * 2.6; P.y = 0; P.vy = 0; P.yaw = c.h + Math.PI; P.pitch = 0;
  const p = { x: P.x, z: P.z }; if (pushOut(p, 0.5, 0)) { P.x = p.x; P.z = p.z; }
  P.car = null; Snd.hornOff(); c.vx *= 0.3; c.vz *= 0.3;
}
let radioMsgT = 0;
function setRadio(i) {
  Snd.setRadio(i);
  el('radioBox').textContent = i === 0 ? '' : '♪ ' + Snd.stations[i - 1].name;
  radioMsgT = 4;
}
window.addEventListener('keydown', e => {
  if (e.repeat) { if (['Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault(); return; }
  keys[e.code] = true;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (game.state !== 'play' && game.state !== 'finale') return;
  if (e.code === 'KeyM') { Snd.setMute(!Snd.muted); }
  if (game.state !== 'play') return;
  if (e.code === 'KeyE' && !game.lock) {
    if (P.car) { if (Math.abs(P.car.vf) < 8 && !P.car.air) exitCar(); }
    else if (dist(P.x, P.z, playerCar.x, playerCar.z) < 5) enterCar(playerCar);
  }
  if (e.code === 'KeyR') { setRadio((Snd.rIdx + 1) % (Snd.stations.length + 1)); }
  if (e.code === 'KeyV' && P.car) view = view === 'first' ? 'chase' : 'first';
  if (e.code === 'KeyH' && P.car) Snd.hornOn();
  if (e.code === 'KeyB') { Snd.birthday(0.15); }
  if (e.code === 'Space' && !P.car && P.y === 0 && !game.lock) P.vy = 6.4;
});
window.addEventListener('keyup', e => { keys[e.code] = false; if (e.code === 'KeyH') Snd.hornOff(); });
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; Snd.hornOff(); });
document.addEventListener('mousemove', e => {
  if (document.pointerLockElement !== canvas || game.state !== 'play') return;
  const s = 0.0022;
  if (P.car) { P.look.yaw = clamp(P.look.yaw - e.movementX * s, -2.4, 2.4); P.look.pitch = clamp(P.look.pitch - e.movementY * s, -0.9, 0.9); }
  else { P.yaw -= e.movementX * s; P.pitch = clamp(P.pitch - e.movementY * s, -1.45, 1.45); }
});
document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement !== canvas && game.state === 'play') pause(); });

function pause() {
  game.state = 'paused'; Snd.hornOff();
  el('menuTitle').textContent = 'ПАУЗА'; el('btnStart').textContent = 'ПРОДОЛЖИТЬ';
  el('menuSub').textContent = 'Игра на паузе. Нажми «Продолжить» и мышка снова будет управлять взглядом.';
  el('menu').classList.remove('hidden');
  if (Snd.ctx) Snd.ctx.suspend();
}
function startOrResume() {
  Snd.init(); if (Snd.ctx) Snd.ctx.resume();
  el('menu').classList.add('hidden'); el('hud').classList.remove('hidden');
  const first = !game.started;
  game.state = 'play';
  try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) {}
  if (first) {
    game.started = true; updMoney(); updProg();
    setRadio(1);
    after(0.6, () => nextMission());
  }
}
el('btnStart').addEventListener('click', startOrResume);
canvas.addEventListener('click', () => { if (game.state === 'play' && document.pointerLockElement !== canvas) { try { canvas.requestPointerLock(); } catch (e) {} } });

/* =====================================================================
   МИНИКАРТА
   ===================================================================== */
const MS = 1.6, HALFM = CITY + 60;
let mapCanvas;
function buildMinimap() {
  const size = Math.ceil(HALFM * 2 * MS);
  mapCanvas = document.createElement('canvas'); mapCanvas.width = mapCanvas.height = size;
  const g = mapCanvas.getContext('2d');
  const X = x => (x + HALFM) * MS;
  g.fillStyle = '#7fae6c'; g.fillRect(0, 0, size, size);
  g.fillStyle = '#b8b4a8';
  for (let i = 0; i < G; i++) for (let j = 0; j < G; j++) g.fillRect(X(blockC(i) - 32), X(blockC(j) - 32), 64 * MS, 64 * MS);
  g.fillStyle = '#8f9399';
  boxes.forEach(b => g.fillRect(X(b.x0), X(b.z0), (b.x1 - b.x0) * MS, (b.z1 - b.z0) * MS));
  g.fillStyle = '#5a5e64';
  for (let i = 0; i <= G; i++) { g.fillRect(X(roadAt(i) - RW / 2), X(-CITY - RW / 2), RW * MS, (2 * CITY + RW) * MS); g.fillRect(X(-CITY - RW / 2), X(roadAt(i) - RW / 2), (2 * CITY + RW) * MS, RW * MS); }
  g.fillStyle = '#5faa55'; g.fillRect(X(blockC(3) - 32), X(blockC(3) - 32), 64 * MS, 64 * MS);
  g.fillStyle = '#ff8fbf'; g.fillRect(X(184 - 12), X(-120 - 11), 24 * MS, 22 * MS);
  g.fillStyle = '#ffd33d'; g.fillRect(X(-186 - 12), X(120 - 11), 24 * MS, 22 * MS);
}
const mm = el('minimap'), mg = mm.getContext('2d');
function drawMinimap() {
  if (!mapCanvas) return;
  const zs = P.car ? 0.7 + Math.min(Math.abs(P.car.vf), 30) * 0.004 * -1 + 0.14 : 0.95;
  const W = mm.width, cx = W / 2, cy = W / 2;
  let fx, fz, px, pz;
  if (P.car) { fx = Math.sin(P.car.h); fz = Math.cos(P.car.h); px = P.car.x; pz = P.car.z; }
  else { fx = -Math.sin(P.yaw); fz = -Math.cos(P.yaw); px = P.x; pz = P.z; }
  const rx = -fz, rz = fx;      // вправо = (-dz, dx)
  mg.setTransform(1, 0, 0, 1, 0, 0); mg.fillStyle = '#44504a'; mg.fillRect(0, 0, W, W);
  const a = zs * rx / MS, b = -zs * fx / MS, c = zs * rz / MS, d = -zs * fz / MS;
  const e = cx + zs * (-(HALFM + px) * rx - (HALFM + pz) * rz), f = cy + zs * ((HALFM + px) * fx + (HALFM + pz) * fz);
  mg.setTransform(a, b, c, d, e, f); mg.drawImage(mapCanvas, 0, 0);
  mg.setTransform(1, 0, 0, 1, 0, 0);
  const R = W / 2 - 12;
  const blip = (x, z, col, r, sq) => {
    const dx = x - px, dz = z - pz; let sx = (dx * rx + dz * rz) * zs, sy = -(dx * fx + dz * fz) * zs;
    const l = Math.hypot(sx, sy); if (l > R) { sx *= R / l; sy *= R / l; }
    mg.fillStyle = col; mg.strokeStyle = '#000'; mg.lineWidth = 2; mg.beginPath();
    if (sq) { mg.rect(cx + sx - r, cy + sy - r, r * 2, r * 2); } else mg.arc(cx + sx, cy + sy, r, 0, TAU);
    mg.fill(); mg.stroke();
  };
  for (const m of markers) if (m.mini) blip(m.x, m.z, '#' + m.color.toString(16).padStart(6, '0'), m.gift ? 6 : (m.r > 7 ? 9 : 6), !!m.gift);
  if (rivalCar && rivalCar.g.visible) blip(rivalCar.x, rivalCar.z, '#2a6cff', 6);
  /* игрок */
  mg.fillStyle = '#fff'; mg.strokeStyle = '#000'; mg.lineWidth = 2; mg.beginPath(); mg.moveTo(cx, cy - 10); mg.lineTo(cx + 7, cy + 8); mg.lineTo(cx, cy + 4); mg.lineTo(cx - 7, cy + 8); mg.closePath(); mg.fill(); mg.stroke();
}

/* =====================================================================
   ОБНОВЛЕНИЕ КАДРА
   ===================================================================== */
const tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler(0, 0, 0, 'YXZ'), tmpV = new THREE.Vector3();
function playerInput() {
  const k = keys;
  return {
    thr: ((k.KeyW || k.ArrowUp) ? 1 : 0) - ((k.KeyS || k.ArrowDown) ? 1 : 0),
    steer: ((k.KeyA || k.ArrowLeft) ? 1 : 0) - ((k.KeyD || k.ArrowRight) ? 1 : 0),
    hb: !!k.Space,
  };
}
function updatePlayer(dt) {
  if (P.car) {
    const c = P.car;
    let inp = c === playerCar ? playerInput() : { thr: 0, steer: 0, hb: true };
    if (game.lock) inp = { thr: 0, steer: 0, hb: true };
    stepCar(c, inp, dt);
    /* столкновения с другими машинами */
    const others = traffic.map(t => t.car); if (rivalCar.g.visible) others.push(rivalCar);
    for (const o of others) {
      const dx = c.x - o.x, dz = c.z - o.z; if (dx * dx + dz * dz > 30) continue;
      for (const [a, b] of [[1.1, 1.1], [1.1, -1.1], [-1.1, 1.1], [-1.1, -1.1]]) {
        const ax = c.x + Math.sin(c.h) * a, az = c.z + Math.cos(c.h) * a, bx = o.x + Math.sin(o.h) * b, bz = o.z + Math.cos(o.h) * b;
        const ddx = ax - bx, ddz = az - bz, dd = Math.hypot(ddx, ddz);
        if (dd < 2.1 && dd > 0.001) {
          const nx = ddx / dd, nz = ddz / dd, pen = 2.1 - dd;
          c.x += nx * pen; c.z += nz * pen;
          const vn = c.vx * nx + c.vz * nz; if (vn < 0) { c.vx -= 1.3 * vn * nx; c.vz -= 1.3 * vn * nz; c.vx *= 0.9; c.vz *= 0.9; onCrash(c, -vn); }
        }
      }
    }
    syncCar(c);
    Snd.engine(true, c.vf, Math.max(0, inp.thr));
    Snd.skidVol(c.air ? 0 : clamp((c.slip - 3) / 10, 0, 0.18) * (Math.abs(c.vf) > 4 ? 1 : 0));
    el('speed').textContent = Math.round(Math.abs(c.vf) * 3.6);
    P.x = c.x; P.z = c.z;
  } else {
    Snd.engine(false, 0, 0); Snd.skidVol(0);
    const k = keys; let mx = 0, mz = 0;
    if (!game.lock) {
      if (k.KeyW) mz += 1; if (k.KeyS) mz -= 1; if (k.KeyD) mx += 1; if (k.KeyA) mx -= 1;
      if (k.ArrowLeft) P.yaw += 1.9 * dt; if (k.ArrowRight) P.yaw -= 1.9 * dt;
      if (k.ArrowUp) P.pitch = clamp(P.pitch + 1.2 * dt, -1.45, 1.45); if (k.ArrowDown) P.pitch = clamp(P.pitch - 1.2 * dt, -1.45, 1.45);
    }
    const l = Math.hypot(mx, mz) || 1; mx /= l; mz /= l;
    const sp = (k.ShiftLeft || k.ShiftRight) ? 9.5 : 5.2;
    const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw), rx = Math.cos(P.yaw), rz = -Math.sin(P.yaw);
    const tvx = (fx * mz + rx * mx) * sp, tvz = (fz * mz + rz * mx) * sp;
    P.wvx += (tvx - P.wvx) * Math.min(1, dt * 10); P.wvz += (tvz - P.wvz) * Math.min(1, dt * 10);
    const p = { x: P.x + P.wvx * dt, z: P.z + P.wvz * dt };
    pushOut(p, 0.45, P.y); P.x = clamp(p.x, -LIM, LIM); P.z = clamp(p.z, -LIM, LIM);
    P.vy -= GRAV * dt; P.y += P.vy * dt; if (P.y <= 0) { P.y = 0; P.vy = 0; }
    P.bob += Math.hypot(P.wvx, P.wvz) * dt * 1.6;
  }
}
function updateCamera(dt) {
  if (P.car) {
    const c = P.car;
    P.look.yaw *= Math.max(0, 1 - dt * 1.1); P.look.pitch += (-0.04 - P.look.pitch) * Math.min(1, dt * 1.1);
    if (c.interior) c.interior.visible = view === 'first';
    if (view === 'first') {
      tmpV.set(0.42, 1.43, -0.15); c.g.localToWorld(tmpV); camera.position.copy(tmpV);
      camera.quaternion.copy(c.g.quaternion);
      tmpE.set(P.look.pitch, Math.PI + P.look.yaw, 0, 'YXZ'); tmpQ.setFromEuler(tmpE); camera.quaternion.multiply(tmpQ);
    } else {
      const f = { x: Math.sin(c.h), z: Math.cos(c.h) };
      camera.position.set(c.x - f.x * 8, c.y + 3.6, c.z - f.z * 8);
      const tx = c.x + f.x * 4, tz = c.z + f.z * 4;
      camera.lookAt(tx, c.y + 1.2, tz);
    }
    camera.fov = lerp(camera.fov, 74 + clamp(Math.abs(c.vf) / 46, 0, 1) * 14, Math.min(1, dt * 3));
  } else {
    camera.position.set(P.x, P.y + 1.65 + Math.sin(P.bob) * 0.04 * Math.min(1, Math.hypot(P.wvx, P.wvz) / 4), P.z);
    camera.rotation.set(P.pitch, P.yaw, 0);
    camera.fov = lerp(camera.fov, 74, Math.min(1, dt * 3));
  }
  camera.updateProjectionMatrix();
  if (shake > 0.01) {
    camera.position.x += (Math.random() - .5) * shake * 0.35; camera.position.y += (Math.random() - .5) * shake * 0.35; camera.position.z += (Math.random() - .5) * shake * 0.35;
    shake *= Math.max(0, 1 - dt * 5);
  }
}

function updateWorld(dt, t) {
  for (const c of clouds) { c.position.x += c.userData.v * dt; if (c.position.x > 800) c.position.x = -800; }
  for (const m of markers) { m.ring.scale.setScalar(1 + Math.sin(t * 4) * 0.05); if (m.gift) { m.gift.rotation.y = t * 2; m.gift.position.y = 2 + Math.sin(t * 3) * 0.3; } }
  if (special.cake) special.cake.rotation.y = t * 0.5;
  /* брат-NPC */
  if (brotherNPC) {
    const n = brotherNPC, dx = P.x - n.g.position.x, dz = P.z - n.g.position.z;
    const near = Math.hypot(dx, dz) < 30;
    if (near) n.g.rotation.y = lerp(n.g.rotation.y, Math.atan2(dx, dz), Math.min(1, dt * 4));
    n.armR.rotation.z = near ? -2.6 + Math.sin(t * 8) * 0.4 : 0;
    n.g.visible = mi <= 0 || dist(n.g.position.x, n.g.position.z, P.x, P.z) < 160;
  }
  if (game.state === 'finale' || fwActive > 0) {
    guests.forEach((q, k) => { q.g.position.y = Math.abs(Math.sin(t * 5 + k)) * 0.45; q.armL.rotation.z = 2.5 + Math.sin(t * 9 + k) * 0.4; q.armR.rotation.z = -2.5 - Math.sin(t * 9 + k) * 0.4; });
  }
}

let last = 0, tAcc = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now; tAcc += dt;
  if (game.state === 'play' || game.state === 'finale') {
    game.time += dt;
    for (let i = later.length - 1; i >= 0; i--) { later[i].t -= dt; if (later[i].t <= 0) { const f = later[i].fn; later.splice(i, 1); f(); } }
    if (game.state === 'finale') { game.lock = true; }
    updatePlayer(dt);
    updTraffic(dt);
    if (cur && cur.update) cur.update(dt);
    updDlg(dt); updFireworks(dt); updConfetti(dt);
    updateWorld(dt, tAcc);
    updateCamera(dt);
    /* подсказки */
    let pr = null;
    if (game.state === 'play' && !game.lock) {
      if (!P.car && dist(P.x, P.z, playerCar.x, playerCar.z) < 5) pr = '[E] Сесть в машину';
      else if (P.car && Math.abs(P.car.vf) < 4) pr = '[E] Выйти из машины';
    }
    setPrompt(pr);
    el('speedBox').classList.toggle('hidden', !P.car);
    el('crosshair').style.display = P.car ? 'none' : '';
    if (ui.bannerT > 0) { ui.bannerT -= dt; if (ui.bannerT <= 0) el('banner').classList.add('hidden'); }
    if (radioMsgT > 0) { radioMsgT -= dt; el('radioBox').style.opacity = radioMsgT > 0 ? 1 : 0; }
    /* громкость радио: слышно только в машине */
    Snd.rGain = lerp(Snd.rGain, (P.car && game.state === 'play') ? 0.3 : 0, Math.min(1, dt * 4));
    if (Snd.radio) Snd.radio.gain.value = Snd.rGain;
    drawMinimap();
  } else if (game.state === 'menu' || game.state === 'paused') {
    /* красивая панорама на заднем фоне меню */
    const t = tAcc * 0.08;
    camera.position.set(Math.cos(t) * 130, 70, Math.sin(t) * 130); camera.lookAt(0, 15, 0); camera.fov = 70; camera.updateProjectionMatrix();
  }
  renderer.render(scene, camera);
}

/* =====================================================================
   СТАРТ
   ===================================================================== */
function init() {
  /* лица */
  for (const k of ['hero', 'bro']) { const t = new THREE.Texture(IMG[k]); t.needsUpdate = true; FACE[k] = t; }
  buildCity();

  /* машина игрока */
  playerCar = newCar(0xe02b3a, 'МАТВЕЙ12', { interior: true });
  placeCar(playerCar, -4, -30, Math.PI);
  /* соперник */
  rivalCar = newCar(0x2a6cff, 'БРАТ', { head: FACE.bro, maxSpeed: 44, accel: 16 });
  rivalCar.ud.label = makeLabel(CONFIG.brotherName.toUpperCase(), '#8fd1ff'); rivalCar.ud.label.position.y = 3.3; rivalCar.g.add(rivalCar.ud.label);
  rivalCar.g.visible = rivalCar.shadow.visible = false; rivalCar.ud.label.visible = false;
  /* брат около машины */
  const n = makePerson(FACE.bro, { shirt: 0x9fc4ee, pants: 0x30343c, hair: 0x3a2b1f });
  n.g.position.set(-10.5, 0.25, -34); n.g.rotation.y = -Math.PI / 2; scene.add(n.g); brotherNPC = n;
  const lab = makeLabel(CONFIG.brotherName.toUpperCase(), '#8fd1ff'); lab.position.y = 2.7; n.g.add(lab);
  /* гости на вечеринке */
  const hats = [0xff4d6d, 0x4dabff, 0xffd33d, 0x6ee86e, 0xc86bff, 0xff944d];
  for (let i = 0; i < 8; i++) {
    const q = makePerson(i % 2 ? FACE.hero : FACE.bro, { shirt: pick([0xff6b6b, 0x4ecdc4, 0xffe66d, 0x95e06c, 0xc77dff], rnd), pants: 0x2b3a55, hat: hats[i % 6] });
    q.g.position.set(-171.5 + (i % 2) * 2.2, 0.25, 102 + i * 3.8); q.g.rotation.y = Math.PI / 2 + 0.3; scene.add(q.g); guests.push(q);
  }
  spawnTraffic(18);
  buildMinimap();
  el('heroImg').src = PHOTOS.hero; el('heroName').textContent = CONFIG.heroName;
  el('menuHero').src = PHOTOS.hero; el('menuBro').src = PHOTOS.bro;
  el('menu').querySelector('.heroes figure:first-child figcaption').innerHTML = CONFIG.heroName.toUpperCase() + '<br><b>именинник, 12 лет</b>';
  el('menu').querySelector('.heroes figure:last-child figcaption').innerHTML = CONFIG.brotherName.toUpperCase() + '<br><b>напарник по миссиям</b>';
  requestAnimationFrame(frame);
}
Promise.all([loadImg(PHOTOS.hero), loadImg(PHOTOS.bro)]).then(([h, b]) => { IMG.hero = h; IMG.bro = b; init(); });
window.__dbg = { renderer, scene, P, game, get playerCar() { return playerCar; }, missions, get cur() { return cur; }, keys, get rival() { return rivalCar; }, nextMission, finale, setCur: m => { cur = m; } };
})();
