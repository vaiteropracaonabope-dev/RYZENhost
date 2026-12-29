'use strict';
// SkyArena Online | Node 18+ | npm install | node server.js
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { WebSocketServer, WebSocket } = require('ws');
require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true });
const PORT = Number(process.env.PORT || 3000);
const LIMIT = Math.min(1000, Math.max(2, Math.floor(Number(process.env.MAX_PLAYERS) || 160)));
const HZ = 20,
  DT = 1 / HZ,
  RADIUS = 920,
  FLOOR = 82,
  CEILING = 440;
const types = [
  { name: 'Teco-teco', kind: 'Monomotor', max: 66, turn: 1.12, hp: 100, price: 0 },
  { name: 'Jato Acrobático', kind: 'Asa delta', max: 89, turn: 1.43, hp: 115, price: 300 },
  { name: 'Caça Supersônico', kind: 'Biturbina', max: 115, turn: 1.23, hp: 155, price: 700 },
];
// Servir apenas assets públicos conhecidos. Sem servidor HTTP separado.
const routes = new Map([
  ['/', 'index.html'],
  ['/index.html', 'index.html'],
  ['/graphics.js', 'graphics.js'],
  ['/world-flight.html','world-flight.html'],
  ['/world-flight.js','world-flight.js'],
  ['/world-policy.mjs','world-policy.mjs'],
  ['/traffic-view.mjs','traffic-view.mjs'],
]);
for (let i = 1; i <= 3; i++) routes.set('/models/aviao_' + i + '.glb', 'models/aviao_' + i + '.glb');
for(const name of ['narrow','wide','turbo','a320','b738','a350','b789','a388','b748','crj9','at76'])routes.set('/models/traffic_'+name+'.glb','models/traffic_'+name+'.glb');
for (const f of [
  'three.module.min.js',
  'objects/Sky.js',
  'objects/Water.js',
  'postprocessing/EffectComposer.js',
  'postprocessing/RenderPass.js',
  'postprocessing/UnrealBloomPass.js',
  'postprocessing/OutputPass.js',
  'postprocessing/Pass.js',
  'postprocessing/ShaderPass.js',
  'postprocessing/MaskPass.js',
  'shaders/CopyShader.js',
  'shaders/LuminosityHighPassShader.js',
  'shaders/OutputShader.js',
  'three.core.min.js',
  'loaders/GLTFLoader.js',
  'utils/BufferGeometryUtils.js',
  'exo-2-latin-900-italic.woff2',
  'exo-2-latin-800-italic.woff2',
  'exo-2-latin-700-normal.woff2',
])
  routes.set('/vendor/' + f, 'vendor/' + f);
for (const f of ['regiao.json', 'altitude.bin', 'guanabara.jpg', 'earth-global.jpg']) routes.set('/world/' + f, 'world/' + f);
// Registra apenas arquivos distribuídos do motor do globo (sem aceitar caminhos arbitrários).
function registerCesium(dir='vendor/cesium') {
  for (const item of fs.readdirSync(path.join(__dirname,dir),{withFileTypes:true})){
    const f=dir+'/'+item.name;
    if(item.isDirectory())registerCesium(f);
    else if(item.isFile() && !item.name.startsWith('.') && !item.name.endsWith('.md'))routes.set('/'+f,f);
  }
}
if(fs.existsSync(path.join(__dirname,'vendor/cesium')))registerCesium();
const mime = {
  png:'image/png', svg:'image/svg+xml', css:'text/css', wasm:'application/wasm', mjs:'application/javascript', webp:'image/webp',
  gif:'image/gif', jpeg:'image/jpeg', ktx2:'application/octet-stream', gltf:'model/gltf+json', xml:'application/xml',
  jpg: 'image/jpeg',
  json: 'application/json',
  bin: 'application/octet-stream',
  html: 'text/html; charset=utf-8',
  js: 'application/javascript',
  glb: 'model/gltf-binary',
  woff2: 'font/woff2',
};
const worldData = require('./world-data.cjs');
const airTraffic = require('./traffic-data.cjs');
const server = http.createServer((req, res) => {
  if(req.url === '/healthz' && req.method === 'GET') return res.writeHead(200, {'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify({ok:true,storage:db?'postgres':'memory'}));
  if(req.url.split('?')[0]==='/api/world/traffic')return void airTraffic.handler(req,res);
  if(req.url.startsWith('/api/world/')) return void worldData.handler(req,res);
  const file = routes.get(req.url.split('?')[0]);
  if (!file || !['GET', 'HEAD'].includes(req.method)) return res.writeHead(404).end();
  fs.readFile(path.join(__dirname, file), (err, body) => {
    if (err) {
      // O ZIP inclui vendor/. Alternativa para a cópia manual dos dois fontes.
      if (file.startsWith('vendor/')) {
        const f = file.slice(7);
        const lib = f.endsWith('woff2')
          ? '@fontsource/exo-2@5/files/'
          : 'three@0.180.0/' + (f.startsWith('three.') ? 'build/' : 'examples/jsm/');
        return res.writeHead(302, { Location: 'https://cdn.jsdelivr.net/npm/' + lib + f }).end();
      }
      return res.writeHead(404).end();
    }
    res.writeHead(200, {
      'Content-Type': mime[file.split('.').pop()] || 'application/octet-stream',
      'Cache-Control': file.endsWith('html') ? 'no-cache' : 'public, max-age=3600',
    });
    res.end(body);
  });
});
const wss = new WebSocketServer({
  server,
  path: '/ws',
  perMessageDeflate: false,
  maxPayload: 512,
  verifyClient: ({ origin, req }) =>
    !origin || origin === 'http://' + req.headers.host || origin === 'https://' + req.headers.host,
});
const clients = new Set(),
  aircraft = new Map(),
  profiles = new Map();
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const TAU = 2 * Math.PI,
  rand = n => Math.random() * n;
let tick = 0,
  serial = 0;
function nextId() {
  do {
    serial = (serial % 64000) + 1;
  } while ([...clients].some(c => c.id === serial));
  return serial;
}
// O servidor é a única parte que recebe DATABASE_URL. Nenhuma credencial chega ao navegador.
const db = process.env.DATABASE_URL
  ? new (require('pg').Pool)({
      connectionString: process.env.DATABASE_URL,
      max: 8,
      connectionTimeoutMillis: 6000,
      query_timeout: 10000,
    })
  : null;
db?.on('error', () => console.error('Conexão PostgreSQL interrompida.'));
async function setup() {
  if (process.env.NODE_ENV === 'production' && !db) throw new Error('DATABASE_URL required in production');
  if (db) {
    if (process.env.NODE_ENV === 'production') {
      await db.query('SELECT id FROM public.skyarena_pilotos LIMIT 0');
    } else {
      await db.query('CREATE TABLE IF NOT EXISTS public.skyarena_pilotos (id UUID PRIMARY KEY, perfil JSONB NOT NULL, atualizado TIMESTAMPTZ NOT NULL DEFAULT now())');
    }
  }
  server.listen(PORT, () =>
    console.log('SkyArena Online em http://localhost:' + PORT, db ? '(PostgreSQL)' : '(memória)'),
  );
}
function profileData({ coins, model, owned, kills, name, log, flights }) {
  return { coins, model, owned, kills, name, log, flights };
}
// Coalescer alterações sem bloquear o tick de física. Uma escrita por vez para cada perfil.
function save(u) {
  if (!db) return;
  const json = JSON.stringify(profileData(u));
  if (u.saved === json && !u.writing) return;
  u.pending = json;
  if (u.writing) return u.writing;
  u.writing = (async () => {
    while (u.pending) {
      const body = u.pending;
      await db.query(
        'INSERT INTO skyarena_pilotos (id,perfil) VALUES ($1,$2) ON CONFLICT (id) DO UPDATE SET perfil=EXCLUDED.perfil, atualizado=now()',
        [u.token, body],
      );
      u.saved = body;
      if (u.pending === body) u.pending = null;
    }
  })()
    .catch(() => {
      console.error('Gravação pendente. Nova tentativa em 5 segundos.');
    })
    .finally(() => {
      u.writing = null;
    });
  return u.writing;
}
if (db)
  setInterval(() => {
    for (const u of profiles.values()) if (u.pending) save(u);
  }, 5000).unref();
async function hello(c, token) {
  if (c.loading) return;
  c.loading = true;
  let u = profiles.get(token);
  if (!u && db && typeof token === 'string' && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(token)) {
    const { rows } = await db.query('SELECT perfil FROM skyarena_pilotos WHERE id=$1', [token]);
    u = profiles.get(token) || (rows.length ? { token, ...rows[0].perfil } : null);
  }
  if (c.ws.readyState !== 1) return;
  const primary = !u || !u.live;
  if (!u || u.live) {
    u = {
      token: randomUUID(),
      coins: 0,
      model: 0,
      owned: [0],
      kills: 0,
      flights: 0,
      log: [],
      name: 'Piloto ' + String(c.id).padStart(3, '0'),
    };
  }
  u.live = true;
  profiles.set(u.token, u);
  c.user = u;
  send(c, {
    t: 'hello',
    id: c.id,
    token: u.token,
    types,
    radius: RADIUS,
    floor: FLOOR,
    ceiling: CEILING,
    routes: plans,
    primary,
    storage: !!db,
  });
  account(c);
  population();
}
// Vetores unitários das pistas estimados a partir da cena Sentinel-2B. Distâncias em escala de jogo.
const ports = require('./world/regiao.json').airports;
const heights = fs.readFileSync(path.join(__dirname, 'world/altitude.bin'));
function ground(x, z) {
  const u = clamp((x + 6144) / 24, 0, 511.999),
    v = clamp((z + 6144) / 24, 0, 511.999);
  const i = Math.floor(u),
    j = Math.floor(v),
    a = u - i,
    b = v - j;
  const H = n => heights.readInt16LE(2 * (j * 513 + i + n)) * 0.1;
  return Math.max(
    0,
    a + b < 1
      ? H(0) * (1 - a - b) + H(1) * a + H(513) * b
      : H(514) * (a + b - 1) + H(513) * (1 - a) + H(1) * (1 - b),
  );
}
const plans = [];
for (const [from, a] of ports.entries())
  for (const [to, b] of ports.entries()) {
    if (from === to) continue;
    const startX = a.x + a.dx * 660,
      start = a.z + a.dz * 660,
      gateX = b.x + b.dx * 1100,
      gate = b.z + b.dz * 1100;
    const distance = Math.round(2060 + Math.hypot(gateX - startX, gate - start));
    let altitude = 310;
    for (let k = 0; k <= 60; k++)
      altitude = Math.max(
        altitude,
        ground(startX + ((gateX - startX) * k) / 60, start + ((gate - start) * k) / 60) + 110,
      );
    plans.push({
      from,
      to,
      start,
      startX,
      gate,
      gateX,
      distance,
      altitude: Math.ceil(altitude / 25) * 25,
      bonus: Math.round(distance / 400) * 10,
    });
  }
const curved = a => Math.atan2(Math.sin(a), Math.cos(a));
function beginTrip(p, route, ap) {
  const a = ports[route.from];
  Object.assign(p, {
    x: a.x - a.dx * 300,
    z: a.z - a.dz * 300,
    y: a.y + 1.4,
    yaw: Math.atan2(-a.dx, -a.dz),
    speed: 0,
    shield: 0,
  });
  p.trip = { route, ap, stage: 0, began: tick };
}
function flightStatus(p) {
  const { stage, ap } = p.trip;
  send(p, { t: 'nav', stage, ap });
}
function approach(p) {
  const f = p.trip,
    b = ports[f.route.to];
  // Curva de captura da final, tangente ao rumo atual e ao eixo da pista.
  const pts = [
    [p.x, p.z],
    [p.x - Math.sin(p.yaw) * 138, p.z - Math.cos(p.yaw) * 138],
    [b.x + b.dx * 856, b.z + b.dz * 856],
    [b.x + b.dx * 645, b.z + b.dz * 645],
  ];
  const line = [[p.x, p.z, 0]];
  for (let i = 1; i <= 90; i++) {
    const t = i / 90,
      u = 1 - t;
    const [x, z] = [0, 1].map(
      j => u * u * u * pts[0][j] + 3 * u * u * t * pts[1][j] + 3 * u * t * t * pts[2][j] + t * t * t * pts[3][j],
    );
    const [lx, lz, len] = line.at(-1);
    line.push([x, z, len + Math.hypot(x - lx, z - lz)]);
  }
  f.path = line;
  f.index = 1;
  f.dist = 0;
  f.stage = 2;
  f.initial = p.y;
  flightStatus(p);
}
function finish(p) {
  const f = p.trip,
    r = f.route;
  if (f.stage === 4) return;
  f.stage = 4;
  p.speed = 0;
  const record = {
    region: 'rio',
    from: r.from,
    to: r.to,
    model: p.user.model,
    distance: r.distance,
    duration: Math.round((tick - f.began) / HZ),
    bonus: r.bonus,
    at: Date.now(),
  };
  p.user.flights++;
  p.user.log.unshift(record);
  p.user.log.length = Math.min(10, p.user.log.length);
  p.user.coins += r.bonus;
  account(p);
  send(p, { t: 'landed', record });
}
function fly(p) {
  const f = p.trip,
    { route: r } = f,
    a = ports[r.from],
    b = ports[r.to],
    type = types[p.user.model],
    max = type.max;
  if (f.stage === 4) return;
  if (tick - p.lastInput > 12) p.tilt = p.roll = p.throttle = 0;
  p.fire = p.shot = false;
  if (f.stage === 0) {
    // Corrida, rotação e subida inicial. A liberação dos comandos ocorre a 660 m do centro.
    p.speed = Math.min(max * 0.86, p.speed + 4.6 * DT);
    const progress = (p.x - a.x) * a.dx + (p.z - a.z) * a.dz;
    p.pitch += (clamp((progress + 155) / 105, 0, 1) * 0.27 - p.pitch) * 0.13;
    const step = Math.cos(p.pitch) * p.speed * DT;
    p.x += a.dx * step;
    p.z += a.dz * step;
    p.y += Math.sin(p.pitch) * p.speed * DT;
    if (progress >= 660) {
      f.stage = 1;
      flightStatus(p);
    }
    return;
  }
  if (f.stage === 1) {
    const dx = r.gateX - p.x,
      dz = r.gate - p.z,
      dist = Math.hypot(dx, dz);
    const border = Math.max(Math.abs(p.x), Math.abs(p.z));
    if (border > 4670) p.turning = true;
    if (border < 4450) p.turning = false;
    const auto = f.ap || p.turning;
    const desired = auto
      ? Math.min(max * 0.91, 46 + dist * 0.041)
      : clamp(p.speed + p.throttle * max * 0.32 * DT, 29, max);
    p.speed += clamp(desired - p.speed, -11 * DT, 8 * DT);
    const target = Math.atan2(-dx, -dz),
      err = curved(target - p.yaw);
    const turn = auto ? clamp(err * 1.9, -1, 1) : -p.roll;
    p.bank += (turn * 0.83 - p.bank) * 0.15;
    p.yaw += p.bank * type.turn * 0.83 * DT;
    const yGoal = Math.min(r.altitude, b.y + 154 + dist * 0.19);
    const targetPitch = auto ? clamp((yGoal - p.y) / 175, -0.48, 0.43) : p.tilt * 0.62;
    p.pitch += (targetPitch - p.pitch) * 0.105;
    const d = p.speed * DT;
    const x = p.x - Math.sin(p.yaw) * d * Math.cos(p.pitch),
      z = p.z - Math.cos(p.yaw) * d * Math.cos(p.pitch);
    const min = ground(x, z) + 51;
    // Desvio de relevo com limite de deslocamento tridimensional.
    const y = clamp(p.y + d * Math.sin(p.pitch), Math.min(p.y + d, min), 1350);
    const planar = Math.sqrt(Math.max(0, d * d - (y - p.y) ** 2));
    p.x -= Math.sin(p.yaw) * planar;
    p.z -= Math.cos(p.yaw) * planar;
    p.y = y;
    const near = dist < 154,
      above = p.y - b.y;
    const aligned = Math.abs(curved(p.yaw - Math.atan2(b.dx, b.dz))) < 2.5;
    // Se estiver alto demais, o piloto automático faz uma órbita para perder altura.
    if (near && above > 55 && above < 245 && (aligned || f.ap)) approach(p);
    return;
  }
  if (f.stage === 2) {
    const path = f.path,
      len = path.at(-1)[2],
      total = len + 465;
    p.speed += clamp(30 + 15 * (1 - f.dist / total) - p.speed, -12 * DT, 4 * DT);
    const oldX = p.x,
      oldZ = p.z,
      oldYaw = p.yaw,
      dy = b.y + 1.4 - f.initial;
    f.dist = Math.min(total, f.dist + (p.speed * DT) / Math.hypot(1, dy / total));
    if (f.dist < len) {
      while (path[f.index][2] < f.dist) f.index++;
      const [x, z, d] = path[f.index - 1],
        [xx, zz, dd] = path[f.index],
        t = (f.dist - d) / (dd - d);
      p.x = x + (xx - x) * t;
      p.z = z + (zz - z) * t;
    } else {
      p.x = b.x + b.dx * (645 + len - f.dist);
      p.z = b.z + b.dz * (645 + len - f.dist);
    }
    p.y = f.initial + (dy * f.dist) / total;
    p.yaw = Math.atan2(oldX - p.x, oldZ - p.z);
    p.bank += (clamp(curved(p.yaw - oldYaw) * 14, -0.62, 0.62) - p.bank) * 0.2;
    p.pitch += (Math.atan2(dy, total) * clamp((total - f.dist) / 90, 0, 1) - p.pitch) * 0.14;
    if (f.dist >= total) {
      f.stage = 3;
      flightStatus(p);
    }
    return;
  }
  p.pitch = 0;
  p.bank = 0;
  p.speed = Math.max(0, p.speed - 3.1 * DT);
  p.x -= b.dx * p.speed * DT;
  p.z -= b.dz * p.speed * DT;
  if (!p.speed) finish(p);
}
const rings = [];
function ring(x, y, z, angle) {
  rings.push({ x, y, z, angle, ready: 0 });
}
for (let i = 0; i < 4; i++) ring(0, 160, 425 - 120 * i, 0);
for (let j = 0; j < 4; j++) {
  const r = 245 + 145 * j,
    n = 10 + 2 * j;
  for (let i = 0; i < n; i++) {
    const a = (TAU * (i + 0.35 * j + 0.5)) / n;
    ring(
      Math.round(r * Math.cos(a)),
      145 + j * 40 + Math.round(33 * Math.sin(a * 3)),
      Math.round(r * Math.sin(a)),
      a,
    );
  }
}
function send(c, msg) {
  if (c.ws?.readyState === WebSocket.OPEN && c.ws.bufferedAmount < 524288) c.ws.send(JSON.stringify(msg));
}
function all(msg, playing = false, civil = false) {
  const s = JSON.stringify(msg);
  for (const c of clients)
    if (
      c.user &&
      (!playing || (c.flying && !!c.trip === civil)) &&
      c.ws.readyState === 1 &&
      c.ws.bufferedAmount < 524288
    )
      c.ws.send(s);
}
function population() {
  all({ t: 'online', n: clients.size });
}
function account(c, note = '') {
  send(c, { t: 'account', ...profileData(c.user), note });
  save(c.user);
}
function reset(p, first = false) {
  const a = rand(TAU),
    r = 530 + rand(220);
  const lane = [0, 20, -20, 40, -40, 60, -60].find(
    x => ![...aircraft.values()].some(o => o !== p && Math.abs(o.x - x) < 12 && Math.abs(o.z - 530) < 55),
  );
  const runway = first && lane !== undefined;
  const m = p.user.model;
  Object.assign(p, {
    x: runway ? lane : r * Math.sin(a),
    z: runway ? 530 : r * Math.cos(a),
    y: runway ? 160 : 145 + rand(160),
    yaw: runway ? 0 : a,
    pitch: 0,
    bank: 0,
    speed: types[m].max * 0.63,
    hp: types[m].hp,
    fire: false,
    shot: false,
    tilt: 0,
    roll: 0,
    throttle: 0,
    shield: tick + 40,
    lastShot: tick - 5,
    lastHit: -1000,
    lastInput: tick,
    warp: !p.warp,
    turning: false,
  });
}
function names(civil) {
  return [...aircraft.values()].filter(o => !!o.trip === civil).map(p => [p.id, p.user.name]);
}
function enter(p, route, ap) {
  if (p.flying) return;
  if (tick - p.entered < 10) return send(p, { t: 'note', text: 'Aguarde um instante para decolar.' });
  p.entered = tick;
  p.flying = true;
  reset(p, true);
  if (route) beginTrip(p, route, ap);
  aircraft.set(p.id, p);
  send(p, {
    t: 'start',
    route,
    ap,
    rings: route ? [] : rings.map(({ x, y, z, angle, ready }) => [x, y, z, angle, ready <= tick]),
    names: names(!!route),
  });
  all({ t: 'join', id: p.id, name: p.user.name }, true, !!route);
}
function leave(p) {
  if (!p.flying) return;
  p.flying = false;
  aircraft.delete(p.id);
  all({ t: 'leave', id: p.id }, true, !!p.trip);
  p.trip = null;
}
function command(c, msg) {
  if (!msg || typeof msg !== 'object') return;
  if (!c.user) {
    if (msg.t === 'hello') hello(c, msg.token).catch(() => c.ws.close(1011, 'Banco indisponível'));
    return;
  }
  const u = c.user;
  if (msg.t === 'ap' && c.trip && c.trip.stage < 2) {
    c.trip.ap = !c.trip.ap;
    flightStatus(c);
    return;
  }
  if (msg.t === 'return' && c.flying) {
    if (tick - c.lastHit < 80) return send(c, { t: 'note', text: 'Em combate! Aguarde 4 s sem dano.' });
    leave(c);
    send(c, { t: 'home' });
    return;
  }
  if (c.flying) return;
  if (msg.t === 'start') {
    const route = msg.civil ? plans.find(r => r.from === msg.from && r.to === msg.to) : null;
    if (msg.civil && !route) return send(c, { t: 'note', text: 'Rota inválida' });
    if (msg.model !== undefined && !u.owned.includes(msg.model)) return account(c, 'Aeronave bloqueada');
    if (msg.model !== undefined && u.model !== msg.model) {
      u.model = msg.model;
      account(c);
    }
    return enter(c, route, msg.ap !== false);
  }
  if (msg.t === 'name' && typeof msg.name === 'string') {
    u.name =
      msg.name
        .replace(/[^a-zA-ZÀ-ÿ0-9 _-]/g, '')
        .trim()
        .slice(0, 16) || u.name;
    account(c);
  }
  if (msg.t === 'equip' || msg.t === 'buy') {
    const m = msg.model;
    if (!Number.isInteger(m) || !types[m]) return;
    if (!u.owned.includes(m)) {
      if (msg.t !== 'buy' || u.coins < types[m].price) return account(c, 'Moedas insuficientes');
      u.coins -= types[m].price;
      u.owned.push(m);
    }
    u.model = m;
    account(c, types[m].name + ' equipado');
  }
}
wss.on('connection', ws => {
  if (clients.size >= LIMIT) return ws.close(1013, 'Arena cheia');
  ws._socket.setNoDelay(true);
  const c = { ws, id: nextId(), alive: true, budget: 80, entered: -100, connected: Date.now() };
  clients.add(c);
  ws.on('error', () => ws.terminate());
  ws.on('pong', () => (c.alive = true));
  ws.on('message', (data, binary) => {
    if (--c.budget < 0) return ws.close(1008, 'Limite de comandos');
    if (binary) {
      // Só aceitamos três eixos normalizados e o gatilho. Nunca coordenadas, HP ou moedas.
      if (!c.flying || data.length !== 4) return;
      const axis = i => clamp(data.readInt8(i) / 127, -1, 1);
      c.roll = axis(0);
      c.tilt = axis(1);
      c.throttle = axis(2);
      c.fire = data[3] === 1;
      c.lastInput = tick;
    } else {
      let msg;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return;
      }
      command(c, msg);
    }
  });
  ws.on('close', () => {
    leave(c);
    clients.delete(c);
    if (c.user) {
      c.user.live = false;
      c.user.until = Date.now() + 3600000;
      population();
    }
  });
});
setInterval(() => {
  for (const c of clients) {
    if (!c.alive || (!c.user && Date.now() - c.connected > 10000)) c.ws.terminate();
    else {
      c.alive = false;
      c.ws.ping();
    }
  }
  for (const [key, u] of profiles) if (!u.live && !u.pending && u.until < Date.now()) profiles.delete(key);
}, 20000).unref();

// Rivais de treino, simulados pelo servidor. BOTS=0 desativa.
const botCount = clamp(Math.floor(Number(process.env.BOTS ?? 3) || 0), 0, 12);
for (let i = 0; i < botCount; i++) {
  const p = {
    id: 65001 + i,
    bot: true,
    user: { model: (i + 1) % 3, name: 'CPU ' + ['Atlas', 'Íris', 'Vega'][i % 3] + (i > 2 ? i : '') },
  };
  reset(p);
  aircraft.set(p.id, p);
}
function move(p) {
  const type = types[p.user.model];
  if (p.bot) {
    p.roll = 0.085 + 0.08 * Math.sin((tick + p.id * 29) * 0.017);
    p.tilt = 0.16 * Math.sin(tick * 0.021 + p.id);
    p.throttle = 0;
  } else if (tick - p.lastInput > 12) p.roll = p.tilt = p.throttle = p.fire = 0;
  const r = Math.hypot(p.x, p.z);
  if (r > RADIUS) p.turning = true;
  if (r < RADIUS - 28) p.turning = false;
  let roll = p.roll;
  if (p.turning) {
    const angle = Math.atan2(p.x, p.z) - p.yaw;
    roll = clamp(-Math.atan2(Math.sin(angle), Math.cos(angle)) * 2.5, -1, 1);
  }
  p.bank += (-roll * 1.02 - p.bank) * 0.26;
  p.pitch += (p.tilt * 0.78 - p.pitch) * 0.18 * type.turn;
  p.yaw += p.bank * type.turn * DT;
  p.speed = clamp(p.speed + p.throttle * DT * type.max * 0.55, 24, type.max);
  const h = Math.cos(p.pitch);
  p.dx = -Math.sin(p.yaw) * h;
  p.dy = Math.sin(p.pitch);
  p.dz = -Math.cos(p.yaw) * h;
  // O comprimento do deslocamento é no máximo max * 0,05 m por tick.
  const d = Math.min(type.max, p.speed) * DT;
  p.x += p.dx * d;
  p.y = clamp(p.y + p.dy * d, FLOOR, CEILING);
  p.z += p.dz * d;
  p.shot = false;
  if (!p.bot) {
    for (let i = 0; i < rings.length; i++) {
      const g = rings[i];
      if (g.ready > tick || Math.abs(p.x - g.x) > 13 || Math.abs(p.z - g.z) > 13) continue;
      if ((p.x - g.x) ** 2 + (p.y - g.y) ** 2 + (p.z - g.z) ** 2 > 13 ** 2) continue;
      g.ready = tick + HZ * 14;
      p.user.coins += 25;
      account(p, '+25 moedas');
      all({ t: 'ring', i, on: false }, true);
    }
  }
}
// Hitscan com busca em células vizinhas, usando a mesma pose para o tick inteiro.
const cells = new Map(),
  RANGE = 380,
  CELL = 410;
function key(x, z) {
  return Math.floor(x / CELL) * 1000 + Math.floor(z / CELL);
}
function shoot(p) {
  if (!p.fire || tick - p.lastShot < 2) return;
  p.shot = true;
  p.lastShot = tick;
  p.shield = 0;
  let victim = null,
    nearest = RANGE;
  const k = key(p.x, p.z);
  for (let a = -1; a <= 1; a++)
    for (let b = -1; b <= 1; b++) {
      const list = cells.get(k + a * 1000 + b);
      if (!list) continue;
      for (const q of list) {
        if (p === q || q.shield > tick) continue;
        const x = q.x - p.x,
          y = q.y - p.y,
          z = q.z - p.z;
        const along = x * p.dx + y * p.dy + z * p.dz;
        if (along <= 0 || along >= nearest) continue;
        if (x * x + y * y + z * z - along * along < (5 + 0.026 * along) ** 2) {
          victim = q;
          nearest = along;
        }
      }
    }
  if (!victim) return;
  victim.hp -= 13;
  victim.lastHit = tick;
  const kill = victim.hp <= 0;
  send(p, { t: 'hit', kill, id: victim.id });
  if (kill) {
    p.user.coins += 100;
    p.user.kills++;
    account(p, 'Abate! +100 moedas');
    send(victim, { t: 'down', by: p.user.name });
    reset(victim);
  }
}
// Snapshot little-endian: 19 bytes por piloto. Sem cabeçalho. O tamanho dá a contagem.
// u16 id | 3 × i16 posição (1/20 m) | 4 × i16 quaternion YXZ | u8 modelo, HP, flags
function encode(fleet, civil) {
  const packet = Buffer.allocUnsafe(fleet.length * 19);
  let n = 0;
  for (const p of fleet) {
    const a = p.pitch / 2,
      b = p.yaw / 2,
      c = p.bank / 2,
      s1 = Math.sin(a),
      s2 = Math.sin(b),
      s3 = Math.sin(c),
      c1 = Math.cos(a),
      c2 = Math.cos(b),
      c3 = Math.cos(c);
    n = packet.writeUInt16LE(p.id, n);
    // Voos usam 20 cm em X e Z. A altitude continua com precisão de 5 cm.
    n = packet.writeInt16LE(Math.round(p.x * (civil ? 5 : 20)), n);
    n = packet.writeInt16LE(Math.round(p.y * 20), n);
    n = packet.writeInt16LE(Math.round(p.z * (civil ? 5 : 20)), n);
    for (const v of [
      s1 * c2 * c3 + c1 * s2 * s3,
      c1 * s2 * c3 - s1 * c2 * s3,
      c1 * c2 * s3 - s1 * s2 * c3,
      c1 * c2 * c3 + s1 * s2 * s3,
    ])
      n = packet.writeInt16LE(Math.round(v * 32767), n);
    packet[n++] = p.user.model;
    packet[n++] = p.hp;
    packet[n++] = Number(p.shot) | (p.shield > tick ? 2 : 0) | (p.warp ? 4 : 0) | (p.turning ? 8 : 0);
  }
  return packet;
}
setInterval(() => {
  tick++;
  for (const c of clients) c.budget = Math.min(80, c.budget + 3);
  if (aircraft.size === botCount) return;
  for (let i = 0; i < rings.length; i++) if (rings[i].ready === tick) all({ t: 'ring', i, on: true }, true);
  cells.clear();
  const combat = [],
    civil = [];
  for (const p of aircraft.values()) {
    if (p.trip) {
      fly(p);
      civil.push(p);
      continue;
    }
    combat.push(p);
    move(p);
    const k = key(p.x, p.z);
    let list = cells.get(k);
    if (!list) cells.set(k, (list = []));
    list.push(p);
  }
  for (const p of combat) shoot(p);
  const arenaPacket = encode(combat, false),
    routePacket = encode(civil, true);
  for (const c of clients) {
    if (!c.flying || c.ws.readyState !== 1) continue;
    if (c.ws.bufferedAmount > 524288) c.ws.terminate();
    else if (c.ws.bufferedAmount < 65536)
      c.ws.send(c.trip ? routePacket : arenaPacket, { binary: true, compress: false });
  }
}, 1000 / HZ);
setup().catch(async err => {
  console.error('Falha ao iniciar o PostgreSQL. Confira DATABASE_URL e as permissões.', err.code || '');
  if (db) await db.end();
  process.exit(1);
});
async function stop() {
  server.close();
  for (const c of clients) c.ws.terminate();
  if (db) {
    await Promise.all([...profiles.values()].map(save));
    await db.end();
  }
  process.exit(0);
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
/*
Na pasta do projeto, com Node.js 18+ instalado
npm install
node server.js

O servidor HTTP e o WebSocket compartilham a porta 3000.
Para testar, abra http://localhost:3000 em duas abas e escolha Voos ou Arena em ambas.
*/
