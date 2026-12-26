import * as S from './shaders.js';
import { SERIES } from './places.js';

const $ = s => document.querySelector(s), cv = $('#view'), root = document.documentElement;
const TAU = Math.PI * 2, rad = d => d * Math.PI / 180;
let place = SERIES.find(p => '#' + p.id === location.hash) || SERIES[0];
let R0 = place.r, STEP = 25, TOP = 460, K = R0 / 1250;   // of the plate on the table: radius, stored steps per metre, height of its sky, size against the first plate
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const small = Math.min(screen.width, screen.height) < 700 || matchMedia('(pointer: coarse)').matches;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => { const l = Math.hypot(...a); return a.map(v => v / l); };
const lin = h => [1, 3, 5].map(i => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; });

// ---------------------------------------------------------------- which place
const chips = [...document.querySelectorAll('[name=place]')];
function flat() { root.classList.add('flat'); const i = $('#still'); i.src = `data/${place.id}/still.webp`; i.alt = place.alt; title(place); }   // no WebGL: a picture of the same view
function title(p) { $('h1').textContent = p.name; cv.setAttribute('aria-label', p.name + ' 立体模型。方向键转动，加号和减号缩放，数字 0 回到开头的角度'); chips.forEach(c => c.checked = c.value === p.id); }
let wanted = place;                // the last one asked for; differs from place while it loads
function pick(id) {
  const p = SERIES.find(p => p.id === id); if (!p || p === wanted) return; wanted = p; try { history.replaceState(null, '', '#' + p.id); } catch { /* the address may be out of reach inside a frame */ }
  if (root.classList.contains('flat')) { place = p; flat(); } else if (p === place) { job++; title(p); root.classList.add('ready'); redraw(); } else open(p);   // back to the plate that is still standing there
}
chips.forEach(c => c.addEventListener('change', () => pick(c.value))); addEventListener('hashchange', () => pick(location.hash.slice(1))); title(place);

// ---------------------------------------------------------------- WebGL
const gl = cv.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
const half = gl && (gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
if (!gl || !half) { flat(); throw Error('WebGL2 with float targets is missing'); }
gl.getExtension('OES_texture_float_linear');
const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
cv.addEventListener('webglcontextlost', e => { e.preventDefault(); flat(); });

function program(vs, fs) {
  const p = gl.createProgram();
  for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); gl.attachShader(p, o);
    if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(o));
  }
  gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
  const u = []; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const a = gl.getActiveUniform(p, i); u.push([a.name, gl.getUniformLocation(p, a.name), a.type]); }
  return { p, u };
}
const U = { uGround: 0, uShadow: 1, uSky: 2, uSkyG: 3, uSkyR: 4, uA: 5, uB: 6 };   // every uniform by name; samplers are texture units
function use({ p, u }) {
  gl.useProgram(p);
  for (const [n, l, t] of u) { const v = U[n]; if (v === undefined) continue;
    if (t === gl.FLOAT) gl.uniform1f(l, v); else if (t === gl.FLOAT_VEC2) gl.uniform2fv(l, v); else if (t === gl.FLOAT_VEC3) gl.uniform3fv(l, v);
    else if (t === gl.FLOAT_VEC4) gl.uniform4fv(l, v); else if (t === gl.FLOAT_MAT4) gl.uniformMatrix4fv(l, false, v); else gl.uniform1i(l, v); }
}
let made = [];                      // what the present plate holds on the graphics card, given back when another comes
const buffer = (d, t = gl.ARRAY_BUFFER) => { const b = gl.createBuffer(); made.push(() => gl.deleteBuffer(b)); gl.bindBuffer(t, b); gl.bufferData(t, d, gl.STATIC_DRAW); return b; };
const array = () => { const v = gl.createVertexArray(); made.push(() => gl.deleteVertexArray(v)); gl.bindVertexArray(v); return v; };
const attr = (i, n, type, normalized, stride, offset, div = 0) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, type, normalized, stride, offset); gl.vertexAttribDivisor(i, div); };
function texture(unit, target, set) {
  const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(target, t);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) if (k !== gl.TEXTURE_WRAP_R || target === gl.TEXTURE_3D) gl.texParameteri(target, k, gl.CLAMP_TO_EDGE);
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR); set(t); return t;
}

// ---------------------------------------------------------------- loading
const shelf = new Map();            // files that were fetched before, so that going back to a place is quick
let got = 0, total = 1, job = 0;
const progress = n => { got += n; const k = Math.min(100, got / total * 100); $('#bar').style.width = k + '%'; $('#pct').textContent = Math.round(k) + '%'; };
async function bytes(f) {
  const known = shelf.get(f); if (known) { progress(known.size); return known; }
  const r = await fetch(f); if (!r.ok) throw Error(f + ' ' + r.status);
  const rd = r.body.getReader(), parts = [], mine = job; for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); if (mine === job) progress(value.length); }
  const b = new Blob(parts, { type: r.headers.get('content-type') || '' }); shelf.set(f, b); return b;
}
const picture = async f => createImageBitmap(await bytes(f), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
const unzip = async s => new Uint8Array(await new Response(new Blob([Uint8Array.from(atob(s), c => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
function columns(b, n, k) { // undo difference and zigzag: k columns of 16 bits
  const o = []; for (let c = 0; c < k; c++) { const a = new Int32Array(n), lo = c * 2 * n, hi = lo + n; let v = 0; for (let i = 0; i < n; i++) { const z = b[lo + i] | b[hi + i] << 8; v = v + ((z >>> 1) ^ -(z & 1)) << 16 >> 16; a[i] = v; } o.push(a); } return o;
}

const G = {};                       // everything on the graphics card
async function fetchPlace(p) { // files of one place, unpacked into plain arrays
  const d = `data/${p.id}/`, files = ['city.json', `ground-${small ? 2048 : 4096}.webp`, 'sky-ground.webp', 'sky-roof.webp', 'names.json']; got = 0; total = files.reduce((a, f) => a + p.bytes[f], 0); progress(0);
  const [cityBlob, ground, skyG, skyR, nameBlob] = await Promise.all([bytes(d + files[0]), picture(d + files[1]), picture(d + files[2]), picture(d + files[3]), bytes(d + files[4])]);
  const D = Object.fromEntries(JSON.parse(await cityBlob.text()).map(x => [x.k, x])), { city, tree, car, sky, height } = D;
  return { ground, skyG, skyR, names: JSON.parse(await nameBlob.text()), meta: D.meta || { R: 1250, s: 25, top: 460 },
    city: { n: city.n, t: city.t, pos: columns(await unzip(city.pos), city.n, 5), col: await unzip(city.col), idx: await unzip(city.idx) },
    tree: { ...tree, pos: columns(await unzip(tree.pos), tree.n, 2), att: await unzip(tree.att) }, car: { ...car, pos: columns(await unzip(car.pos), car.n, 3), att: await unzip(car.att) },
    sky: { ...sky, vol: await unzip(sky.vol) }, high: { n: height.n, m: await unzip(height.m) } };
}
function build(D) { // the plate that was here goes, this one comes
  made.forEach(f => f()); made = []; R0 = D.meta.R; STEP = D.meta.s; TOP = D.meta.top; K = R0 / 1250; U.uR = R0; U.uStep = STEP; U.uTop = TOP;
  // buildings, decks, water and ground in one mesh
  { const { n, t, col: c, idx: ib } = D.city, [x, y, z, u, v] = D.city.pos;
    const ring = plate(), N = n + ring.n, a = new ArrayBuffer(N * 12), i16 = new Int16Array(a), u16 = new Uint16Array(a), b = new Uint8Array(N * 16);
    for (let i = 0, q = 0; i < n; i++, q += 6) { i16[q] = x[i]; i16[q + 1] = y[i]; u16[q + 2] = z[i]; u16[q + 3] = u[i]; u16[q + 4] = v[i]; }
    const slot = [0, 1, 2, 4, 5, 6, 3, 7, 8, 9, 10, 11, 12]; for (let k = 0; k < 13; k++) for (let i = 0, p = k * n, q = slot[k]; i < n; i++, q += 16) b[q] = c[p + i];
    const id = new Uint32Array(t * 3 + ring.i.length); for (let i = 0, m = t * 3, s = 0; i < m; i++) { const w = ib[i] | ib[m + i] << 8 | ib[2 * m + i] << 16; s += (w >>> 1) ^ -(w & 1); id[i] = s; }
    ring.v.forEach(([X, Y, Z], i) => { const q = (n + i) * 6; i16[q] = X * STEP; i16[q + 1] = Y * STEP; u16[q + 2] = (Z + 60) * 120; b.set([238, 234, 224], (n + i) * 16); b[(n + i) * 16 + 12] = 4; }); ring.i.forEach((k, i) => id[t * 3 + i] = n + k);
    G.city = array(); buffer(a); attr(0, 2, gl.SHORT, false, 12, 0); attr(1, 3, gl.UNSIGNED_SHORT, false, 12, 4);
    buffer(b); attr(2, 4, gl.UNSIGNED_BYTE, true, 16, 0); attr(3, 4, gl.UNSIGNED_BYTE, true, 16, 4); attr(4, 4, gl.UNSIGNED_BYTE, true, 16, 8); attr(5, 1, gl.UNSIGNED_BYTE, false, 16, 12);
    buffer(id, gl.ELEMENT_ARRAY_BUFFER); G.cityN = id.length; }
  { const { n, tiles, att: c } = D.tree, [x, y] = D.tree.pos, a = new ArrayBuffer(n * 12), i16 = new Int16Array(a), b = new Uint8Array(a);
    for (let i = 0; i < n; i++) { i16[i * 6] = x[i]; i16[i * 6 + 1] = y[i]; for (let k = 0; k < 6; k++) b[i * 12 + 4 + k] = c[k * n + i]; }
    const ib = buffer(a); G.trees = { tiles, ib, lod: [crown(7, 1), crown(7, 0), crown(3, 0)].map(m => { const v = array(); buffer(m.v); attr(0, 3, gl.FLOAT, false, 28, 0); attr(1, 4, gl.FLOAT, false, 28, 12); return { v, n: m.n }; }) }; }
  { const { n, tiles, att: c } = D.car, [x, y, w] = D.car.pos, a = new ArrayBuffer(n * 12), i16 = new Int16Array(a), u16 = new Uint16Array(a), b = new Uint8Array(a);
    for (let i = 0; i < n; i++) { i16[i * 6] = x[i]; i16[i * 6 + 1] = y[i]; u16[i * 6 + 2] = w[i]; for (let k = 0; k < 5; k++) b[i * 12 + 6 + k] = c[k * n + i]; }
    const q = (p, w) => [p[0], p[1], p[2], p[0], p[2], p[3]].flatMap(a => [...a, w]), sides = w => [[[-1, -1, 0], [1, -1, 0], [1, -1, 1], [-1, -1, 1]], [[1, -1, 0], [1, 1, 0], [1, 1, 1], [1, -1, 1]], [[1, 1, 0], [-1, 1, 0], [-1, 1, 1], [1, 1, 1]], [[-1, 1, 0], [-1, -1, 0], [-1, -1, 1], [-1, 1, 1]], [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]].flatMap(p => q(p, w));
    const m = new Float32Array([...sides(0), ...sides(1)]), v = array(); buffer(m); attr(0, 4, gl.FLOAT, false, 0, 0); G.cars = { tiles, ib: buffer(a), v, n: m.length / 4 }; }
  G.table = array(); buffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1])); attr(0, 2, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null);
  { const { n, m: h } = D.high, a = G.high = new Float32Array(n * n); G.highN = n; for (let i = 0; i < a.length; i++) a[i] = (h[i] | h[a.length + i] << 8) / 2;
    const top = G.rim = new Float32Array(33); for (let j = 0; j < n; j += 2) for (let i = 0; i < n; i += 2) { const k = Math.min(32, Math.ceil(Math.hypot(i + .5 - n / 2, j + .5 - n / 2) / n * 64)); top[k] = Math.max(top[k], a[j * n + i]); } }   // the highest roof in every ring around the middle
  { const { nx, nz, vol: d } = D.sky, a = new Uint8Array(nx * nx * nz * 4), m = nx * nx * nz; // four planes, rows kept as differences
    for (let c = 0; c < 4; c++) for (let j = 0; j < nx * nz; j++) for (let i = 0, s = 0, p = c * m + j * nx; i < nx; i++) { s = s + d[p + i] & 255; a[(j * nx + i) * 4 + c] = s; }
    mine(2, gl.TEXTURE_3D, () => gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, nx, nx, nz, 0, gl.RGBA, gl.UNSIGNED_BYTE, a)); }
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  mine(0, gl.TEXTURE_2D, () => { gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, D.ground); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8); });
  mine(3, gl.TEXTURE_2D, () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, D.skyG)); mine(4, gl.TEXTURE_2D, () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, D.skyR));
  for (const k of ['ground', 'skyG', 'skyR']) D[k].close();
}
function mine(unit, target, set) { const t = texture(unit, target, set); made.push(() => gl.deleteTexture(t)); }
function studio() { // what all plates share: the shadow map and the programs
  G.none = gl.createVertexArray(); G.sm = Math.min(small ? 2048 : 4096, gl.getParameter(gl.MAX_TEXTURE_SIZE));
  const t = texture(1, gl.TEXTURE_2D, () => { gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, G.sm, G.sm); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL); });
  G.shadow = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, G.shadow); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t, 0); gl.drawBuffers([gl.NONE]); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  U.uTexel = 1 / G.sm;
  G.p = { city: program(S.CITY_V, S.CITY_F), tree: program(S.TREE_V, S.TREE_F), car: program(S.CAR_V, S.CAR_F), table: program(S.TABLE_V, S.TABLE_F), copy: program(S.QUAD_V, S.COPY_F), show: program(S.QUAD_V, S.SHOW_F),
    cityD: program(S.CITY_V, S.DEPTH_F), treeD: program(S.TREE_V, S.DEPTH_F), carD: program(S.CAR_V, S.DEPTH_F) };
}

// the round base the city stands on
function plate() {
  const m = 256, prof = [[R0 - 1.5, -.35], [R0 + 19, -.35], [R0 + 25.5, -6], [R0 + 25.5, -46], [R0 + 21, -52]], v = [], i = [];
  for (let a = 0; a < prof.length - 1; a++) for (let k = 0; k < m; k++) { const b = v.length; for (const [e, j] of [[a, k], [a, k + 1], [a + 1, k + 1], [a + 1, k]]) { const t = j / m * TAU; v.push([Math.cos(t) * prof[e][0], Math.sin(t) * prof[e][0], prof[e][1]]); } i.push(b, b + 1, b + 2, b, b + 2, b + 3); }
  return { v, i, n: v.length };
}
// a tree crown of m clumps; unit radius and height. Each vertex: position, normal, shade
function crown(m, level) {
  const p = (1 + 5 ** .5) / 2, V = [[-1, p, 0], [1, p, 0], [-1, -p, 0], [1, -p, 0], [0, -1, p], [0, 1, p], [0, -1, -p], [0, 1, -p], [p, 0, -1], [p, 0, 1], [-p, 0, -1], [-p, 0, 1]].map(norm);
  let F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]].map(f => f.map(i => V[i]));
  if (level) F = F.flatMap(([a, b, c]) => { const h = (p, q) => norm(p.map((x, i) => x + q[i])), x = h(a, b), y = h(b, c), z = h(c, a); return [[a, x, z], [b, y, x], [c, z, y], [x, y, z]]; });
  const o = [], big = level ? 1 : 1.12; let s = 5; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;
  for (let j = 0; j < m; j++) { const t = j * 2.4 + rnd() * .4, d = (m > 3 ? .52 : .34) * Math.sqrt(j / (m - 1)), r = ((m > 3 ? .52 : .66) - .10 * d) * big, c = [d * Math.cos(t), d * Math.sin(t), .72 - .30 * d + rnd() * .08 - .04];
    for (const f of F) for (const n of f) { const l = 1 + .07 * Math.sin(n[0] * 9 + j * 3) * Math.cos(n[1] * 8 - j), x = n[0] * r * l + c[0], y = n[1] * r * l + c[1], z = n[2] * r * .46 * l + c[2];
      o.push(x, y, z, n[0], n[1], n[2] * 2.1, .42 + .60 * clamp((z - .40) / .55, 0, 1) + .12 * Math.min(1, Math.hypot(x, y))); } }
  return { v: new Float32Array(o), n: o.length / 7 };
}

// ---------------------------------------------------------------- camera
const homeOf = p => ({ x: p.home.x, y: p.home.y, z: p.home.z, d: innerHeight > innerWidth * 1.2 && p.home.dp || p.home.d, az: rad(p.home.az), el: rad(p.home.el) }), HOME = homeOf(place), C = { ...HOME }, goal = { ...HOME };
let focus = null, sharp = HOME.d;      // world point kept sharp (null = the point the camera turns around) and its distance, which eases
let W = 1, H = 1, dpr = 1, quality = 1;
const view = {};
const highAt = (x, y) => { const n = G.highN, i = Math.floor((x + R0) / (2 * R0) * n), j = Math.floor((y + R0) / (2 * R0) * n); return i < 0 || j < 0 || i >= n || j >= n ? 0 : G.high[j * n + i]; };
const eyeOf = c => [c.x + c.d * Math.cos(c.el) * Math.cos(c.az), c.y + c.d * Math.cos(c.el) * Math.sin(c.az), c.z + c.d * Math.sin(c.el)];
function look() {
  let e = eyeOf(C); for (let k = 0; k < 40 && e[2] < Math.max(6, highAt(e[0], e[1]) + 10); k++) { C.el = goal.el = Math.min(1.55, C.el + .02); e = eyeOf(C); }
  const f = norm([C.x - e[0], C.y - e[1], C.z - e[2]]), r = norm(cross(f, [0, 0, 1])), u = cross(r, f);
  Object.assign(view, { e, f, r, u, px: 1.1944 * Math.max(W, H * .80), zf: sharp }); return focus ? Math.max(40, dot([focus[0] - e[0], focus[1] - e[1], focus[2] - e[2]], f)) : C.d;
}
// view-projection for a point of the lens (ax, ay) and a shift of the image (jx, jy); the plane of focus stays put
function matrix(ax = 0, ay = 0, jx = 0, jy = 0) {
  const { e, f, r, u, px, zf } = view, E = [0, 1, 2].map(i => e[i] + r[i] * ax + u[i] * ay), sx = 2 * px / W, sy = 2 * px / H, cx = ax * sx / zf + jx, cy = ay * sy / zf + jy;
  const n = Math.max(4, C.d * .04), F = C.d + 9000, A = (F + n) / (F - n), B = -2 * F * n / (F - n), row = v => [...v, -dot(v, E)];
  const X = row(r.map((v, i) => sx * v + cx * f[i])), Y = row(u.map((v, i) => sy * v + cy * f[i])), Z = row(f.map(v => v * A)), Q = row(f); Z[3] += B;
  return { m: new Float32Array([0, 1, 2, 3].flatMap(i => [X[i], Y[i], Z[i], Q[i]])), E };
}
const project = p => { const { e, f, r, u, px } = view, d = [p[0] - e[0], p[1] - e[1], p[2] - e[2]], z = dot(d, f); return [W / 2 + px * dot(d, r) / z, H / 2 - px * dot(d, u) / z, z]; };
function ray(x, y) { const { f, r, u, px } = view, a = (x - W / 2) / px, b = (H / 2 - y) / px; return norm(f.map((v, i) => v + r[i] * a + u[i] * b)); }
function hit(x, y) { // where a pixel meets the city, by walking over the height map
  const { e } = view, d = ray(x, y); let t = Math.max(0, d[2] < 0 ? (e[2] - TOP - 10) / -d[2] : 0), s = 3;
  for (let i = 0; i < 2200; i++) { const p = [e[0] + d[0] * t, e[1] + d[1] * t, e[2] + d[2] * t]; if (p[2] <= highAt(p[0], p[1]) + .3) { if (s > .5) { t -= s; s *= .2; } else return Math.hypot(p[0], p[1]) < R0 + 20 ? p : null; } if (t > 9000) break; t += s = s < 3 && s > .5 ? s : s <= .5 ? .4 : clamp((p[2] - TOP) * .5, 3, 200); }
  return null;
}

// ---------------------------------------------------------------- light
let sunAt = .575;                    // 0 east, .5 south, 1 west; .575 is the light of the Blender picture
function sun() {
  const az = rad(95 + 170 * sunAt), el = rad(8 + 38 * Math.sin(Math.PI * clamp(sunAt, .001, .999)) ** .9), k = smooth(rad(9), rad(38), el), m = (a, b) => a.map((v, i) => mix(v, b[i], k));
  U.uSun = view.sun = [Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), Math.sin(el)];
  U.uSunC = m([1.45, .70, .30], [1.4, 1.31, 1.163]); U.uSkyUp = m([.36, .38, .54], [.47, .62, .86]); U.uSkySide = m([.80, .58, .50], [.66, .77, .93]); U.uBounce = m([.10, .065, .045], [.125, .117, .104]);
  view.day = k;
}
function shadows(jx = 0, jy = 0) {
  const s = view.sun, r0 = norm([-s[1], s[0], 0]), u0 = cross(s, r0), L = norm(s.map((v, i) => v + (r0[i] * jx + u0[i] * jy) * .0192)); U.uSun = L;
  const r = norm([-L[1], L[0], 0]), u = cross(L, r), sn = L[2], cs = Math.hypot(L[0], L[1]), R = R0 + 30, x1 = R, y0 = -R * sn - 52 * cs, y1 = G.rim.reduce((a, h, k) => Math.max(a, k / 32 * R * sn + (h + 14) * cs), R * sn), z0 = -R * cs - 60, z1 = R * cs + (TOP + 10) * sn;
  const X = r.map(v => v / x1), Y = u.map(v => v * 2 / (y1 - y0)), Z = L.map(v => -v * 2 / (z1 - z0));
  U.uSM = new Float32Array([X[0], Y[0], Z[0], 0, X[1], Y[1], Z[1], 0, X[2], Y[2], Z[2], 0, 0, -(y1 + y0) / (y1 - y0), (z1 + z0) / (z1 - z0), 1]);
  const keep = U.uVP; U.uVP = U.uSM; gl.bindFramebuffer(gl.FRAMEBUFFER, G.shadow); gl.viewport(0, 0, G.sm, G.sm); gl.clear(gl.DEPTH_BUFFER_BIT); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.2, 2);
  use(G.p.cityD); gl.bindVertexArray(G.city); gl.drawElements(gl.TRIANGLES, G.cityN, gl.UNSIGNED_INT, 0); trees(G.p.treeD, null); cars(G.p.carD, null);
  gl.disable(gl.POLYGON_OFFSET_FILL); U.uVP = keep;
}

// ---------------------------------------------------------------- drawing
function seen(m, x, y, r) { for (const [a, s] of [[0, 1], [0, -1], [1, 1], [1, -1]]) { const p = [0, 1, 2, 3].map(i => m[i * 4 + 3] + s * m[i * 4 + a]); if (p[0] * x + p[1] * y + p[2] * 12 + p[3] < -r * Math.hypot(p[0], p[1], p[2])) return false; } return true; }
function trees(p, m) {
  use(p); let was = -1;
  for (const [x, y, a, n] of G.trees.tiles) { if (m && !seen(m, x, y, 195)) continue;
    const d = m ? Math.hypot(x - view.e[0], y - view.e[1], view.e[2]) * 1500 / view.px : 9e3, l = d < 620 ? 0 : d < 2300 ? 1 : 2, q = G.trees.lod[l];
    if (l !== was) { gl.bindVertexArray(q.v); was = l; } gl.bindBuffer(gl.ARRAY_BUFFER, G.trees.ib); attr(2, 2, gl.SHORT, false, 12, a * 12, 1); attr(3, 4, gl.UNSIGNED_BYTE, true, 12, a * 12 + 4, 1); attr(4, 2, gl.UNSIGNED_BYTE, true, 12, a * 12 + 8, 1);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, q.n, n); }
}
function cars(p, m) {
  use(p); gl.bindVertexArray(G.cars.v); gl.bindBuffer(gl.ARRAY_BUFFER, G.cars.ib);
  for (const [x, y, a, n] of G.cars.tiles) { if (m && !seen(m, x, y, 195)) continue; const o = a * 12; attr(2, 2, gl.SHORT, false, 12, o, 1); attr(3, 1, gl.UNSIGNED_SHORT, false, 12, o + 4, 1); attr(4, 2, gl.UNSIGNED_BYTE, false, 12, o + 6, 1); attr(5, 3, gl.UNSIGNED_BYTE, true, 12, o + 8, 1); gl.drawArraysInstanced(gl.TRIANGLES, 0, G.cars.n, n); }
}
function scene(fb, w, h, ...lens) {
  const { m, E } = matrix(...lens); U.uVP = m; U.uEye = E; U.uFwd = view.f; gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, w, h); gl.clearColor(...U.uBack, 9000); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
  use(G.p.city); gl.bindVertexArray(G.city); gl.drawElements(gl.TRIANGLES, G.cityN, gl.UNSIGNED_INT, 0); trees(G.p.tree, m); cars(G.p.car, m);
  use(G.p.table); gl.bindVertexArray(G.table); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.disable(gl.DEPTH_TEST);
}
// targets: a quick one with multisampling for motion, a sharp one that is averaged over many lens points when the view rests
const T = {};
function target(w, h, unit, depth) {
  const t = texture(unit, gl.TEXTURE_2D, () => gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, w, h)), f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); let d = null;
  if (depth) { d = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, d); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, d); }
  return { t, f, d, w, h };
}
function multi(w, h) {
  const s = Math.min(4, ...(gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) || [0])), n = small ? Math.min(s, 2) : s; if (!n) return null;
  const f = gl.createFramebuffer(), rb = [[gl.RGBA16F, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]].map(([k, a]) => { const r = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, k, w, h); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, a, gl.RENDERBUFFER, r); return r; });
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) { rb.forEach(r => gl.deleteRenderbuffer(r)); gl.deleteFramebuffer(f); return null; } return { f, rb };
}
function drop(t) { if (!t) return; if (t.t) gl.deleteTexture(t.t); if (t.d) gl.deleteRenderbuffer(t.d); (t.rb || []).forEach(r => gl.deleteRenderbuffer(r)); gl.deleteFramebuffer(t.f); }
function resize() {
  const b = cv.getBoundingClientRect(); W = Math.max(1, Math.round(b.width)); H = Math.max(1, Math.round(b.height)); dpr = Math.min(devicePixelRatio || 1, 2);
  let s = dpr; const cap = small ? 2.2e6 : 6.5e6; s = Math.min(s, Math.sqrt(cap / (W * H))); const w = Math.round(W * s), h = Math.round(H * s); cv.width = w; cv.height = h;
  const q = Math.min(1, 1.5 / s, Math.sqrt(3.2e6 / (w * h))) * quality, mw = Math.round(w * q), mh = Math.round(h * q); for (const k of ['ms', 'fast', 'one', 'sum']) drop(T[k]);
  T.fast = target(mw, mh, 5, true); T.ms = multi(mw, mh); T.one = target(w, h, 7, true); T.sum = target(w, h, 6, false); measure(); redraw();
}

const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
let blur = 1, blurGoal = 1, shots = 0, still = 0, shadowOk = false;
let SHOTS = small ? 40 : 72;
U.uTone = [1.04, 1.10, 1.08];
function show(k) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, cv.width, cv.height); gl.bindVertexArray(G.none); gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, T.fast.t); gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, T.sum.t);
  const s = T.fast.h / H; U.uMix = k; U.uK = .0088 * blur * view.px * s * view.zf; U.uZf = view.zf; U.uPx = [1 / T.fast.w, 1 / T.fast.h]; U.uMax = T.fast.h * .021; U.uGrain = Math.max(.5, U.uMax ** 2 / 118); use(G.p.show); gl.drawArrays(gl.TRIANGLES, 0, 3);
}
function quick() { // one frame while something moves
  if (!shadowOk) { shadows(); shadowOk = true; } else U.uSun = view.sun;
  scene(T.ms ? T.ms.f : T.fast.f, T.fast.w, T.fast.h);
  if (T.ms) { gl.bindFramebuffer(gl.READ_FRAMEBUFFER, T.ms.f); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, T.fast.f); gl.blitFramebuffer(0, 0, T.fast.w, T.fast.h, 0, 0, T.fast.w, T.fast.h, gl.COLOR_BUFFER_BIT, gl.NEAREST); }
  show(0); shots = 0;
}
function refine() { // one more look through the lens, from another point of it, with another point of the sun
  const i = shots + 1, a = .0088 * blur * view.zf * Math.sqrt(halton(i, 2)), t = i * 2.39996323, w = T.one.w, h = T.one.h, q = TAU * halton(i, 7), l = Math.sqrt(halton(i, 11));
  shadows(l * Math.cos(q), l * Math.sin(q)); shadowOk = false; scene(T.one.f, w, h, a * Math.cos(t), a * Math.sin(t), (halton(i, 3) - .5) * 2.4 / w, (halton(i, 5) - .5) * 2.4 / h);
  gl.bindFramebuffer(gl.FRAMEBUFFER, T.sum.f); gl.viewport(0, 0, w, h); gl.bindVertexArray(G.none); gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, T.one.t); gl.enable(gl.BLEND); gl.blendColor(0, 0, 0, 1 / i); gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA); use(G.p.copy); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.disable(gl.BLEND);
  shots = i; show(smooth(SHOTS * .1, SHOTS * .5, i));
}

// ---------------------------------------------------------------- colour that spreads, themes
const wave = { r: 0, to: 0, white: 0 }; U.uWave = [0, 0, 0, 0];
function paint(white, from = [0, 0]) { if (wave.white === +white && wave.to) return; wave.white = +white; U.uWave = [from[0], from[1], -60, +white]; wave.r = calm ? 9e3 : -60; wave.to = 2700 * K; wake(); }
function theme() {
  const t = root.dataset.theme, dark = t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; U.uTable = lin(dark ? '#23303b' : '#f0b98a').map(v => v * 1.0); U.uBack = lin(dark ? '#141c24' : '#f6cda6'); wake();
}
new MutationObserver(theme).observe(root, { attributes: true, attributeFilter: ['data-theme'] }); matchMedia('(prefers-color-scheme: dark)').addEventListener('change', theme);

// ---------------------------------------------------------------- the clock
let last = 0, awake = false, spin = 0, tilt = 0, intro = null, slow = 0, seenFrames = 0;
function wake() { still = 0; if (!awake && G.city) { awake = true; last = 0; requestAnimationFrame(tick); } }
function tick(now) {
  const dt = last ? Math.min(.05, (now - last) / 1000) : .016, raw = last ? now - last : 0; last = now; let moving = false;
  if (intro) { intro.t += dt / intro.s; const e = smooth(0, 1, intro.t); for (const k in goal) C[k] = goal[k] = mix(intro.a[k], HOME[k], 1 - (1 - e) ** 1.6); if (intro.t > .16 && !wave.to) paint(0); if (intro.t >= 1) intro = null; moving = true; }
  if (spin || tilt) { goal.az += spin * dt; goal.el = clamp(goal.el + tilt * dt, .07, 1.553); const f = Math.exp(-dt * 5); spin *= f; tilt *= f; if (Math.abs(spin) < .004) spin = 0; if (Math.abs(tilt) < .004) tilt = 0; }
  if (!intro) { const k = calm ? 1 : 1 - Math.exp(-dt * 11); for (const n in goal) { const d = goal[n] - C[n]; if (Math.abs(d) > (n === 'az' || n === 'el' ? 1e-4 : C.d * 2e-5)) { C[n] += d * k; moving = true; } else C[n] = goal[n]; } }
  if (Math.abs(blurGoal - blur) > .004) { blur += (blurGoal - blur) * (calm ? 1 : 1 - Math.exp(-dt * 8)); moving = true; } else blur = blurGoal;
  if (wave.r < wave.to) { wave.r += dt * (520 * K + wave.r * .9); U.uWave[2] = wave.r; moving = true; }
  if (dirty) { moving = true; dirty = false; }
  const z = look(), dz = z - sharp; if (Math.abs(dz) > z * .002) { sharp += dz * (calm || intro ? 1 : 1 - Math.exp(-dt * 8)); moving = true; } else sharp = z; view.zf = sharp;
  if (moving) { still = 0; quick(); if (raw > 0 && raw < 400) { slow = slow * .92 + raw * .08; if (++seenFrames > 40 && slow > 30 && quality > .5) { quality *= .8; seenFrames = 0; slow = 16; resize(); } } }
  else if (still++ < 1) quick(); else if (shots < SHOTS) refine();
  labels(moving);
  if (moving || shots < SHOTS) requestAnimationFrame(tick); else awake = false;
}
let dirty = true; const redraw = () => { dirty = true; wake(); };

// ---------------------------------------------------------------- hands
const P = new Map(); let pressed = null, wasDist = 0, wasMid = null, wasTurn = 0;
const used = on => { if (root.classList.contains('used') !== on) { root.classList.toggle('used', on); measure(); } };
const stop = () => { used(true); if (intro) { intro = null; Object.assign(goal, C); if (!wave.to) paint(0); } spin = tilt = 0; };
function pan(dx, dy) { const k = C.d / view.px, { r, f } = view, l = Math.hypot(f[0], f[1]) || 1, up = Math.max(.35, Math.sin(C.el)); goal.x = goal.x - r[0] * dx * k + f[0] / l * dy * k / up; goal.y = goal.y - r[1] * dx * k + f[1] / l * dy * k / up; const m = Math.hypot(goal.x, goal.y); if (m > R0) { goal.x *= R0 / m; goal.y *= R0 / m; } focus = null; wake(); }
function zoom(k, x, y) { const d = clamp(goal.d * k, 150, 4700 * K); k = d / goal.d; if (k < 1 && x !== undefined) { const p = hit(x, y); if (p) { goal.x = mix(p[0], goal.x, k); goal.y = mix(p[1], goal.y, k); goal.z = mix(Math.min(p[2], TOP * .72), goal.z, k); } }
  goal.d = d; if (k > 1) { const t = smooth(1900 * K, 4500 * K, d) * .35; goal.x *= 1 - t; goal.y *= 1 - t; goal.z = mix(goal.z, 60, t); } wake(); }
cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); stop(); P.set(e.pointerId, [e.offsetX, e.offsetY]); pressed = P.size === 1 ? { x: e.offsetX, y: e.offsetY, t: e.timeStamp, pan: e.button > 0 || e.shiftKey, moved: 0 } : null; wasMid = null; cv.classList.add('held'); });
cv.addEventListener('pointermove', e => {
  const p = P.get(e.pointerId); if (!p) { cv.style.cursor = tagAt(e.offsetX, e.offsetY) ? 'pointer' : ''; return; } const dx = e.offsetX - p[0], dy = e.offsetY - p[1]; p[0] = e.offsetX; p[1] = e.offsetY;
  if (P.size === 1 && pressed) { pressed.moved += Math.abs(dx) + Math.abs(dy); if (pressed.pan) return pan(dx, dy); const k = 4.6 / Math.max(500, Math.min(W, H * 1.4)); goal.az -= dx * k; goal.el = clamp(goal.el + dy * k * .8, .07, 1.553); const dt = Math.max(8, e.timeStamp - (pressed.last || e.timeStamp - 16)) / 1000; pressed.last = e.timeStamp; pressed.vx = -dx * k / dt; pressed.vy = dy * k * .8 / dt; wake(); }
  else if (P.size === 2) { const [a, b] = [...P.values()], dist = Math.hypot(a[0] - b[0], a[1] - b[1]), mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], turn = Math.atan2(b[1] - a[1], b[0] - a[0]); if (wasMid) { zoom(wasDist / dist, ...mid); pan(mid[0] - wasMid[0], mid[1] - wasMid[1]); let t = turn - wasTurn; if (t > Math.PI) t -= TAU; if (t < -Math.PI) t += TAU; goal.az += t; } wasDist = dist; wasMid = mid; wasTurn = turn; }
});
const lift = e => { if (!P.delete(e.pointerId)) return; wasMid = null; if (!P.size) cv.classList.remove('held'); if (!pressed) return; const q = pressed; pressed = null; if (e.type === 'pointercancel') return;
  if (q.moved < 7) { if (!q.pan) tap(q.x, q.y); } else if (!q.pan && !calm && e.timeStamp - q.last < 60) { spin = clamp(q.vx, -2.4, 2.4) * .6; tilt = clamp(q.vy, -1.5, 1.5) * .4; wake(); } };
cv.addEventListener('pointerup', lift); cv.addEventListener('pointercancel', lift); cv.addEventListener('contextmenu', e => e.preventDefault());
cv.addEventListener('wheel', e => { e.preventDefault(); stop(); const d = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1); zoom(Math.exp(clamp(d, -240, 240) * (e.ctrlKey ? .009 : .0016)), e.offsetX, e.offsetY); }, { passive: false });
cv.addEventListener('dblclick', e => { const p = hit(e.offsetX, e.offsetY); if (p) fly(p, Math.max(260, C.d * .5)); });
cv.addEventListener('keydown', e => { const k = { ArrowLeft: () => goal.az -= .16, ArrowRight: () => goal.az += .16, ArrowUp: () => goal.el = clamp(goal.el + .09, .07, 1.553), ArrowDown: () => goal.el = clamp(goal.el - .09, .07, 1.553), '+': () => zoom(.82), '=': () => zoom(.82), '-': () => zoom(1.22), 0: home }[e.key]; if (k) { e.preventDefault(); stop(); k(); wake(); } });
function fly(p, d, el) { stop(); goal.x = p[0]; goal.y = p[1]; goal.z = Math.min(p[2], TOP * .72); goal.d = d; if (el) goal.el = el; focus = null; wake(); }
function home() { stop(); used(false); sought = null; const t = Math.round((C.az - HOME.az) / TAU) * TAU; Object.assign(goal, HOME, { az: HOME.az + t }); focus = null; card(null); wake(); }

// ---------------------------------------------------------------- names
let names = [], tags = [], tagsOn = true, sought = null, bottom = 0, solid = [];   // solid: what the page itself covers
const inside = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > y) !== (p[j + 1] > y) && x < (p[j] - p[i]) * (y - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; return c; };
const measure = () => { bottom = $('#tray').getBoundingClientRect().top - 4; solid = (root.classList.contains('used') ? ['#about', '#places'] : ['#head', '#about', '#places']).map(q => { const b = $(q).getBoundingClientRect(); return [b.left - 6, b.top - 6, b.right + 6, b.bottom + 6]; }); };
let pinned = null; const cardEl = $('#card');
function card(p, b) { pinned = p; sought = null; if (p) { cardEl.querySelector('b').textContent = b ? b.n : '没有名字资料'; const s = cardEl.querySelector('span'); s.textContent = b && b.h ? b.h + ' m' : b && b.f ? b.f + ' 层' : `约 ${Math.round(p[2])} m`; } cardEl.hidden = !p; }
// the tags let the pointer through, so that dragging and zooming go on over them; a tap looks for them here
const tagAt = (x, y) => tags.find(t => t.ok && x > t.b[0] && x < t.b[2] && y > t.b[1] - 4 && y < t.b[3] + 8);
function tap(x, y) { const t = tagAt(x, y); if (t) return t.el.click(); const p = hit(x, y); if (!p) return card(null); focus = p; const d = ray(x, y), l = Math.hypot(d[0], d[1]) || 1; let q; for (const k of [4, 0, 9]) q = q || names.filter(n => inside(p[0] + d[0] / l * k, p[1] + d[1] / l * k, n.p)).sort((a, b) => a.a - b.a)[0];  // a wall is hit just outside its outline
  const top = highAt(p[0], p[1]); card(top > 3 ? [p[0], p[1], top] : null, q); redraw(); }
function visit(p) { // to the place of a tag: far enough away for the tag to stand below the buttons at the top, turned until no building is in the way; the tag stays in sight until something else is tapped
  stop(); const z = Math.min(p.at[2] * .55, TOP * .72), el = p.el ? rad(p.el) : goal.el, top = Math.max(0, ...solid.filter(q => q[0] < W / 2 + 110 && q[2] > W / 2 - 110).map(q => q[3]));
  card(null); fly([p.at[0], p.at[1], z], Math.max(p.d || 620, (p.at[2] - z) * (Math.cos(el) * view.px / Math.max(60, H / 2 - top - 66) + Math.sin(el))), el); goal.az += [0, .3, -.3, .6, -.6, .9, -.9, 1.3, -1.3, 1.8, -1.8, 2.4, -2.4].find(a => clear(p.at, eyeOf({ ...goal, az: goal.az + a }))) || 0; sought = p.n; tags.sort((a, b) => (b.n === sought) - (a.n === sought) || a.p - b.p);
}
function clear(p, e = view.e) { const d = [e[0] - p[0], e[1] - p[1], e[2] - p[2]], l = Math.hypot(...d); for (let t = 14; t < Math.min(l, 1600 * K); t += 7) { const k = t / l, z = p[2] + d[2] * k; if (z > TOP) break; if (highAt(p[0] + d[0] * k, p[1] + d[1] * k) > z + 1) return false; } return true; }
function labels() {
  const taken = [...solid]; if (pinned) { const [x, y, z] = project(pinned); cardEl.style.transform = `translate(${x}px,${y}px) translate(-50%,-100%)`; cardEl.style.visibility = z > 0 ? '' : 'hidden'; if (z > 0) taken.push([x - 90, y - 70, x + 90, y]); }
  for (const t of tags) { const [x, y, z] = project(t.at), w = t.w / 2 + 5; let ok = tagsOn && !intro && z > 0 && x > w && x < W - w && y > 56 && y < bottom && (t.n === sought || (t.p < 2 || C.d < 1250 * K) && clear(t.at));
    const b = t.b = [x - w, y - 58, x + w, y - 16]; if (ok && taken.some(q => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1])) ok = false; if (ok) taken.push(b);
    t.el.style.transform = `translate(${x}px,${y}px) translate(-50%,-100%)`; if (t.ok !== ok) { t.ok = ok; t.el.classList.toggle('on', ok); t.el.tabIndex = ok ? 0 : -1; } }
}
function makeTags() { sought = null; $('#tags').replaceChildren(...(tags = place.tags.map(p => { const el = document.createElement('button'), b = document.createElement('b'); b.textContent = p.n; el.append(b); if (p.h) { const i = document.createElement('i'); i.textContent = p.h + ' m'; el.append(i); } el.addEventListener('click', () => visit(p)); return { ...p, el }; })).map(t => t.el)); tags.forEach(t => t.w = t.el.offsetWidth); tags.sort((a, b) => a.p - b.p); }

// ---------------------------------------------------------------- controls
document.querySelectorAll('[name=look]').forEach(r => r.addEventListener('change', () => { const p = hit(W / 2, H / 2) || [0, 0]; if (intro) stop(); paint(r.value === 'white', p); }));
$('#blur').addEventListener('change', e => { blurGoal = e.target.checked ? 1 : 0; wake(); });
$('#names').addEventListener('change', e => { tagsOn = e.target.checked; redraw(); });
$('#sun').addEventListener('input', e => { sunAt = e.target.value / 100; sun(); shadowOk = false; redraw(); });
$('#home').addEventListener('click', home);
$('#about').addEventListener('click', () => { $('#info').showModal(); $('#info-title').focus(); $('#info').scrollTop = 0; }); $('#info').addEventListener('click', e => { if (e.target === $('#info')) $('#info').close(); });

async function open(p, first) { // take the plate away, bring another one: white at first, then the colour runs outwards
  const n = ++job, before = place; root.classList.remove('ready'); $('#which').textContent = p.short; $('#sorry').hidden = true; title(p); if (!first) card(null); tags.forEach(t => t.el.classList.remove('on'));
  let D; try { D = await fetchPlace(p); } catch (e) { if (n !== job) return; console.error(e); if (first) return flat(); title(wanted = before); $('#sorry').hidden = false; root.classList.add('ready'); setTimeout(() => $('#sorry').hidden = true, 6000); return; }
  if (n !== job) return; if (!first && !calm) await new Promise(f => setTimeout(f, 260)); if (n !== job) return;
  place = p; build(D); names = D.names; Object.assign(HOME, homeOf(p)); makeTags(); used(false); focus = null; spin = tilt = 0; shadowOk = false; shots = 0;
  const white = $('#look-white').checked; wave.white = +white; wave.to = 0; wave.r = -60; U.uWave = [0, 0, -60, 0];
  if (white || calm) { wave.r = 9e3; wave.to = 2700 * K; U.uWave = [0, 0, 9e3, +white]; }
  if (calm) { Object.assign(C, HOME); Object.assign(goal, HOME); intro = null; } else { intro = { t: 0, s: first ? 4.6 : 3.4, a: { x: 0, y: 0, z: 40, d: 3900 * K, az: HOME.az - 1.15, el: rad(38) } }; Object.assign(C, intro.a); Object.assign(goal, intro.a); }
  root.classList.add('ready'); redraw();
}
try { studio(); sun(); theme(); new ResizeObserver(resize).observe(cv); resize(); await open(place, true); } catch (e) { console.error(e); flat(); }
window.mini = { C, goal, open, SERIES, get place() { return place; }, get K() { return K; }, view, T, U, wave, G, hit, project, stop, home, paint, redraw, quick, refine, look, fly, tap, set: o => { stop(); Object.assign(C, o); Object.assign(goal, o); look(); }, get shots() { return shots; }, set limit(n) { SHOTS = n; }, sharpen: () => { sharp = view.zf = look(); }, get quality() { return quality; }, get awake() { return awake; }, get slow() { return slow; } };
