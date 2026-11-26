import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { XRControllerModelFactory } from 'three/addons/webxr/XRControllerModelFactory.js';
import { XRHandModelFactory } from 'three/addons/webxr/XRHandModelFactory.js';

/* ================= Marca AWS (carpeta AWS/: logo y fuente Amazon Ember) ================= */
const FONT = '"Amazon Ember", "Helvetica Neue", Arial, sans-serif';
const AWS_LOGO = 'AWS/logo-white.png';   // 200 × 120 px (proporción 0.6)
// colores AWS: squid ink #232f3e, fondo #0f1823, naranja #ff9900, naranja oscuro #ec7211, arena #ffd08a, azul #00a1c9
try {
  await Promise.race([
    Promise.all([document.fonts.load('400 24px "Amazon Ember"'), document.fonts.load('700 24px "Amazon Ember"')]),
    new Promise((r) => setTimeout(r, 2500)),
  ]);
} catch (e) {}

/* ================= Ajustes ================= */
const BOARD_R = 0.2255;          // radio real de una diana (m)
const BOARD_SCALE = 1.35;        // un poco más grande que la real: más fácil y más "videojuego"
const SECTORS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
const ROUNDS = 5, PER_ROUND = 3;
const G = 6;                     // gravedad suavizada (m/s²): el dardo cae menos
const AIM_SPEED = 9;             // m/s cuando se lanza "apuntando" (pellizco, toque o mouse)
const GRIP_Z = 0.037;            // el dardo se sostiene del barril (z local), no de su centro
const DART_SCALE = 1.25;         // dardos un poco más grandes: se ven mejor en los lentes
const MIN_THROW = 7.5;           // velocidad mínima de un tiro (m/s): ya no se quedan cortos
const MIN_HAND_SPEED = 0.6;     // m/s de la mano para que cuente como tiro (más lento = lo soltaste: vuelve a la mesa)
const THROW_BOOST = 1.5;        // en RA el brazo no carga peso: se amplifica el lanzamiento real
const ORANGE = 0xff9900;          // coral de la marca

const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
};

/* ================= Escena ================= */
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.xr.enabled = true;
renderer.domElement.id = 'scene';
document.body.prepend(renderer.domElement);
const canvas = renderer.domElement;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.01, 60);
scene.add(camera);
scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 1.5));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(1, 3, 2);
scene.add(sun);

// Texturas dibujadas por código (sin archivos)
function canvasTex(w, h, draw, rx = 1, ry = 1) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.anisotropy = 8;
  return t;
}
function drawWood(x, w, h, planks = 4) {
  const cols = ['#5a3a22', '#4e321d', '#63412a', '#553620', '#5f3d24'];
  const pw = w / planks;
  for (let i = 0; i < planks; i++) {
    x.fillStyle = cols[i % cols.length]; x.fillRect(i * pw, 0, pw, h);
    for (let k = 0; k < 26; k++) { // vetas
      x.strokeStyle = `rgba(30,16,8,${0.12 + Math.random() * 0.18})`; x.lineWidth = 1 + Math.random() * 2;
      const ox = i * pw + Math.random() * pw; x.beginPath(); x.moveTo(ox, 0);
      for (let y = 0; y <= h; y += 16) x.lineTo(ox + Math.sin(y / 40 + k) * 4, y);
      x.stroke();
    }
    x.fillStyle = 'rgba(0,0,0,.55)'; x.fillRect(i * pw, 0, 2, h);
  }
}
const woodFloorTex = canvasTex(512, 512, (x, w, h) => drawWood(x, w, h, 4), 8, 8);
const woodTopTex = canvasTex(512, 512, (x, w, h) => drawWood(x, w, h, 5));
const brickTex = canvasTex(512, 512, (x, w, h) => {
  x.fillStyle = '#2b2622'; x.fillRect(0, 0, w, h);
  const rows = 8, bh = h / rows, bw = w / 4;
  const cols = ['#7a3b2a', '#6b3324', '#874433', '#5e2c20', '#733828'];
  for (let r = 0; r < rows; r++) for (let c = -1; c < 5; c++) {
    const ox = c * bw + (r % 2 ? bw / 2 : 0);
    x.fillStyle = cols[(r * 7 + c * 3 + 10) % cols.length];
    x.fillRect(ox + 3, r * bh + 3, bw - 6, bh - 6);
    for (let k = 0; k < 30; k++) { x.fillStyle = `rgba(0,0,0,${Math.random() * 0.12})`; x.fillRect(ox + Math.random() * bw, r * bh + Math.random() * bh, 3, 3); }
  }
}, 6, 3);
const SCREEN_BG = new THREE.Color(0x0f1823);
const tealTex = canvasTex(512, 512, (x, w, h) => { // pared azul petróleo con tablones verticales
  const g = x.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#131c28'); g.addColorStop(1, '#232f3e');
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 16; i++) { x.fillStyle = 'rgba(0,0,0,.2)'; x.fillRect(i * 32, 0, 2, h); x.fillStyle = 'rgba(255,255,255,.035)'; x.fillRect(i * 32 + 2, 0, 3, h); }
}, 3, 1);
const arcade = new THREE.Group(); // sala de bar (solo en pantalla y VR; en RA se ve el cuarto real)
{
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.MeshStandardMaterial({ map: woodFloorTex, roughness: 0.75 }));
  floor.rotation.x = -Math.PI / 2;
  arcade.add(floor);
  const brick = new THREE.MeshStandardMaterial({ map: tealTex, roughness: 0.9 });
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(12, 4), brick);
  wall.position.set(0, 2, -2.47);
  arcade.add(wall);
  for (const sx of [-1, 1]) {
    const side = new THREE.Mesh(new THREE.PlaneGeometry(6, 4), brick);
    side.position.set(sx * 3, 2, 0.5); side.rotation.y = -sx * Math.PI / 2;
    arcade.add(side);
  }
  // la sala te rodea completa: pared de atrás y techo (al voltear en el visor no hay vacío)
  const rear = new THREE.Mesh(new THREE.PlaneGeometry(6, 4), brick);
  rear.position.set(0, 2, 3.5); rear.rotation.y = Math.PI;
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.MeshStandardMaterial({ color: 0x0f1823, roughness: 1 }));
  ceiling.position.set(0, 4, 0.5); ceiling.rotation.x = Math.PI / 2;
  arcade.add(rear, ceiling);
  const woodMat = new THREE.MeshStandardMaterial({ map: woodTopTex, color: 0x9a7358, roughness: 0.55 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xb08d57, metalness: 0.9, roughness: 0.3 });
  const wainscot = new THREE.Mesh(new THREE.BoxGeometry(12, 0.9, 0.05), woodMat);
  wainscot.position.set(0, 0.45, -2.46);
  const rail = new THREE.Mesh(new THREE.BoxGeometry(12, 0.03, 0.07), brassMat);
  rail.position.set(0, 0.92, -2.45);
  arcade.add(wainscot, rail);
  // mural AWS detrás de la diana (dibujado por código: fondo squid ink, sonrisa naranja y logo)
  const MW = 3.2, MH = MW * 9 / 16, MX = -0.3, MY = 1.85; // corrido a la izquierda: el logo queda libre
  const muralCv = document.createElement('canvas');
  muralCv.width = 1920; muralCv.height = 1080;
  const muralTex = new THREE.CanvasTexture(muralCv);
  muralTex.colorSpace = THREE.SRGBColorSpace; muralTex.anisotropy = 8;
  const drawMural = (logo) => {
    const x = muralCv.getContext('2d'), w = 1920, h = 1080;
    const g = x.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#0f1823'); g.addColorStop(0.55, '#1b2636'); g.addColorStop(1, '#232f3e');
    x.fillStyle = g; x.fillRect(0, 0, w, h);
    // rejilla de puntos (estilo "cloud")
    x.fillStyle = 'rgba(255,255,255,.07)';
    for (let yy = 30; yy < h; yy += 44) for (let xx = 30; xx < w; xx += 44) { x.beginPath(); x.arc(xx, yy, 2.2, 0, Math.PI * 2); x.fill(); }
    // arcos naranjas tipo "sonrisa" a la derecha
    x.lineCap = 'round';
    for (let i = 0; i < 7; i++) {
      x.strokeStyle = `rgba(255,153,0,${0.85 - i * 0.11})`; x.lineWidth = 26 - i * 3;
      x.beginPath(); x.arc(1450, 120, 420 + i * 70, Math.PI * 0.18, Math.PI * 0.82); x.stroke();
    }
    x.fillStyle = '#ff9900';
    x.beginPath(); x.moveTo(1890, 640); x.lineTo(1800, 600); x.lineTo(1830, 700); x.closePath(); x.fill();
    // textos
    if (logo) x.drawImage(logo, 110, 250, 300, 180);
    x.fillStyle = '#ffffff'; x.textBaseline = 'alphabetic';
    x.font = `700 150px ${FONT}`; x.fillText('Dardos RA', 110, 620);
    x.fillStyle = '#ffd08a'; x.font = `400 64px ${FONT}`; x.fillText('Now go build.', 114, 720);
    x.fillStyle = '#ff9900'; x.fillRect(114, 770, 220, 10);
    muralTex.needsUpdate = true;
  };
  drawMural(null);
  { const im = new Image(); im.onload = () => drawMural(im); im.src = AWS_LOGO; }
  const muralMat = new THREE.MeshBasicMaterial({ map: muralTex, toneMapped: false });
  const mural = new THREE.Mesh(new THREE.PlaneGeometry(MW, MH), muralMat);
  mural.position.set(MX, MY, -2.445);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(MW + 0.1, MH + 0.1, 0.035), brassMat);
  frame.position.set(MX, MY, -2.478);
  const muralLight = new THREE.SpotLight(0xfff0d8, 3.5, 0, 0.9, 0.7, 2);
  muralLight.position.set(MX, 3.5, -1.6); muralLight.target.position.set(MX, MY, -2.45);
  arcade.add(frame, mural, muralLight, muralLight.target);
  // gabinete de madera detrás de la diana, con las puertas abiertas (pizarrones)
  const darkWood = new THREE.MeshStandardMaterial({ map: woodTopTex, color: 0x7a5a44, roughness: 0.6 });
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.95, 0.03), darkWood);
  back.position.set(0, 1.6, -2.45);
  arcade.add(back);
  const chalk = canvasTex(256, 512, (x, w, h) => {
    x.fillStyle = '#1d2a22'; x.fillRect(0, 0, w, h);
    x.strokeStyle = 'rgba(255,255,255,.55)'; x.lineWidth = 3; x.strokeRect(14, 14, w - 28, h - 28);
    x.fillStyle = 'rgba(255,255,255,.7)'; x.font = '700 34px "Comic Sans MS", cursive'; x.textAlign = 'center';
    x.fillText('JUGADOR', w / 2, 70);
    x.beginPath(); x.moveTo(30, 90); x.lineTo(w - 30, 90); x.stroke();
    ['501', '441', '380', '301', '220'].forEach((n, i) => x.fillText(n, w / 2, 150 + i * 62));
  });
  const chalkMat = new THREE.MeshStandardMaterial({ map: chalk, roughness: 1 });
  for (const sx of [-1, 1]) {
    const hinge = new THREE.Group();
    hinge.position.set(sx * 0.475, 1.6, -2.44);
    hinge.rotation.y = sx * -1.75;
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.475, 0.95, 0.025), darkWood);
    door.position.x = sx * 0.2375;
    const board = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.85), chalkMat);
    board.position.set(sx * 0.2375, 0, 0.014);
    hinge.add(door, board);
    arcade.add(hinge);
  }
  // lámpara colgante sobre la diana
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.17, 0.14, 32, 1, true),
    new THREE.MeshStandardMaterial({ color: 0x1c2b22, metalness: 0.6, roughness: 0.4, side: THREE.DoubleSide }));
  shade.position.set(0, 2.55, -2.05);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.03, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffe2b0 }));
  bulb.position.set(0, 2.5, -2.05);
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.6), new THREE.MeshBasicMaterial({ color: 0x111111 }));
  cord.position.set(0, 2.92, -2.05);
  const spot = new THREE.SpotLight(0xffd8a8, 9, 0, 0.62, 0.5, 2);
  spot.position.set(0, 2.5, -2.05);
  spot.target.position.set(0, 1.6, -2.4);
  arcade.add(shade, bulb, cord, spot, spot.target);
  // letrero de neón
  const neon = canvasTex(1024, 256, (x, w, h) => {
    x.clearRect(0, 0, w, h);
    x.textAlign = 'center'; x.textBaseline = 'middle';
    fitFont(x, 'Now Go Build', 700, 130, w - 80);
    x.shadowColor = '#ff9900'; x.shadowBlur = 40; x.fillStyle = '#ffd08a';
    x.fillText('Now Go Build', w / 2, h / 2); x.shadowBlur = 12; x.fillText('Now Go Build', w / 2, h / 2);
  });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.2375), new THREE.MeshBasicMaterial({ map: neon, transparent: true, depthWrite: false }));
  sign.position.set(-2.45, 2.2, -2.44);
  const glow = new THREE.PointLight(0xff9900, 1.2, 3, 2);
  glow.position.set(-2.45, 2.1, -2.2);
  arcade.add(sign, glow);
  // logo de AWS (blanco) en la pared
  new THREE.TextureLoader().load(AWS_LOGO, (t) => {
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const logo = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.45), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
    logo.position.set(2.3, 2.25, -2.44);
    arcade.add(logo);
  });
  // línea de tiro (latón)
  const oche = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.01, 0.04), new THREE.MeshStandardMaterial({ color: 0xb08d57, metalness: 0.9, roughness: 0.3 }));
  oche.position.set(0, 0.005, 0);
  arcade.add(oche);
}
scene.add(arcade);

/* ================= Diana ================= */
function boardTexture() {
  const S = 2048, c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d'), C = S / 2, k = (S / 2) / 225.5; // px por mm
  const rad = (d) => d * Math.PI / 180;
  x.fillStyle = '#121418';
  x.beginPath(); x.arc(C, C, 225.5 * k, 0, Math.PI * 2); x.fill();
  const ring = (r0, r1, colEven, colOdd) => {
    for (let i = 0; i < 20; i++) {
      const a0 = rad(-90 - 9 + i * 18), a1 = a0 + rad(18);
      x.beginPath(); x.arc(C, C, r1 * k, a0, a1); x.arc(C, C, r0 * k, a1, a0, true); x.closePath();
      x.fillStyle = i % 2 ? colOdd : colEven; x.fill();
    }
  };
  ring(15.9, 170, '#1b1b1d', '#efe1c0');      // sencillos
  ring(99, 107, '#d6242b', '#1f8f4a');         // triples
  ring(162, 170, '#d6242b', '#1f8f4a');        // dobles
  x.fillStyle = '#1f8f4a'; x.beginPath(); x.arc(C, C, 15.9 * k, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#d6242b'; x.beginPath(); x.arc(C, C, 6.35 * k, 0, Math.PI * 2); x.fill();
  // alambres
  x.strokeStyle = '#c3c9cf'; x.lineWidth = 0.7 * k;
  for (const r of [6.35, 15.9, 99, 107, 162, 170]) { x.beginPath(); x.arc(C, C, r * k, 0, Math.PI * 2); x.stroke(); }
  for (let i = 0; i < 20; i++) {
    const a = rad(-99 + i * 18);
    x.beginPath(); x.moveTo(C + Math.cos(a) * 15.9 * k, C + Math.sin(a) * 15.9 * k);
    x.lineTo(C + Math.cos(a) * 170 * k, C + Math.sin(a) * 170 * k); x.stroke();
  }
  // números
  x.fillStyle = '#ffffff'; x.font = `800 ${26 * k}px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle';
  SECTORS.forEach((n, i) => {
    const a = rad(-90 + i * 18);
    x.fillText(String(n), C + Math.cos(a) * 197 * k, C + Math.sin(a) * 197 * k);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const board = new THREE.Group();
const boardFace = new THREE.Mesh(new THREE.CircleGeometry(BOARD_R, 128), new THREE.MeshStandardMaterial({ map: boardTexture(), roughness: 0.92 }));
boardFace.position.z = 0.002;
const boardBack = new THREE.Mesh(new THREE.CylinderGeometry(BOARD_R * 1.08, BOARD_R * 1.08, 0.04, 96),
  new THREE.MeshStandardMaterial({ color: 0x161e2d, roughness: 0.5, metalness: 0.4 }));
boardBack.rotation.x = Math.PI / 2; boardBack.position.z = -0.02;
const neonMat = new THREE.MeshBasicMaterial({ color: ORANGE });
const boardNeon = new THREE.Mesh(new THREE.TorusGeometry(BOARD_R * 1.08, 0.007, 12, 128), neonMat);
board.add(boardFace, boardBack, boardNeon);
board.scale.setScalar(BOARD_SCALE);
scene.add(board);

/* ================= Marcador (panel 3D encima de la diana) ================= */
const hudCv = document.createElement('canvas');
hudCv.width = 1024; hudCv.height = 480;   // 80 px extra arriba para el logo de AWS
const hudLogo = new Image();
hudLogo.onload = () => drawHUD();
hudLogo.src = AWS_LOGO;
const hudCtx = hudCv.getContext('2d');
const hudTex = new THREE.CanvasTexture(hudCv);
hudTex.colorSpace = THREE.SRGBColorSpace;
const hud = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.2625), new THREE.MeshBasicMaterial({ map: hudTex, transparent: true }));
hud.position.set(0, BOARD_R * 1.08 + 0.15 + 0.021875, 0.01);   // el borde de abajo queda donde estaba
board.add(hud);

function roundRect(x, X, Y, W, H, r) {
  x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + W, Y, X + W, Y + H, r); x.arcTo(X + W, Y + H, X, Y + H, r);
  x.arcTo(X, Y + H, X, Y, r); x.arcTo(X, Y, X + W, Y, r); x.closePath();
}
function fitFont(x, text, weight, max, width) {
  let s = max;
  x.font = `${weight} ${s}px ${FONT}`;
  while (x.measureText(text).width > width && s > 16) { s -= 2; x.font = `${weight} ${s}px ${FONT}`; }
}
function dartIcon(x, cx, top, on) {
  x.fillStyle = on ? '#ff9900' : 'rgba(255,255,255,.16)';
  x.fillRect(cx - 4, top + 14, 8, 60);
  x.beginPath(); x.moveTo(cx, top); x.lineTo(cx + 5, top + 16); x.lineTo(cx - 5, top + 16); x.fill();
  x.beginPath(); x.moveTo(cx - 4, top + 62); x.lineTo(cx - 18, top + 92); x.lineTo(cx - 4, top + 84); x.fill();
  x.beginPath(); x.moveTo(cx + 4, top + 62); x.lineTo(cx + 18, top + 92); x.lineTo(cx + 4, top + 84); x.fill();
}
function drawHUD() {
  const x = hudCtx, W = 1024, H = 480;
  x.clearRect(0, 0, W, H);
  roundRect(x, 8, 8, W - 16, H - 16, 40);
  x.fillStyle = 'rgba(35,47,62,.94)'; x.fill();
  x.lineWidth = 6; x.strokeStyle = '#ff9900'; x.stroke();
  // encabezado: logo de AWS arriba del marcador
  if (hudLogo.complete && hudLogo.naturalWidth) {
    const lh = 64, lw = lh * hudLogo.naturalWidth / hudLogo.naturalHeight;
    x.drawImage(hudLogo, (W - lw) / 2, 22, lw, lh);
  }
  x.translate(0, 80);   // el resto del marcador baja para dejar lugar al logo
  x.textBaseline = 'alphabetic';
  x.fillStyle = '#ffd08a'; x.font = '700 34px ' + FONT;
  x.textAlign = 'left'; x.fillText('PUNTOS', 52, 78);
  x.textAlign = 'center'; x.fillText('RONDA', 560, 78);
  x.textAlign = 'right'; x.fillText('DARDOS', 972, 78);
  x.fillStyle = '#ffffff';
  x.textAlign = 'left'; x.font = '900 132px ' + FONT; x.fillText(String(game.score), 46, 205);
  x.textAlign = 'center'; x.font = '900 86px ' + FONT; x.fillText(`${game.round}/${ROUNDS}`, 560, 172);
  // los dardos de esta ronda: "T20 · 5 · —"
  const marks = game.marks || [];
  const markTxt = [0, 1, 2].map((i) => marks[i] ?? '—').join('  ·  ');
  fitFont(x, markTxt, 700, 30, 400); x.fillStyle = '#ffd08a';
  x.fillText(markTxt, 560, 232);
  x.fillStyle = '#ffffff';
  const left = PER_ROUND - game.launched;
  for (let i = 0; i < PER_ROUND; i++) dartIcon(x, 950 - (PER_ROUND - 1 - i) * 52, 98, i < left);
  x.textAlign = 'right'; x.fillStyle = '#ff9900'; x.font = '800 32px ' + FONT;
  x.fillText('MEJOR ' + game.best, 972, 232);
  if ((game.streak || 0) >= 2) { x.textAlign = 'left'; x.fillText('RACHA ×' + game.streak, 52, 232); }
  x.fillStyle = 'rgba(255,153,0,.3)'; x.fillRect(40, 258, W - 80, 3);
  x.textAlign = 'center'; x.fillStyle = '#ff9900';
  fitFont(x, game.msg, 800, 46, W - 100);
  x.fillText(game.msg, W / 2, 336);
  x.setTransform(1, 0, 0, 1, 0, 0);
  hudTex.needsUpdate = true;
}

/* ================= Dardo ================= */
const dartMat = {
  tip: new THREE.MeshStandardMaterial({ color: 0xe6e9ee, metalness: 1, roughness: 0.15 }),
  barrel: new THREE.MeshStandardMaterial({ color: 0xb8c2cc, metalness: 0.9, roughness: 0.3 }),
  shaft: new THREE.MeshStandardMaterial({ color: 0x232f3e, metalness: 0.3, roughness: 0.5 }),
  flight: new THREE.MeshStandardMaterial({ color: ORANGE, emissive: ORANGE, emissiveIntensity: 0.6, side: THREE.DoubleSide, roughness: 0.6 }),
};
// el dardo apunta hacia +Z (Object3D.lookAt orienta +Z hacia el objetivo); la punta queda en z≈+0.094
const flightGeo = (() => {
  const s = new THREE.Shape();
  s.moveTo(0, 0); s.lineTo(0.02, -0.012); s.lineTo(0.022, -0.042); s.lineTo(0, -0.034);
  s.lineTo(-0.022, -0.042); s.lineTo(-0.02, -0.012); s.closePath();
  return new THREE.ShapeGeometry(s).rotateX(Math.PI / 2).translate(0, 0, -0.03);
})();
const dartGeo = {
  tip: new THREE.ConeGeometry(0.0022, 0.032, 12).rotateX(Math.PI / 2).translate(0, 0, 0.078),
  barrel: (() => { // barril de tungsteno con estrías para el agarre
    const pts = [new THREE.Vector2(0.0018, 0), new THREE.Vector2(0.0038, 0.002)];
    for (let y = 0.006; y < 0.044; y += 0.004) pts.push(new THREE.Vector2(0.0048, y), new THREE.Vector2(0.0042, y + 0.002));
    pts.push(new THREE.Vector2(0.0046, 0.046), new THREE.Vector2(0.0024, 0.05));
    return new THREE.LatheGeometry(pts, 20).rotateX(Math.PI / 2).translate(0, 0, 0.012);
  })(),
  shaft: new THREE.CylinderGeometry(0.0022, 0.0022, 0.05, 10).rotateX(Math.PI / 2).translate(0, 0, -0.013),
  flightA: flightGeo,
  flightB: flightGeo.clone().rotateZ(Math.PI / 2),
};
const customModels = { dart: null };
function makeDart() {
  if (customModels.dart) return customModels.dart.clone(true);
  const g = new THREE.Group(), inner = new THREE.Group();
  inner.add(new THREE.Mesh(dartGeo.tip, dartMat.tip), new THREE.Mesh(dartGeo.barrel, dartMat.barrel),
    new THREE.Mesh(dartGeo.shaft, dartMat.shaft), new THREE.Mesh(dartGeo.flightA, dartMat.flight),
    new THREE.Mesh(dartGeo.flightB, dartMat.flight));
  inner.scale.setScalar(DART_SCALE);
  g.add(inner);
  return g;
}

/* ================= Efectos ================= */
const fx = [];
function popText(text, color, pos, scale = 1) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const x = c.getContext('2d');
  fitFont(x, text, 900, 84, 480);
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.lineWidth = 12; x.strokeStyle = 'rgba(15,24,35,.9)'; x.strokeText(text, 256, 66);
  x.shadowColor = color; x.shadowBlur = 24; x.fillStyle = color; x.fillText(text, 256, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  sp.scale.set(0.42 * scale, 0.105 * scale, 1);
  sp.position.copy(pos);
  sp.renderOrder = 10;
  scene.add(sp);
  fx.push({ type: 'text', obj: sp, t: 0, life: 1.4, sx: 0.42 * scale });
}
function burst(pos, color, n = 40, speed = 1) {
  const p = new Float32Array(n * 3), vel = [];
  for (let i = 0; i < n; i++) {
    p[i * 3] = pos.x; p[i * 3 + 1] = pos.y; p[i * 3 + 2] = pos.z;
    vel.push(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).normalize().multiplyScalar((0.5 + Math.random() * 1.2) * speed));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  const pts = new THREE.Points(g, new THREE.PointsMaterial({ color, size: 0.02, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  scene.add(pts);
  fx.push({ type: 'burst', obj: pts, vel, t: 0, life: 0.8 });
}
// onda que se abre en la diana donde pega el dardo
function ring(pos, color, r) {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 48),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
  m.position.copy(pos).addScaledVector(boardNormal(), 0.006);
  board.getWorldQuaternion(m.quaternion);
  m.scale.setScalar(r * 0.15);
  scene.add(m);
  fx.push({ type: 'ring', obj: m, t: 0, life: 0.5, r });
}
function makeTrail(pos) {
  const N = 14, arr = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) { arr[i * 3] = pos.x; arr[i * 3 + 1] = pos.y; arr[i * 3 + 2] = pos.z; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  const line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: ORANGE, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
  scene.add(line);
  return line;
}
function pushTrail(line, pos) {
  const a = line.geometry.attributes.position.array;
  a.copyWithin(3, 0, a.length - 3);
  a[0] = pos.x; a[1] = pos.y; a[2] = pos.z;
  line.geometry.attributes.position.needsUpdate = true;
}
function disposeObj(o) {
  o.parent && o.parent.remove(o);
  if (o.geometry) o.geometry.dispose();
  if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); }
}
let pulse = 0;
function updateFx(dt, now) {
  for (let i = fx.length - 1; i >= 0; i--) {
    const f = fx[i];
    f.t += dt;
    const k = f.t / f.life;
    if (f.type === 'path') {
      f.obj.material.opacity = 0.9 * (1 - k);
    } else if (f.type === 'ring') {
      const e = 1 - Math.pow(1 - Math.min(1, k), 3);
      f.obj.scale.setScalar(f.r * (0.15 + 0.85 * e));
      f.obj.material.opacity = 0.9 * (1 - k);
    } else if (f.type === 'text') {
      f.obj.position.y += dt * 0.22;
      f.obj.material.opacity = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
      const s = k < 0.12 ? 0.6 + k / 0.12 * 0.5 : 1.1 - Math.min(0.1, (k - 0.12));
      f.obj.scale.set(f.sx * s, f.sx * s / 4, 1);
    } else {
      const a = f.obj.geometry.attributes.position.array;
      f.vel.forEach((v, j) => { v.y -= 2.2 * dt; a[j * 3] += v.x * dt; a[j * 3 + 1] += v.y * dt; a[j * 3 + 2] += v.z * dt; });
      f.obj.geometry.attributes.position.needsUpdate = true;
      f.obj.material.opacity = 1 - k;
    }
    if (k >= 1) { disposeObj(f.obj); fx.splice(i, 1); }
  }
  // brillo del aro de neón
  pulse = Math.max(0, pulse - dt * 1.8);
  const breathe = game.phase === 'menu' ? 0.15 + Math.sin(now / 500) * 0.15 : 0;
  neonMat.color.setHex(ORANGE).lerp(_white, Math.min(1, pulse + breathe));
}
const _white = new THREE.Color(0xffffff);

/* ================= Sonido (sintetizado, sin archivos) ================= */
let ac = null;
function audio() {
  if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} }
  if (ac && ac.state === 'suspended') ac.resume();
  startMusic();
  return ac;
}

/* ================= Voz narrada y música de fondo (audio/*.mp3, generados con ElevenLabs) ================= */
let voiceEl = null, musicEl = null, voiceBusyUntil = 0;
let muted = store.get('dardos_mute', false);
function startMusic() {
  try {
    if (muted || document.hidden) return;
    if (!musicEl) { musicEl = new Audio('audio/m_dardos.mp3'); musicEl.loop = true; musicEl.volume = 0.25; }
    if (musicEl.paused) musicEl.play().catch(() => {});
  } catch (e) {}
}
function setMuted(on) {
  muted = on;
  store.set('dardos_mute', on);
  if (on) { if (musicEl) musicEl.pause(); if (voiceEl) voiceEl.pause(); } else startMusic();
  const b = document.getElementById('btnMute');
  if (b) { b.textContent = on ? '🔇' : '🔊'; b.setAttribute('aria-label', on ? 'Activar sonido' : 'Silenciar'); }
}
// al cambiar de pestaña o bloquear el celular, la música se pausa
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (musicEl) musicEl.pause(); if (voiceEl) voiceEl.pause(); }
  else if (musicEl && !muted) musicEl.play().catch(() => {});
});
// prio = true: interrumpe la frase que esté sonando; si no, se omite cuando ya se está hablando
function speak(id, prio) {
  try {
    if (muted) return;
    if (!prio && performance.now() < voiceBusyUntil) return;
    if (voiceEl) voiceEl.pause();
    voiceEl = new Audio(`audio/d_${id}.mp3`); voiceEl.volume = 1;
    voiceBusyUntil = performance.now() + 4000;
    voiceEl.play().catch(() => {});
    if (musicEl) musicEl.volume = 0.1;   // baja la música mientras habla
    voiceEl.onended = () => { voiceBusyUntil = 0; if (musicEl) musicEl.volume = 0.25; };
  } catch (e) {}
}
function tone(freq, dur, type = 'sine', vol = 0.2, when = 0, slideTo = null) {
  if (!ac || muted) return;
  const t = ac.currentTime + when, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ac.destination); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol, f0, f1) {
  if (!ac || muted) return;
  const t = ac.currentTime, len = Math.floor(ac.sampleRate * dur), buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = ac.createBufferSource(), bp = ac.createBiquadFilter(), g = ac.createGain();
  src.buffer = buf; bp.type = 'bandpass'; bp.Q.value = 1.2;
  bp.frequency.setValueAtTime(f0, t); bp.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(bp).connect(g).connect(ac.destination); src.start(t);
}
const sfx = {
  // el silbido depende de la fuerza del tiro; el golpe nunca suena igual dos veces
  whoosh(sp = 9) { const k = Math.min(2, Math.max(0.6, sp / 9)); noise(0.2 + 0.1 / k, Math.min(0.4, 0.18 * k), 500 * k, 2600 * k); },
  thunk() { const k = 0.9 + Math.random() * 0.2; tone(170 * k, 0.13, 'sine', 0.55, 0, 60); noise(0.05, 0.3, 2600 * k, 1400); tone(95, 0.18, 'sine', 0.25, 0.01, 55); },
  streak(n) { tone(520 + n * 130, 0.1, 'triangle', 0.11, 0.2); tone(780 + n * 130, 0.14, 'triangle', 0.09, 0.28); },
  ready() { tone(1400, 0.03, 'sine', 0.04); },
  good() { tone(660, 0.12, 'square', 0.07, 0.03); tone(990, 0.2, 'square', 0.07, 0.11); },
  bull() { [880, 1320, 1760].forEach((f, i) => tone(f, 0.6, 'triangle', 0.18, 0.05 + i * 0.07)); },
  miss() { tone(220, 0.35, 'sawtooth', 0.12, 0, 90); },
  pick() { tone(880, 0.06, 'triangle', 0.12); tone(1320, 0.05, 'triangle', 0.08, 0.04); },
  round() { tone(523, 0.1, 'triangle', 0.15); tone(784, 0.18, 'triangle', 0.15, 0.1); },
  over() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.28, 'square', 0.08, i * 0.14)); },
};
function buzz(source, intensity, ms) {
  try { source?.gamepad?.hapticActuators?.[0]?.pulse(intensity, ms); } catch (e) {}
  if (!renderer.xr.isPresenting && navigator.vibrate) { try { navigator.vibrate(ms); } catch (e) {} }
}

/* ================= Juego ================= */
const game = {
  phase: 'menu', mode: 'screen', score: 0, round: 1, launched: 0, resolved: 0, roundPts: 0,
  busy: false, best: store.get('dardos_best', 0), msg: '¡Bienvenido!', stuck: [], resume: null,
};
const flying = [];

function defaultMsg() {
  return game.mode === 'screen' ? 'Toma un dardo del banco y aviéntalo a la diana' : 'Agarra un dardo del banco, lánzalo y suelta';
}
function hudMsg(m) { game.msg = m; drawHUD(); }
function canThrow() { return game.phase === 'play' && !game.busy && game.launched < PER_ROUND; }

function clearStuck() { game.stuck.forEach((d) => d.parent && d.parent.remove(d)); game.stuck.length = 0; }
function clearFlying() {
  flying.forEach((d) => { d.parent && d.parent.remove(d); if (d.userData.trail) disposeObj(d.userData.trail); });
  flying.length = 0;
}
function newGame() {
  clearStuck();
  Object.assign(game, { score: 0, round: 1, launched: 0, resolved: 0, roundPts: 0, busy: false, phase: 'play', streak: 0, marks: [],
    stats: { bulls: 0, triples: 0, doubles: 0, misses: 0, bestRound: 0, bestStreak: 0 } });
  game.gen = (game.gen || 0) + 1;
  refillBench();
  hudMsg(defaultMsg());
}

function scoreAt(x, y) {
  const r = Math.hypot(x, y) * 1000; // mm
  if (r <= 6.35) return { pts: 50, kind: 'bull', label: '¡BULLSEYE!' };
  if (r <= 15.9) return { pts: 25, kind: 'obull', label: 'BULL' };
  if (r > 170) return { pts: 0, kind: 'out', label: 'FUERA' };
  const ang = Math.atan2(x, y) * 180 / Math.PI;            // 0 = arriba, sentido horario
  const n = SECTORS[Math.floor((((ang + 9) % 360) + 360) % 360 / 18)];
  if (r >= 99 && r <= 107) return { pts: n * 3, kind: 'triple', label: 'TRIPLE ' + n };
  if (r >= 162) return { pts: n * 2, kind: 'double', label: 'DOBLE ' + n };
  return { pts: n, kind: 'single', label: String(n) };
}

const _up = new THREE.Vector3(0, 1, 0);
function boardNormal() { return new THREE.Vector3(0, 0, 1).transformDirection(board.matrixWorld); }
function boardPoint(x, y, z = 0) { return board.localToWorld(new THREE.Vector3(x, y, z)); }

function resolveDart(res, pos, source) {
  game.resolved++;
  game.score += res.pts;
  game.roundPts += res.pts;
  const at = pos.clone().addScaledVector(boardNormal(), 0.1).addScaledVector(_up, 0.07);
  switch (res.kind) {
    case 'bull':
      popText(res.label + ' +50', '#ffd08a', at, 1.3); burst(pos, 0xffd08a, 70, 1.4);
      speak('bullseye', true); sfx.thunk(); sfx.bull(); buzz(source, 1, 140); setTimeout(() => buzz(source, 0.7, 90), 210); pulse = 1; ring(pos, 0xffd08a, 0.22); ring(pos, 0xffffff, 0.12); break;
    case 'triple':
      popText(res.label + '  +' + res.pts, '#ff9900', at, 1.15); burst(pos, ORANGE, 50, 1.2);
      speak('triple'); sfx.thunk(); sfx.good(); buzz(source, 0.8, 90); pulse = 0.8; ring(pos, ORANGE, 0.15); break;
    case 'double':
      popText(res.label + '  +' + res.pts, '#00a1c9', at, 1.1); burst(pos, 0x00a1c9, 45);
      speak('doble'); sfx.thunk(); sfx.good(); buzz(source, 0.7, 80); pulse = 0.6; ring(pos, 0x00a1c9, 0.13); break;
    case 'obull':
      popText('BULL +25', '#00a1c9', at, 1.1); burst(pos, 0x00a1c9, 45);
      sfx.thunk(); sfx.good(); buzz(source, 0.7, 80); pulse = 0.6; ring(pos, 0x00a1c9, 0.13); break;
    case 'single':
      popText('+' + res.pts, '#ffffff', at); burst(pos, 0xffffff, 24, 0.7);
      sfx.thunk(); buzz(source, 0.5, 50); pulse = 0.3; ring(pos, 0xffffff, 0.08); break;
    case 'out':
      popText('FUERA', '#ff4d4d', at); sfx.thunk(); sfx.miss(); buzz(source, 0.4, 50); ring(pos, 0xff4d4d, 0.07); break;
    default:
      popText(res.label || '¡FALLASTE!', '#ff4d4d', at); if (!res.label) { sfx.miss(); speak('fallaste'); }
  }
  // racha: cada acierto seguido suena más agudo
  if (res.pts > 0) { game.streak = (game.streak || 0) + 1; if (game.streak >= 2) sfx.streak(Math.min(6, game.streak)); } else game.streak = 0;
  // marca del dardo para el marcador y estadísticas de la partida
  const st = game.stats || (game.stats = { bulls: 0, triples: 0, doubles: 0, misses: 0, bestRound: 0, bestStreak: 0 });
  const mark = { bull: 'BULL', obull: '25', triple: 'T' + res.pts / 3, double: 'D' + res.pts / 2, single: String(res.pts) }[res.kind] || '✕';
  (game.marks || (game.marks = [])).push(mark);
  if (res.kind === 'bull' || res.kind === 'obull') st.bulls++;
  else if (res.kind === 'triple') st.triples++;
  else if (res.kind === 'double') st.doubles++;
  else if (res.pts === 0) st.misses++;
  st.bestStreak = Math.max(st.bestStreak, game.streak || 0);
  if (game.resolved >= PER_ROUND) {
    game.busy = true;
    st.bestRound = Math.max(st.bestRound, game.roundPts);
    const top = boardPoint(0, BOARD_R * 0.55, 0.12), gen = game.gen;
    const hatTrick = game.marks.slice(-PER_ROUND).every((m) => m === 'BULL' || m === '25');
    setTimeout(() => {
      if (game.phase !== 'play' || gen !== game.gen) return;
      if (game.roundPts === 180) { popText('¡¡180!!', '#ffd08a', top, 2); burst(top, 0xffd08a, 120, 2); sfx.bull(); speak('180', true); }
      else if (hatTrick) { popText('¡HAT TRICK!  +' + game.roundPts, '#ffd08a', top, 1.7); burst(top, 0xffd08a, 100, 1.8); sfx.bull(); }
      else if (game.roundPts >= 100) { popText('¡TON!  +' + game.roundPts, '#ff9900', top, 1.5); burst(top, ORANGE, 80, 1.5); sfx.good(); }
      else popText('RONDA  +' + game.roundPts, '#ffffff', top, 1.2);
    }, 450);
    setTimeout(() => { if (gen === game.gen) endRound(); }, 1600);
  }
  drawHUD();
}
function endRound() {
  if (game.phase !== 'play') return;
  clearStuck();
  if (game.round >= ROUNDS) return gameOver();
  game.round++;
  Object.assign(game, { launched: 0, resolved: 0, roundPts: 0, busy: false, marks: [] });
  refillBench();
  sfx.round();
  if (game.round === ROUNDS) {
    popText('¡ÚLTIMA RONDA!', '#ff9900', boardPoint(0, BOARD_R * 0.55, 0.12), 1.4);
    hudMsg('¡Última ronda! · ' + defaultMsg());
  } else hudMsg('Ronda ' + game.round + ' · ' + defaultMsg());
}
// las 5 mejores partidas en este dispositivo
function saveTop(score) {
  const top = store.get('dardos_top', []);
  top.push({ s: score, d: Date.now() });
  top.sort((a, b) => b.s - a.s);
  store.set('dardos_top', top.slice(0, 5));
}
function renderTop() {
  const top = store.get('dardos_top', []), el = $('top');
  if (!el) return;
  el.hidden = !top.length;
  el.querySelector('ol').innerHTML = top.map((t) =>
    `<li><b>${t.s}</b><span>${new Date(t.d).toLocaleDateString('es-MX', { day: '2-digit', month: 'short' })}</span></li>`).join('');
}
function gameOver() {
  game.phase = 'over';
  const record = game.score > game.best;
  if (record) { game.best = game.score; store.set('dardos_best', game.best); }
  if (game.score > 0) saveTop(game.score);
  sfx.over(); speak(record ? 'record' : 'fin', true);
  const top = boardPoint(0, 0, 0.1);
  popText(record ? '¡NUEVO RÉCORD!' : 'FIN DEL JUEGO', record ? '#ffd08a' : '#ffffff', top, 1.8);
  burst(top, record ? 0xffd08a : ORANGE, 140, 2);
  // resumen de la partida en el marcador
  const st = game.stats || {};
  game.marks = [`Bulls ${st.bulls || 0}`, `Triples ${st.triples || 0}`, `Mejor ronda ${st.bestRound || 0}`];
  const again = game.mode === 'screen' ? 'Toca para jugar otra vez' : 'Pellizca para jugar otra vez';
  hudMsg(`${game.score} puntos · ${again}`);
}

/* ---------- Física del lanzamiento ---------- */
function aimVelocity(from, to, speed) {
  const d = to.clone().sub(from), t = Math.max(0.12, d.length() / speed);
  const v = d.divideScalar(t);
  v.y += 0.5 * G * t; // compensa la caída para llegar al punto
  return v;
}
function aimOnBoard(origin, dir) {
  board.updateMatrixWorld(true);
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(boardNormal(), board.getWorldPosition(new THREE.Vector3()));
  const hit = new THREE.Ray(origin, dir).intersectPlane(plane, new THREE.Vector3());
  return hit;
}
/* ---------- Trayectoria ---------- */
// simula el vuelo (misma física que el dardo real) y devuelve los puntos hasta la diana
function simulatePath(from, v, maxT = 1.6, step = 1 / 60) {
  board.updateMatrixWorld(true);
  const pts = [from.clone()], p = from.clone(), vel = v.clone(), la = new THREE.Vector3(), lb = new THREE.Vector3();
  let hit = null;
  for (let t = 0; t < maxT; t += step) {
    board.worldToLocal(la.copy(p));
    p.addScaledVector(vel, step); p.y -= 0.5 * G * step * step; vel.y -= G * step;
    board.worldToLocal(lb.copy(p));
    if (la.z > 0 && lb.z <= 0) {
      const k = la.z / (la.z - lb.z);
      hit = boardPoint(la.x + (lb.x - la.x) * k, la.y + (lb.y - la.y) * k, 0);
      pts.push(hit.clone());
      break;
    }
    pts.push(p.clone());
  }
  return { pts, hit };
}
// vista previa: puntitos que muestran por dónde va a ir el dardo
const PREVIEW_N = 40;
const previewGeo = new THREE.BufferGeometry();
previewGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PREVIEW_N * 3), 3));
const preview = new THREE.Points(previewGeo, new THREE.PointsMaterial({ color: 0xffd08a, size: 0.012, transparent: true, opacity: 0.85, depthWrite: false }));
preview.frustumCulled = false;
preview.visible = false;
scene.add(preview);
const previewHit = new THREE.Mesh(new THREE.RingGeometry(0.01, 0.016, 32), new THREE.MeshBasicMaterial({ color: 0xffd08a, transparent: true, depthTest: false }));
previewHit.renderOrder = 7;
previewHit.visible = false;
scene.add(previewHit);
let previewUsed = false;
function showPreview(from, v) {
  const { pts, hit } = simulatePath(from, v);
  const arr = previewGeo.attributes.position.array;
  for (let i = 0; i < PREVIEW_N; i++) {
    const q = pts[Math.min(pts.length - 1, Math.round(i / (PREVIEW_N - 1) * (pts.length - 1)))];
    arr[i * 3] = q.x; arr[i * 3 + 1] = q.y; arr[i * 3 + 2] = q.z;
  }
  previewGeo.attributes.position.needsUpdate = true;
  preview.visible = true;
  previewHit.visible = !!hit;
  if (hit) { previewHit.position.copy(hit).addScaledVector(boardNormal(), 0.012); previewHit.quaternion.copy(board.quaternion); }
  previewUsed = true;
}
// después del tiro: queda dibujado el camino que recorrió el dardo y se desvanece
function showFlownPath(path, color) {
  if (!path || path.length < 2) return;
  const n = Math.min(60, path.length), arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const q = path[Math.round(i / (n - 1) * (path.length - 1))];
    arr[i * 3] = q.x; arr[i * 3 + 1] = q.y; arr[i * 3 + 2] = q.z;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  const pts = new THREE.Points(g, new THREE.PointsMaterial({ color, size: 0.01, transparent: true, opacity: 0.9, depthWrite: false }));
  pts.frustumCulled = false;
  scene.add(pts);
  fx.push({ type: 'path', obj: pts, t: 0, life: 2.2 });
}

function launch(dart, vel, source) {
  dart.userData = { vel: vel.clone(), life: 0, done: false, source, trail: makeTrail(dart.position), path: [dart.position.clone()] };
  dart.lookAt(dart.position.clone().add(vel));
  flying.push(dart);
  const sp = vel.length();
  sfx.whoosh(sp);
  buzz(source, Math.min(1, 0.3 + sp / 18), 70);   // se siente el tiro al soltar, más fuerte si lo avientas fuerte
}

// el dardo que sueltas sin lanzar vuelve a la mesa: no se pierde ni cuenta como tiro
function slotFree() {
  for (let i = 0; i < PER_ROUND; i++) {
    const x = -0.12 + i * 0.12;
    if (!benchDarts.some((d) => Math.abs(d.position.x - x) < 0.05)) return x;
  }
  return 0;
}
function returnToBench(d) {
  const from = d.getWorldPosition(new THREE.Vector3());
  d.parent && d.parent.remove(d);
  d.scale.setScalar(1);
  d.position.set(slotFree(), dartRestY, 0);
  d.rotation.set(0, 0, Math.PI / 4);
  d.userData = { baseY: dartRestY, hover: 0 };
  bench.add(d);
  benchDarts.push(d);
  game.launched = Math.max(0, game.launched - 1);
  drawHUD();
  sfx.pick();
  burst(from, 0xffffff, 10, 0.4);
}
// el dardo se suelta sin lanzarlo: cae al piso y cuenta como fallado (solo si se pierde el control)

function drop(dart, vel, source) {
  dart.userData = { vel: vel.clone(), life: 0, done: false, dropped: true, source, trail: makeTrail(dart.position) };
  dart.userData.trail.visible = false;
  flying.push(dart);
  sfx.miss();
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _prev = new THREE.Vector3(), _look = new THREE.Vector3();
function updateFlying(dt) {
  board.updateMatrixWorld(true);
  for (let i = flying.length - 1; i >= 0; i--) {
    const d = flying[i], u = d.userData;
    u.life += dt;
    _prev.copy(d.position);
    // caída exacta (no depende de los FPS): el dardo llega justo a donde apuntas
    d.position.addScaledVector(u.vel, dt);
    d.position.y -= 0.5 * G * dt * dt;
    u.vel.y -= G * dt;
    if (u.dropped) { d.rotateX(dt * 4); } else {
      d.lookAt(_look.copy(d.position).add(u.vel));
      if (d.children[0]) d.children[0].rotation.z += dt * 22;   // el dardo gira sobre su eje mientras vuela
    }
    pushTrail(u.trail, d.position);
    if (u.path && u.path.length < 400) u.path.push(d.position.clone());

    if (!u.done && game.phase !== 'place') {
      const a = board.worldToLocal(_a.copy(_prev)), b = board.worldToLocal(_b.copy(d.position));
      if (a.z > 0 && b.z <= 0) {
        const k = a.z / (a.z - b.z), hx = a.x + (b.x - a.x) * k, hy = a.y + (b.y - a.y) * k;
        if (Math.hypot(hx, hy) <= BOARD_R * 1.08) { stick(d, hx, hy, i); continue; }
        u.done = true;
        showFlownPath(u.path, 0xff4d4d);
        resolveDart({ pts: 0, kind: 'miss' }, d.position.clone(), u.source);
      }
    }
    if (u.dropped && !u.done && u.life > 0.5) { u.done = true; resolveDart({ pts: 0, kind: 'miss', label: '¡SE CAYÓ!' }, boardPoint(0, -BOARD_R * 1.2, 0.05), u.source); }
    if (u.life > 2.6) {
      if (!u.done) { u.done = true; resolveDart({ pts: 0, kind: 'miss' }, boardPoint(0, -BOARD_R * 1.2, 0.05), u.source); }
      disposeObj(u.trail); d.parent && d.parent.remove(d); flying.splice(i, 1);
    }
  }
  // vibración del dardo al clavarse
  for (const d of game.stuck) {
    const u = d.userData;
    if (u.wob > 0) {
      u.wob = Math.max(0, u.wob - dt);
      const a = Math.sin(u.wob * 60) * 0.09 * (u.wob / 0.45);
      d.quaternion.copy(u.baseQ); d.rotateX(a); d.rotateY(a * 0.6);
    }
  }
}
function stick(d, hx, hy, i) {
  const u = d.userData, hitW = boardPoint(hx, hy, 0), dir = u.vel.clone().normalize();
  if (u.path) { u.path.push(hitW.clone()); showFlownPath(u.path, 0xffffff); }
  d.position.copy(hitW).addScaledVector(dir, -0.07 * DART_SCALE); // la punta queda clavada ~2 cm
  d.lookAt(hitW);
  board.attach(d);
  disposeObj(u.trail);
  flying.splice(i, 1);
  u.done = true; u.wob = 0.45; u.baseQ = d.quaternion.clone();
  game.stuck.push(d);
  resolveDart(scoreAt(hx, hy), hitW, u.source);
}

/* ================= Banco con los dardos ================= */
const bench = new THREE.Group();   // mesa alta donde están los dardos (origen = superficie)
const tableProc = new THREE.Group();
{
  const wood = new THREE.MeshStandardMaterial({ map: woodTopTex, roughness: 0.5 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xb08d57, metalness: 0.9, roughness: 0.3 });
  const black = new THREE.MeshStandardMaterial({ color: 0x15171a, metalness: 0.7, roughness: 0.35 });
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.04, 56), wood);
  top.position.y = -0.02;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.012, 10, 72), brass);
  rim.rotation.x = Math.PI / 2; rim.position.y = -0.02;
  const felt = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.004, 56), new THREE.MeshStandardMaterial({ color: 0x232f3e, roughness: 1 }));
  felt.position.y = 0.002;
  const glowRing = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.005, 8, 72), neonMat);
  glowRing.rotation.x = Math.PI / 2; glowRing.position.y = -0.045;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 1.0, 20), black);
  pole.position.y = -0.54;
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.22, 0.03, 40), black);
  foot.position.y = -1.03;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.008, 8, 40), brass); // reposapiés
  ring.rotation.x = Math.PI / 2; ring.position.y = -0.72;
  tableProc.add(top, rim, felt, glowRing, pole, foot, ring);
  // logo de AWS sobre el fieltro: se lee desde el lado del jugador
  new THREE.TextureLoader().load(AWS_LOGO, (t) => {
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const logo = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.078), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
    logo.rotation.x = -Math.PI / 2; logo.position.y = 0.0065;
    const g = new THREE.Group(); g.add(logo); g.rotation.y = Math.PI; g.position.z = 0.15;
    tableProc.add(g);
  });
}
bench.add(tableProc);
let dartRestY = 0.025; // altura de los dardos acostados sobre la mesa
scene.add(bench);
const benchDarts = [];
const _hitGeo = new THREE.BoxGeometry(0.08, 0.08, 0.2);
const _hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
function refillBench() {
  benchDarts.forEach((d) => d.parent && d.parent.remove(d));
  benchDarts.length = 0;
  const n = PER_ROUND - game.launched;
  for (let i = 0; i < n; i++) {
    const d = makeDart();
    const hb = new THREE.Mesh(_hitGeo, _hitMat); // zona más grande para agarrarlo fácil
    hb.position.z = 0.01;
    d.add(hb);
    d.position.set(-0.12 + i * 0.12, dartRestY, 0);
    d.rotation.set(0, 0, Math.PI / 4); // acostado, con las aletas en X
    d.userData = { baseY: dartRestY, hover: 0 };
    bench.add(d);
    benchDarts.push(d);
  }
}
// busca un dardo del banco: primero el más cercano a la mano; si no, al que apunta el rayo
function benchPick(origin, dir, nearPos) {
  if (!benchDarts.length) return null;
  if (nearPos) {
    let best = null, bd = 0.16;
    const w = new THREE.Vector3();
    for (const d of benchDarts) { const dist = d.getWorldPosition(w).distanceTo(nearPos); if (dist < bd) { bd = dist; best = d; } }
    if (best) return best;
  }
  if (origin && dir) {
    ray.set(origin, dir);
    const hit = ray.intersectObjects(benchDarts, true)[0];
    if (hit) { let o = hit.object; while (o && !benchDarts.includes(o)) o = o.parent; return o || null; }
  }
  return null;
}
function takeFromBench(d) {
  benchDarts.splice(benchDarts.indexOf(d), 1);
  d.userData = {};
  d.scale.setScalar(1);
  game.launched++;
  drawHUD();
  sfx.pick();
}
const hovered = new Set();
function updateBench(dt, now) {
  hovered.clear();
  if (game.phase === 'play' && !game.busy) {
    if (game.mode === 'screen' && !heldScreen && pointerSeen) {
      ray.setFromCamera(pointerNDC, camera);
      const d = benchPick(ray.ray.origin.clone(), ray.ray.direction.clone(), null);
      if (d) hovered.add(d);
    }
    if (renderer.xr.isPresenting) for (const c of controllers) if (!c.userData.held) { const d = pickFor(c); if (d) hovered.add(d); }
  }
  benchDarts.forEach((d, i) => {
    const u = d.userData;
    u.hover += ((hovered.has(d) ? 1 : 0) - u.hover) * Math.min(1, dt * 12);
    d.position.y = u.baseY;   // quieto: solo resalta (escala), no se mueve mientras acercas la mano
    d.scale.setScalar(1 + u.hover * 0.15);
  });
}
function placeBench(camPos) {
  const bp = board.getWorldPosition(new THREE.Vector3());
  const dir = new THREE.Vector3(bp.x - camPos.x, 0, bp.z - camPos.z);
  if (dir.lengthSq() < 1e-4) dir.set(0, 0, -1);
  dir.normalize();
  const right = new THREE.Vector3().crossVectors(dir, _up).normalize();
  bench.position.copy(camPos).addScaledVector(dir, 0.45).addScaledVector(right, 0.28);
  bench.position.y = camPos.y - 0.6; // a la altura de la cintura
  bench.lookAt(bp.x, bench.position.y, bp.z);
}

/* ================= Modo pantalla (PC / celular sin RA) ================= */
function setupScreen() {
  scene.background = SCREEN_BG;
  scene.fog = new THREE.Fog(0x0f1823, 5, 14);
  arcade.visible = true; arcade.position.set(0, 0, 0);
  board.position.set(0, 1.6, -2.37);
  board.rotation.set(0, 0, 0);
  camera.position.set(0.08, 1.5, 0.05);
  camera.rotation.set(0, 0, 0);
  camera.lookAt(0, 1.4, -2.37);
  bench.position.set(0.05, 1.05, -0.85);
  bench.lookAt(0.05, 1.05, -2.37);
  onResize();
}
const crosshair = new THREE.Mesh(new THREE.RingGeometry(0.012, 0.019, 40),
  new THREE.MeshBasicMaterial({ color: ORANGE, transparent: true, opacity: 0.95, depthTest: false }));
crosshair.renderOrder = 6;
crosshair.visible = false;
scene.add(crosshair);
const crossDot = new THREE.Mesh(new THREE.CircleGeometry(0.003, 16), crosshair.material);
crosshair.add(crossDot);

const ray = new THREE.Raycaster(), pointerNDC = new THREE.Vector2(0, 0);
let drag = null, heldScreen = null, pointerSeen = false, lastHint = 0;
function setNDC(e) {
  const r = canvas.getBoundingClientRect();
  pointerNDC.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  pointerSeen = true;
}
/* ---------- Mano 3D (modo pantalla): sigue al mouse / dedo y agarra los dardos ---------- */
function makeHand() {
  const skin = new THREE.MeshStandardMaterial({ color: 0xd9a383, roughness: 0.6 });
  const sleeveM = new THREE.MeshStandardMaterial({ color: 0x232f3e, roughness: 0.8 });
  const g = new THREE.Group(); // origen = punto de pinza (entre pulgar e índice); los dedos apuntan a -Z
  const palm = new THREE.Mesh(new THREE.SphereGeometry(0.045, 20, 14), skin);
  palm.scale.set(0.95, 0.42, 1.05); palm.position.set(0.018, 0.022, 0.075);
  g.add(palm);
  const finger = (len, r, x, y, z, rx, ry) => {
    const f = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 10), skin);
    f.rotation.order = 'YXZ'; f.rotation.set(rx, ry, 0);
    f.position.set(x, y, z);
    g.add(f);
  };
  finger(0.042, 0.0085, -0.002, 0.012, 0.03, -Math.PI / 2 + 0.45, 0.12);   // índice
  finger(0.034, 0.0095, -0.024, 0.0, 0.042, -Math.PI / 2 + 0.2, -0.75);    // pulgar
  finger(0.03, 0.0088, 0.016, 0.004, 0.045, -Math.PI / 2 + 1.25, 0);       // medio (doblado)
  finger(0.028, 0.0082, 0.033, 0.006, 0.05, -Math.PI / 2 + 1.35, 0);       // anular
  finger(0.022, 0.0072, 0.048, 0.01, 0.058, -Math.PI / 2 + 1.45, 0);       // meñique
  // muñeca y manga: bajan hacia ti (como en un videojuego en primera persona)
  const arm = new THREE.Group();
  arm.position.set(0.02, 0.022, 0.11);
  arm.rotation.set(1.0, 0.55, 0); // el brazo baja hacia la cámara, por la derecha
  const wrist = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.029, 0.05, 16), skin);
  wrist.rotation.x = Math.PI / 2; wrist.position.z = 0.02;
  const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.005, 8, 24), neonMat);
  cuff.position.z = 0.045;
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.04, 0.22, 20), sleeveM);
  sleeve.rotation.x = Math.PI / 2; sleeve.position.z = 0.155;
  arm.add(wrist, cuff, sleeve);
  g.add(arm);
  return g;
}
const screenHand = makeHand();
screenHand.visible = false;
camera.add(screenHand);
let handDist = 0.6;
const _tablePlane = new THREE.Plane(), _tp = new THREE.Vector3();
function updateScreenHand(dt) {
  const show = game.mode === 'screen' && !renderer.xr.isPresenting && pointerSeen && (game.phase === 'play' || game.phase === 'over');
  screenHand.visible = show;
  canvas.style.cursor = show ? 'none' : '';
  if (!show) return;
  // profundidad: con un dardo en la mano queda al frente; sin dardo, baja hasta la mesa
  let want = heldScreen ? 0.62 : 0.85;
  if (!heldScreen) {
    ray.setFromCamera(pointerNDC, camera);
    _tablePlane.setFromNormalAndCoplanarPoint(_up, _tp.set(0, bench.getWorldPosition(_tp).y + 0.03, 0));
    const hit = ray.ray.intersectPlane(_tablePlane, new THREE.Vector3());
    if (hit && hit.distanceTo(ray.ray.origin) < 1.6) want = THREE.MathUtils.clamp(hit.distanceTo(ray.ray.origin), 0.5, 1.1);
  }
  handDist += (want - handDist) * Math.min(1, dt * 10);
  const tv = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const dir = new THREE.Vector3(pointerNDC.x * tv * camera.aspect, pointerNDC.y * tv, -1).normalize();
  screenHand.position.copy(dir).multiplyScalar(handDist);
  screenHand.rotation.order = 'YXZ';
  screenHand.rotation.set(Math.atan2(dir.y, Math.hypot(dir.x, dir.z)) - (heldScreen ? 0 : 0.25), Math.atan2(-dir.x, -dir.z), 0);
}

// a dónde va el dardo: donde estaba la mira ~0.12 s antes. Un lanzamiento dura menos que eso,
// así que mientras avientas la mira se queda FIJA en el punto al que apuntaste.
const AIM_DELAY = 120;
function aimNDC() {
  if (!drag) return pointerNDC;
  const lim = performance.now() - AIM_DELAY, s = drag.samples;
  for (let i = s.length - 1; i >= 0; i--) if (s[i].t <= lim) return s[i].ndc;
  return s[0].ndc;
}
function screenAim() {
  ray.setFromCamera(aimNDC(), camera);
  return aimOnBoard(ray.ray.origin, ray.ray.direction);
}
function updateScreenAim() {
  const show = game.mode === 'screen' && game.phase === 'play' && !!heldScreen && !renderer.xr.isPresenting;
  crosshair.visible = show;
  if (!show) return;
  const p = screenAim();
  if (!p) { crosshair.visible = false; return; }
  crosshair.position.copy(p).addScaledVector(boardNormal(), 0.01);
  crosshair.quaternion.copy(board.quaternion);
  heldScreen.lookAt(p); // el dardo agarrado apunta recto a la mira
  showPreview(heldScreen.getWorldPosition(new THREE.Vector3()), aimVelocity(heldScreen.getWorldPosition(new THREE.Vector3()), p, AIM_SPEED));
}
canvas.addEventListener('pointerdown', (e) => {
  if (renderer.xr.isPresenting || game.mode !== 'screen') return;
  audio(); setNDC(e);
  if (game.phase === 'over') { newGame(); return; }
  if (game.phase !== 'play' || game.busy || heldScreen) return;
  scene.updateMatrixWorld(); // posiciones al día aunque aún no se haya dibujado el cuadro
  ray.setFromCamera(pointerNDC, camera);
  const d = benchPick(ray.ray.origin.clone(), ray.ray.direction.clone(), null);
  if (!d) {
    if (performance.now() - lastHint > 1500 && benchDarts.length) {
      lastHint = performance.now();
      popText('Agarra un dardo de la mesa', '#ff9900', bench.localToWorld(new THREE.Vector3(0, 0.12, 0)), 0.8);
    }
    return;
  }
  takeFromBench(d);
  screenHand.add(d);            // el dardo queda entre el pulgar y el índice
  d.position.set(0, 0, 0);
  d.rotation.set(0, Math.PI, 0);
  heldScreen = d;
  drag = { samples: [{ x: e.clientX, y: e.clientY, t: performance.now(), ndc: pointerNDC.clone() }] };
  try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
});
canvas.addEventListener('pointermove', (e) => {
  if (game.mode !== 'screen') return;
  setNDC(e);
  if (drag) {
    const now = performance.now();
    drag.samples.push({ x: e.clientX, y: e.clientY, t: now, ndc: pointerNDC.clone() });
    while (drag.samples.length > 2 && now - drag.samples[1].t > 400) drag.samples.shift();
  }
});
function releaseScreen(e) {
  if (!drag || !heldScreen) return;
  if (e) setNDC(e);
  const now = performance.now();
  if (e) { drag.samples.push({ x: e.clientX, y: e.clientY, t: now, ndc: pointerNDC.clone() }); }
  // solo cuenta cómo se movía al SOLTAR: puedes jalarlo hacia atrás y luego aventarlo
  let s = drag.samples.filter((p) => now - p.t <= 120);
  if (s.length < 2) s = drag.samples.slice(-2);
  let up = 0;
  if (s.length >= 2) up = (s[0].y - s[s.length - 1].y) / Math.max(16, s[s.length - 1].t - s[0].t); // px/ms hacia arriba
  const target = screenAim();
  scene.attach(heldScreen);
  if (up < 0.08) { // lo soltó quieto o yendo hacia atrás: vuelve a la mesa
    returnToBench(heldScreen);
    heldScreen = null; drag = null;
    return;
  }
  const from = heldScreen.position.clone();
  launch(heldScreen, aimVelocity(from, target || from.clone().add(new THREE.Vector3(0, 0, -3)), AIM_SPEED), null);
  heldScreen = null; drag = null;
}
canvas.addEventListener('pointerup', releaseScreen);
canvas.addEventListener('pointercancel', releaseScreen);

/* ================= Modo RA / VR (WebXR) ================= */
let hitSource = null, xrType = null;
const ctrlModels = new XRControllerModelFactory(), handModels = new XRHandModelFactory();
const controllers = [0, 1].map((i) => {
  const c = renderer.xr.getController(i), grip = renderer.xr.getControllerGrip(i);
  // modelos de control y mano: solo en VR. En RA ya ves tus manos y controles reales.
  const ctrlModel = ctrlModels.createControllerModel(grip);
  grip.add(ctrlModel);
  const hand = renderer.xr.getHand(i);
  const handModel = handModels.createHandModel(hand, 'mesh');
  hand.add(handModel);
  scene.add(hand);
  c.userData = { index: i, grip, hand, ctrlModel, handModel, held: null, holdBy: null, hist: [], source: null, skipEnd: false, grabT: 1, grabFrom: new THREE.Vector3() };
  c.addEventListener('connected', (e) => { c.userData.source = e.data; });
  c.addEventListener('disconnected', () => {
    c.userData.source = null;
    if (c.userData.pending) { clearTimeout(c.userData.pending); c.userData.pending = null; }
    if (c.userData.held) { const d = c.userData.held; c.userData.held = null; returnToBench(d); }
  });
  c.addEventListener('selectstart', () => onPress(c, 'select'));
  c.addEventListener('selectend', () => scheduleRelease(c, 'select'));
  c.addEventListener('squeezestart', () => onPress(c, 'squeeze'));
  c.addEventListener('squeezeend', () => scheduleRelease(c, 'squeeze'));
  scene.add(c, grip);
  return c;
});
function showVirtualHands(on) {
  controllers.forEach((c) => { c.userData.ctrlModel.visible = on; c.userData.handModel.visible = on; });
}
// punto donde se sostiene el dardo: entre el pulgar y el índice (manos) o el control
const _ha = new THREE.Vector3(), _hb = new THREE.Vector3();
function holdPoint(c, out = new THREE.Vector3()) {
  const j = c.userData.hand.joints || {}, a = j['thumb-tip'], b = j['index-finger-tip'];
  if (a && b && a.visible && b.visible) return out.copy(a.getWorldPosition(_ha)).add(b.getWorldPosition(_hb)).multiplyScalar(0.5);
  if (c.userData.grip.visible) return c.userData.grip.getWorldPosition(out);
  return c.getWorldPosition(out);
}
// qué dardo agarrar: el más cercano a tu mano; si no, al que apuntas; si no, el siguiente de la mesa
function pickFor(c, forgiving) {
  const hp = holdPoint(c);
  let best = null, bd = 0.2;
  const w = new THREE.Vector3();
  for (const d of benchDarts) { const dist = d.getWorldPosition(w).distanceTo(hp); if (dist < bd) { bd = dist; best = d; } }
  if (best) return best;
  const origin = c.getWorldPosition(new THREE.Vector3()), dir = new THREE.Vector3(0, 0, -1).transformDirection(c.matrixWorld);
  best = benchPick(origin, dir, null);
  if (best || !forgiving) return best;
  // pellizcaste en el aire: el dardo más cercano vuela a tu mano
  bd = Infinity;
  for (const d of benchDarts) { const dist = d.getWorldPosition(w).distanceTo(hp); if (dist < bd) { bd = dist; best = d; } }
  return best;
}

// al seguir las manos, el pellizco a veces se corta por un instante: se espera un poco antes de soltar
function scheduleRelease(c, kind) {
  const u = c.userData;
  if (!u.held || u.holdBy !== kind) { onRelease(c, kind); return; }
  const tRel = performance.now();
  u.pending = setTimeout(() => { u.pending = null; onRelease(c, kind, tRel); }, 110);
}
function onPress(c, kind) {
  const u = c.userData;
  if (u.pending && u.held && u.holdBy === kind) { clearTimeout(u.pending); u.pending = null; return; } // era un parpadeo
  u.skipEnd = false;
  if (game.phase === 'place') {
    // cualquier pellizco / gatillo inicia (después de 0.8 s, para no contar el toque de "Entrar en RA")
    if (kind === 'select' && startBtn.visible && performance.now() - startBtn.userData.t0 > 800) { u.skipEnd = true; confirmPlacement(); }
    return;
  }
  if (kind === 'select' && restartBtn.visible && rayHits(c, restartBtn.userData.face)) { u.skipEnd = true; restartGame(); return; }
  if (game.phase === 'over') { if (kind === 'select') { newGame(); u.skipEnd = true; } return; }
  if (game.phase !== 'play' || u.held) return;
  scene.updateMatrixWorld();
  const d = game.busy ? null : pickFor(c, kind === 'select');
  if (!d) {
    // botón lateral lejos de los dardos = volver a acomodar todo (aparece otra vez COMENZAR)
    if (kind === 'squeeze' && xrType === 'immersive-ar' && !game.busy && !flying.length) beginPlacing(true);
    else buzz(u.source, 0.15, 30);
    return;
  }
  const from = d.getWorldPosition(new THREE.Vector3());
  takeFromBench(d);
  scene.attach(d);         // el dardo sigue a tus dedos (no se pega a un modelo de mano)
  d.position.copy(from);
  u.held = d; u.holdBy = kind; u.hist = []; u.armed = false; u.lastHp = null;
  u.grabT = 0; u.grabFrom.copy(from); // animación corta: el dardo llega a tus dedos
  buzz(u.source, 0.5, 40);
}
function onRelease(c, kind, tRel) {
  const u = c.userData;
  if (kind === 'select' && u.skipEnd) { u.skipEnd = false; return; }
  if (!u.held || u.holdBy !== kind) return;
  const dart = u.held;
  u.held = null;
  // la velocidad cuenta hasta el momento en que soltaste (no los 110 ms de espera)
  const hist = tRel ? u.hist.filter((h) => h.t <= tRel) : u.hist;
  const v = releaseVelocity(hist);
  if (v) {
    // lanzamiento real con el brazo
    launch(dart, aimAssist(dart.position, throwSpeed(v)), u.source);
  } else {
    // soltó quieto: el dardo vuelve a la mesa
    returnToBench(dart);
  }
}
// velocidad de la mano al soltar: la más rápida de los últimos ~200 ms, en la dirección que sea.
// velocidad final del tiro: amplificada, con un mínimo para que llegue y un máximo
function throwSpeed(v) {
  v = v.clone().multiplyScalar(THROW_BOOST);
  if (v.length() < MIN_THROW) v.setLength(MIN_THROW);
  if (v.length() > 20) v.setLength(20);
  return v;
}
function releaseVelocity(hist) {
  if (hist.length < 3) return null;
  let last = hist.length - 1;
  const tRel = hist[last].t;
  while (last > 2 && tRel - hist[last].t < 25) last--; // ignora el instante de soltar
  const tEnd = hist[last].t;
  let best = null;
  for (let j = last; j > 0 && tEnd - hist[j].t <= 300; j--) {
    let i = j - 1;
    while (i > 0 && hist[j].t - hist[i].t < 35) i--;
    const dt = (hist[j].t - hist[i].t) / 1000;
    if (dt < 0.012) continue;
    const v = hist[j].p.clone().sub(hist[i].p).divideScalar(dt);
    if (!best || v.lengthSq() > best.lengthSq()) best = v;
  }
  // el dardo sale hacia donde lo avientes (cualquier dirección); solo si la mano casi no se movía vuelve a la mesa
  return best && best.length() > MIN_HAND_SPEED ? best : null;
}
// ayuda: si el tiro va cerca de la diana, lo acerca un 35% al centro para que vaya hacia donde apuntas
function aimAssist(from, v) {
  board.updateMatrixWorld(true);
  const p = from.clone(), vel = v.clone(), step = 1 / 240, b = new THREE.Vector3();
  for (let t = 0; t < 2; t += step) {
    const la = board.worldToLocal(p.clone());
    p.addScaledVector(vel, step);
    p.y -= 0.5 * G * step * step;
    vel.y -= G * step;
    const lb = board.worldToLocal(b.copy(p));
    if (la.z > 0 && lb.z <= 0) {
      const k = la.z / (la.z - lb.z), x = la.x + (lb.x - la.x) * k, y = la.y + (lb.y - la.y) * k;
      if (Math.hypot(x, y) > 1.6) return v;
      const tt = t + step * k, target = boardPoint(x * 0.5, y * 0.5, 0);
      const nv = target.sub(from).divideScalar(tt);
      nv.y += 0.5 * G * tt;
      return nv;
    }
  }
  return v;
}
const _aimTmp = new THREE.Vector3(), _hp = new THREE.Vector3();
// para medir la velocidad del brazo: muñeca / control. Las puntas de los dedos se mueven
// al abrir el pellizco y eso desviaba el tiro.
function stablePoint(c) {
  const out = new THREE.Vector3();
  if (c.userData.grip.visible) return c.userData.grip.getWorldPosition(out);
  const w = c.userData.hand.joints && c.userData.hand.joints['wrist'];
  if (w && w.visible) return w.getWorldPosition(out);
  return holdPoint(c, out);
}
// hacia dónde apunta el dardo en la mano: de la muñeca al pellizco (mano) o el frente del control
const _holdQ = new THREE.Quaternion(), _hd = new THREE.Vector3(), _hw = new THREE.Vector3(), _hk = new THREE.Vector3();
function holdDir(c, out) {
  const j = c.userData.hand.joints || {}, w = j['wrist'], a = j['thumb-tip'], b = j['index-finger-tip'];
  if (w && a && b && w.visible && a.visible && b.visible) {
    out.copy(a.getWorldPosition(_hk)).add(b.getWorldPosition(_hw)).multiplyScalar(0.5).sub(w.getWorldPosition(_hw));
    if (out.lengthSq() > 1e-4) return out.normalize();
  }
  const src = c.userData.grip.visible ? c : null;
  if (src) return out.set(0, 0, -1).transformDirection(src.matrixWorld);
  return out.copy(board.getWorldPosition(_hw)).sub(c.userData.held ? c.userData.held.position : _hw).normalize();   // sin datos de la mano: hacia la diana
}
let _lastTrack = 0;
function trackHeld(now) {
  const dt = Math.min(0.05, (now - (_lastTrack || now)) / 1000);
  _lastTrack = now;
  for (const c of controllers) {
    const u = c.userData;
    if (!u.held) continue;
    holdPoint(c, _hp);
    // si el rastreo de la mano falla un instante (posición rara o en el origen) el dardo se queda donde estaba, no desaparece
    if (!Number.isFinite(_hp.x + _hp.y + _hp.z) || _hp.lengthSq() < 1e-6) { if (u.lastHp) _hp.copy(u.lastHp); else continue; }
    else (u.lastHp || (u.lastHp = new THREE.Vector3())).copy(_hp);
    u.held.traverse((o) => { o.frustumCulled = false; });
    u.held.visible = true;
    const sp = stablePoint(c);
    if (Number.isFinite(sp.x + sp.y + sp.z) && sp.lengthSq() > 1e-6) u.hist.push({ t: now, p: sp });
    if (u.hist.length > 40) u.hist.shift();
    if (u.grabT < 1) {
      u.grabT = Math.min(1, u.grabT + dt / 0.06);
      const k = 1 - Math.pow(1 - u.grabT, 3);
      u.held.position.lerpVectors(u.grabFrom, _hp, k);
    } else u.held.position.copy(_hp);
    // el dardo se acomoda en la mano según su ángulo: la punta sigue hacia donde apuntan tus dedos / el control
    _holdQ.copy(u.held.quaternion);
    holdDir(c, _hd);
    // el dardo va de lado (casi horizontal) listo para aventarse: nunca apuntando al techo ni al piso
    {
      let hx = _hd.x, hz = _hd.z, hl = Math.hypot(hx, hz);
      if (hl < 0.25) { board.getWorldPosition(_hw); hx = _hw.x - u.held.position.x; hz = _hw.z - u.held.position.z; hl = Math.hypot(hx, hz) || 1; }
      const pitch = Math.max(-0.2, Math.min(0.25, Math.asin(Math.max(-1, Math.min(1, _hd.y))) * 0.3));
      _hd.set(hx / hl * Math.cos(pitch), Math.sin(pitch), hz / hl * Math.cos(pitch));
    }
    u.held.lookAt(_aimTmp.copy(u.held.position).add(_hd));
    if (u.grabT >= 1) u.held.quaternion.copy(_holdQ.slerp(u.held.quaternion, Math.min(1, dt * 18)));   // suavizado: sin temblor
    // los dedos quedan sobre el barril: la punta sale hacia adelante y las aletas quedan atrás de la mano
    _hd.set(0, 0, 1).applyQuaternion(u.held.quaternion);
    u.held.position.addScaledVector(_hd, -GRIP_Z * DART_SCALE);
    const v = releaseVelocity(u.hist);
    if (v && !u.armed) { buzz(u.source, 0.25, 20); sfx.ready(); }   // toque corto: ya llevas impulso, si sueltas sale
    u.armed = !!v;
    if (v) showPreview(u.held.position, aimAssist(u.held.position, throwSpeed(v)));
  }
}

/* ---------- Botón COMENZAR (RA): todo se acomoda según dónde estás parado ---------- */
const startBtn = new THREE.Group();
{
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 400;
  const x = c.getContext('2d');
  roundRect(x, 12, 12, 1000, 376, 70);
  x.fillStyle = '#ec7211'; x.shadowColor = '#ff9900'; x.shadowBlur = 30; x.fill(); x.shadowBlur = 0;
  x.lineWidth = 10; x.strokeStyle = '#ffd08a'; x.stroke();
  x.fillStyle = '#ffffff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = '900 150px ' + FONT; x.fillText('▶ COMENZAR', 512, 170);
  x.font = '700 50px ' + FONT; x.fillText('Tócalo con el dedo o pellízcalo', 512, 305);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.14), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
  face.renderOrder = 15;
  startBtn.add(face);
  startBtn.userData.face = face;
}
startBtn.visible = false;
scene.add(startBtn);
let floorKnown = false, startHover = 0, startPressed = false;
const _f = new THREE.Vector3(), _cq = new THREE.Quaternion();
function camForward() {
  _f.set(0, 0, -1).applyQuaternion(camera.getWorldQuaternion(_cq));
  _f.y = 0;
  if (_f.lengthSq() < 1e-4) _f.set(0, 0, -1);
  return _f.normalize().clone();
}
function beginPlacing(resume) {
  game.resume = resume ? game.phase : null;
  game.phase = 'place';
  startPressed = false;
  board.visible = false; bench.visible = false;
  startBtn.visible = true;
  startBtn.userData.placed = false; // se coloca cuando ya se conoce tu posición (después de unos cuadros)
  startBtn.userData.frames = 0; startBtn.userData.t0 = performance.now();
  startBtn.visible = false;
  hudMsg('Toca COMENZAR o pellizca');
}
// lo pone frente a ti, a la altura del pecho, al alcance de la mano
const _goal = new THREE.Vector3();
function placeStartButton(snap) {
  const cam = camera.getWorldPosition(new THREE.Vector3()), fwd = camForward();
  _goal.copy(cam).addScaledVector(fwd, 0.5); _goal.y = cam.y - 0.22;
  // se queda quieto si ya está frente a ti; si te volteas o te mueves, te alcanza suavemente
  if (snap || startBtn.position.distanceTo(_goal) > 0.3) startBtn.position.lerp(_goal, snap ? 1 : 0.06);
  startBtn.lookAt(cam.x, startBtn.position.y, cam.z);
  startBtn.userData.placed = true;
}
// diana a 2.37 m enfrente (distancia oficial) y la mesa a tu derecha, a la altura de la cintura
function placeAll() {
  const cam = camera.getWorldPosition(new THREE.Vector3()), fwd = camForward();
  const right = new THREE.Vector3().crossVectors(fwd, _up).normalize();
  const by = floorKnown ? 1.73 : cam.y + 0.05;
  board.position.copy(cam).addScaledVector(fwd, 2.37); board.position.y = by;
  board.lookAt(cam.x, by, cam.z);
  // mesa al alcance del brazo, a tu derecha y a la altura de la cintura (sin pegarse al cuerpo)
  bench.position.copy(cam).addScaledVector(fwd, 0.68).addScaledVector(right, 0.24);
  bench.position.y = Math.max(0.8, Math.min(1.05, cam.y - 0.62));
  bench.lookAt(board.position.x, bench.position.y, board.position.z);
  board.visible = true; bench.visible = true;
}
function confirmPlacement() {
  if (startPressed) return;
  startPressed = true;
  sfx.round();
  burst(startBtn.getWorldPosition(new THREE.Vector3()), ORANGE, 60, 0.8);
  startBtn.visible = false;
  placeAll();
  burst(board.getWorldPosition(new THREE.Vector3()), ORANGE, 60, 1.2);
  if (game.resume) { game.phase = game.resume; game.resume = null; hudMsg(game.phase === 'over' ? 'Pellizca para jugar otra vez' : defaultMsg()); }
  else newGame();
}
/* ---------- Reiniciar ---------- */
let lastRestart = performance.now() + 1500; // no se activa en los primeros 1.5 s de la partida
function restartGame() {
  const now = performance.now();
  if (now - lastRestart < 2500 || game.phase === 'place' || game.phase === 'menu') return;
  lastRestart = now;
  clearFlying();
  controllers.forEach((c) => {
    if (c.userData.pending) { clearTimeout(c.userData.pending); c.userData.pending = null; }
    const d = c.userData.held; if (d) { d.parent && d.parent.remove(d); c.userData.held = null; }
  });
  if (heldScreen) { heldScreen.parent && heldScreen.parent.remove(heldScreen); heldScreen = null; drag = null; }
  newGame();
  sfx.round();
  const at = boardPoint(0, 0, 0.12);
  popText('¡REINICIADO!', '#ffffff', at, 1.4);
  burst(at, ORANGE, 60, 1.2);
}
// botón REINICIAR en la orilla izquierda de la mesa (en los lentes se toca con el dedo o se pellizca)
const restartBtn = new THREE.Group();
{
  const c = document.createElement('canvas');
  c.width = 512; c.height = 200;
  const x = c.getContext('2d');
  roundRect(x, 8, 8, 496, 184, 40);
  x.fillStyle = 'rgba(35,47,62,.95)'; x.fill();
  x.lineWidth = 8; x.strokeStyle = '#ff9900'; x.stroke();
  x.fillStyle = '#ffffff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = '900 78px ' + FONT; x.fillText('↻ REINICIAR', 256, 104);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.0586), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
  restartBtn.add(face);
  restartBtn.userData.face = face;
  restartBtn.position.set(0.3, 0.09, -0.22);   // del lado izquierdo, hacia ti
  restartBtn.rotation.set(-0.35, Math.PI - 0.5, 0, 'YXZ');
  restartBtn.visible = false;                  // solo en los lentes
  bench.add(restartBtn);
}
let restartHover = 0;
function rayHits(c, mesh) {
  const o = c.getWorldPosition(new THREE.Vector3()), dir = new THREE.Vector3(0, 0, -1).transformDirection(c.matrixWorld);
  ray.set(o, dir);
  return ray.intersectObject(mesh, false).length > 0;
}

// ¿el rayo del control / mano apunta al botón?
function rayHitsStart(c) {
  const o = c.getWorldPosition(new THREE.Vector3()), dir = new THREE.Vector3(0, 0, -1).transformDirection(c.matrixWorld);
  ray.set(o, dir);
  return ray.intersectObject(startBtn.userData.face, false).length > 0;
}
// ¿un dedo (o el control) tocó el botón?
const _tip = new THREE.Vector3(), _loc = new THREE.Vector3();
function pokesStart(i, c, target = startBtn, hw = 0.2, hh = 0.09, useGrip = true) {
  const pts = [];
  const hand = renderer.xr.getHand(i);
  const tip = hand && hand.joints && hand.joints['index-finger-tip'];
  if (tip && tip.visible) pts.push(tip.getWorldPosition(new THREE.Vector3()));
  if (useGrip && c.userData.grip.visible) pts.push(c.userData.grip.getWorldPosition(new THREE.Vector3()));
  for (const p of pts) {
    _loc.copy(p); target.worldToLocal(_loc);
    if (Math.abs(_loc.x) < hw && Math.abs(_loc.y) < hh && Math.abs(_loc.z) < 0.04) return true;
  }
  return false;
}
function xrUpdate() {
  if (game.phase === 'place') {
    // los primeros cuadros la cámara aún no tiene tu posición real: se espera a tenerla
    if (!startBtn.userData.placed) {
      if (++startBtn.userData.frames < 4) return;
      placeStartButton(true);
    } else placeStartButton(false);
    startBtn.visible = true;
    let hover = false;
    controllers.forEach((c, i) => {
      if (rayHitsStart(c)) hover = true;
      if (pokesStart(i, c)) confirmPlacement();
    });
    // si en 20 s nadie lo toca, se ofrece iniciar con cualquier pellizco (ver onPress)
    startHover += ((hover ? 1 : 0) - startHover) * 0.2;
    const s = 1 + startHover * 0.08 + Math.sin(performance.now() / 300) * 0.015;
    startBtn.scale.setScalar(s);
  }
  // botón REINICIAR de la mesa
  restartBtn.visible = game.phase === 'play' || game.phase === 'over';
  if (restartBtn.visible) {
    let hover = false;
    controllers.forEach((c, i) => {
      if (!c.userData.held && rayHits(c, restartBtn.userData.face)) hover = true;
      if (!c.userData.held && pokesStart(i, c, restartBtn, 0.07, 0.03, false)) restartGame();
    });
    restartHover += ((hover ? 1 : 0) - restartHover) * 0.2;
    restartBtn.scale.setScalar(1 + restartHover * 0.12);
  }
}
// en RA la mesa se ve semitransparente: así ves tus manos reales a través de ella
function setTableSeeThrough(on) {
  tableProc.traverse((o) => {
    if (o.isMesh && o.material !== neonMat) {
      o.material.transparent = on; o.material.opacity = on ? 0.45 : 1; o.material.depthWrite = !on;
      o.material.needsUpdate = true;
    }
  });
}

const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _cam = new THREE.Vector3();
function xrPlace(frame) {
  const ref = renderer.xr.getReferenceSpace();
  camera.getWorldPosition(_cam);
  let target = null, normal = null;
  if (hitSource) {
    const r = frame.getHitTestResults(hitSource);
    const pose = r.length ? r[0].getPose(ref) : null;
    if (pose) {
      _m.fromArray(pose.transform.matrix).decompose(_p, _q, _s);
      target = _p.clone(); normal = new THREE.Vector3(0, 1, 0).applyQuaternion(_q);
    }
  }
  const goal = new THREE.Vector3();
  let look;
  if (target && Math.abs(normal.y) < 0.5) {
    // pared: la diana se pega a la pared
    goal.copy(target).addScaledVector(normal, 0.06);
    look = goal.clone().add(normal);
  } else {
    // piso o sin superficie: enfrente, a la altura de los ojos, mirando hacia ti
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()));
    fwd.y = 0;
    if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, -1);
    fwd.normalize();
    if (target) {
      goal.set(target.x, _cam.y, target.z);
      const flat = new THREE.Vector3(goal.x - _cam.x, 0, goal.z - _cam.z);
      if (flat.length() < 1.2) goal.set(_cam.x, _cam.y, _cam.z).addScaledVector(fwd, 1.6);
    } else goal.copy(_cam).addScaledVector(fwd, 2);
    look = new THREE.Vector3(_cam.x, goal.y, _cam.z);
  }
  board.position.lerp(goal, 0.25);
  const q0 = board.quaternion.clone();
  board.lookAt(look);
  board.quaternion.copy(q0.slerp(board.quaternion, 0.25));
}

async function startXR(type) {
  audio(); speak('bienvenido', true);
  const overlay = $('overlay');
  let session;
  try {
    session = await navigator.xr.requestSession(type, {
      optionalFeatures: ['local-floor', 'hit-test', 'hand-tracking', 'dom-overlay'],
      domOverlay: { root: overlay },
    });
  } catch (e) {
    $('arStatus').textContent = 'No se pudo iniciar: ' + e.message;
    return;
  }
  let ref = 'local-floor';
  try { await session.requestReferenceSpace('local-floor'); } catch (e) { ref = 'local'; }
  renderer.xr.setReferenceSpaceType(ref);
  await renderer.xr.setSession(session);
  xrType = type;
  game.mode = 'xr';
  $('menu').hidden = true;
  overlay.classList.add('on');
  session.addEventListener('end', onSessionEnd);
  const floorY = ref === 'local' ? -1.6 : 0; // en 'local' el 0 es la cabeza
  if (type === 'immersive-ar') {
    scene.background = null; scene.fog = null; arcade.visible = false;
    hitSource = null;
    session.requestReferenceSpace('viewer')
      .then((vs) => session.requestHitTestSource({ space: vs }))
      .then((s) => { hitSource = s; })
      .catch(() => {});
    floorKnown = ref === 'local-floor';
    setTableSeeThrough(true);
    showVirtualHands(false);
    beginPlacing(false);
  } else {
    scene.background = SCREEN_BG; scene.fog = new THREE.Fog(0x0f1823, 5, 14);
    arcade.visible = true; arcade.position.set(0, floorY, 0.1);
    board.position.set(0, floorY + 1.73, -2.27);
    board.rotation.set(0, 0, 0);
    bench.position.set(0.3, floorY + 0.95, -0.45);
    bench.lookAt(0.3, floorY + 0.95, -2.27);
    showVirtualHands(true);
    newGame();
  }
}
function onSessionEnd() {
  if (hitSource) { try { hitSource.cancel(); } catch (e) {} }
  hitSource = null; xrType = null;
  controllers.forEach((c) => { const d = c.userData.held; if (d) { d.parent && d.parent.remove(d); c.userData.held = null; } });
  startBtn.visible = false; restartBtn.visible = false; board.visible = true; bench.visible = true;
  setTableSeeThrough(false);
  showMenu();
}

/* ================= Menú ================= */
function showMenu() {
  clearFlying(); clearStuck();
  if (heldScreen) { heldScreen.parent && heldScreen.parent.remove(heldScreen); heldScreen = null; drag = null; }
  game.mode = 'screen'; game.phase = 'menu'; game.launched = 0;
  setupScreen();
  refillBench();
  $('menu').hidden = false;
  $('overlay').classList.remove('on');
  $('best').textContent = game.best ? 'Mejor puntuación: ' + game.best : '';
  renderTop();
  hudMsg('¡Bienvenido!');
}
function startScreen() {
  audio(); speak('bienvenido', true);
  game.mode = 'screen';
  setupScreen();
  $('menu').hidden = true;
  $('overlay').classList.add('on');
  newGame();
}
async function initMenu() {
  const st = $('arStatus'), bAR = $('btnAR'), bVR = $('btnVR');
  bAR.onclick = () => startXR('immersive-ar');
  bVR.onclick = () => startXR('immersive-vr');
  $('btnScreen').onclick = startScreen;
  $('btnExit').onclick = () => { const s = renderer.xr.getSession(); if (s) s.end(); else showMenu(); };
  $('btnRestart').onclick = () => { audio(); restartGame(); };
  $('btnMute').onclick = () => setMuted(!muted);
  $('btnMute').addEventListener('beforexrselect', (e) => e.preventDefault());
  setMuted(muted);
  // atajos de teclado (modo pantalla): R reiniciar, M silenciar, Esc salir al menú, Enter/Espacio jugar
  addEventListener('keydown', (e) => {
    if (e.repeat || renderer.xr.isPresenting) return;
    const k = e.key.toLowerCase();
    if (k === 'm') setMuted(!muted);
    else if (game.phase === 'menu') { if (k === 'enter' || k === ' ') { e.preventDefault(); startScreen(); } }
    else if (k === 'r') { audio(); if (game.phase === 'over') newGame(); else restartGame(); }
    else if (k === 'escape') showMenu();
  });
  $('btnRestart').addEventListener('beforexrselect', (e) => e.preventDefault());
  // en celulares con RA: tocar el botón no debe lanzar un dardo
  $('btnExit').addEventListener('beforexrselect', (e) => e.preventDefault());
  if (!window.isSecureContext) {
    bAR.disabled = true;
    st.textContent = 'La RA necesita abrir la página con https:// (o localhost).';
    return;
  }
  if (!navigator.xr) {
    bAR.disabled = true;
    st.textContent = 'Este navegador no tiene WebXR. Ábrelo en el navegador de tus lentes o en Chrome de Android. Puedes jugar en pantalla.';
    return;
  }
  let ar = false, vr = false;
  try { ar = await navigator.xr.isSessionSupported('immersive-ar'); } catch (e) {}
  try { vr = await navigator.xr.isSessionSupported('immersive-vr'); } catch (e) {}
  bAR.disabled = !ar;
  bVR.hidden = ar || !vr;
  st.textContent = ar ? 'Realidad aumentada lista ✓'
    : vr ? 'Este visor no tiene RA, pero puedes jugar en modo VR.'
      : 'Este dispositivo no soporta RA. Puedes jugar en pantalla.';
}

function onResize() {
  if (renderer.xr.isPresenting) return;
  camera.aspect = innerWidth / innerHeight;
  camera.fov = camera.aspect < 1 ? 82 : 68;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
}
addEventListener('resize', onResize);

/* ================= Bucle principal ================= */
/* ---------- Protección contra errores y atascos ---------- */
let errCount = 0;
function reportError(where, e) {
  errCount++;
  console.error('[Dardos] ' + where, e);
  const box = $('err');
  if (box && errCount <= 3) { box.textContent = 'Error en ' + where + ': ' + (e && e.message || e); box.style.display = 'block'; setTimeout(() => { box.style.display = 'none'; }, 6000); }
}
function safe(name, fn) { try { fn(); } catch (e) { reportError(name, e); } }
// si la partida se queda esperando algo que ya no va a pasar, la destraba
let idleSince = 0, busySince = 0;
function anyHeld() { return !!heldScreen || controllers.some((c) => c.userData.held); }
function watchdog(now) {
  if (game.phase !== 'play') { idleSince = busySince = 0; return; }
  // 1) tiros contados que nunca se resolvieron (nada volando ni en la mano)
  if (game.launched > game.resolved && !flying.length && !anyHeld()) {
    if (!idleSince) idleSince = now;
    if (now - idleSince > 2500) {
      idleSince = 0;
      const n = game.launched - game.resolved;
      for (let i = 0; i < n; i++) resolveDart({ pts: 0, kind: 'miss', label: '¡FALLASTE!' }, boardPoint(0, -BOARD_R * 1.2, 0.05), null);
    }
  } else idleSince = 0;
  // 2) fin de ronda que no avanzó
  if (game.busy) {
    if (!busySince) busySince = now;
    if (now - busySince > 5000) { busySince = 0; endRound(); }
  } else busySince = 0;
}
let last = performance.now();
renderer.setAnimationLoop(() => {
  const now = performance.now(), dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  if (renderer.xr.isPresenting) safe('lentes', xrUpdate);
  safe('manos', () => trackHeld(now));
  safe('mesa', () => updateBench(dt, now));
  safe('vuelo', () => updateFlying(dt));
  safe('efectos', () => updateFx(dt, now));
  safe('mano', () => updateScreenHand(dt));
  safe('mira', updateScreenAim);
  safe('reloj', () => watchdog(now));
  if (!previewUsed) { preview.visible = false; previewHit.visible = false; }
  previewUsed = false;
  safe('dibujo', () => renderer.render(scene, camera));
});
addEventListener('error', (e) => reportError('página', e.error || e.message));
addEventListener('unhandledrejection', (e) => reportError('carga', e.reason));

setupScreen();
refillBench();
drawHUD();
$('best').textContent = game.best ? 'Mejor puntuación: ' + game.best : '';
renderTop();
initMenu();


/* ================= Modelos 3D propios (carpeta modelos/) =================
   Pon los .glb en modelos/ y escribe su nombre en modelos/modelos.json.
   Si un archivo no existe, el juego usa los modelos hechos por código. */
const gltf = new GLTFLoader();
function loadGLB(file) {
  return new Promise((res, rej) => gltf.load('modelos/' + file, (g) => res(g.scene), undefined, rej));
}
function prepModel(m) {
  m.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
  return m;
}
// el dardo: su lado más largo se alinea con +Z, se centra y se escala al largo indicado
function prepDart(m, c) {
  prepModel(m);
  const pivot = new THREE.Group(), outer = new THREE.Group();
  pivot.add(m); outer.add(pivot);
  const size = new THREE.Box3().setFromObject(m).getSize(new THREE.Vector3());
  if (c.giro) pivot.rotation.set(...c.giro.map(THREE.MathUtils.degToRad));
  else if (size.x >= size.y && size.x >= size.z) pivot.rotation.y = -Math.PI / 2;
  else if (size.y >= size.x && size.y >= size.z) pivot.rotation.x = Math.PI / 2;
  outer.updateMatrixWorld(true);
  let box = new THREE.Box3().setFromObject(pivot);
  const len = box.getSize(new THREE.Vector3()).z || 1;
  pivot.scale.setScalar((c.largo || 0.16) / len);
  outer.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(pivot);
  pivot.position.sub(box.getCenter(new THREE.Vector3()));
  if (c.invertir) outer.rotation.y = Math.PI;
  const g = new THREE.Group();
  g.add(outer);
  return g;
}
// la mesa: se escala a su altura y la superficie queda en y = 0
function prepTable(m, c) {
  prepModel(m);
  const pivot = new THREE.Group();
  pivot.add(m);
  if (c.giro) pivot.rotation.set(...c.giro.map(THREE.MathUtils.degToRad));
  let box = new THREE.Box3().setFromObject(pivot);
  pivot.scale.setScalar((c.alto || 1.05) / (box.getSize(new THREE.Vector3()).y || 1));
  pivot.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(pivot);
  const ctr = box.getCenter(new THREE.Vector3());
  pivot.position.set(-ctr.x, -box.max.y + (c.superficie || 0), -ctr.z);
  return pivot;
}
// objetos de decoración: se escalan a su altura y se apoyan en el piso
function prepProp(m, c) {
  const pivot = prepTable(m, { alto: c.alto || 1, giro: c.giro });
  const g = new THREE.Group();
  g.add(pivot);
  pivot.position.y += c.alto || 1; // de "superficie en 0" a "apoyado en el piso"
  const [x = 0, y = 0, z = 0] = c.posicion || [];
  g.position.set(x, y, z);
  g.rotation.y = THREE.MathUtils.degToRad(c.rotY || 0);
  return g;
}
async function loadCustomModels() {
  let cfg;
  try {
    const r = await fetch('modelos/modelos.json', { cache: 'no-cache' });
    if (!r.ok) return;
    cfg = await r.json();
  } catch (e) { return; }
  if (cfg.dardo && cfg.dardo.archivo) {
    try { customModels.dart = prepDart(await loadGLB(cfg.dardo.archivo), cfg.dardo); refillBench(); }
    catch (e) { console.warn('No se pudo cargar el dardo', e); }
  }
  if (cfg.mesa && cfg.mesa.archivo) {
    try {
      const t = prepTable(await loadGLB(cfg.mesa.archivo), cfg.mesa);
      tableProc.visible = false;
      bench.add(t);
      dartRestY = 0.016 + (cfg.mesa.alturaDardos || 0);
      refillBench();
    } catch (e) { console.warn('No se pudo cargar la mesa', e); }
  }
  for (const a of cfg.ambiente || []) {
    if (!a.archivo) continue;
    try { arcade.add(prepProp(await loadGLB(a.archivo), a)); }
    catch (e) { console.warn('No se pudo cargar ' + a.archivo, e); }
  }
}
loadCustomModels();

// para pruebas desde la consola
window.__dardos = { returnToBench, watchdog, resolveDart, confirmPlacement, beginPlacing, startBtn, game, flying, board, scoreAt, bench, benchDarts, camera, screenHand, crosshair, get drag() { return drag; }, screenAim, releaseVelocity, throwSpeed, aimAssist, simulatePath };
