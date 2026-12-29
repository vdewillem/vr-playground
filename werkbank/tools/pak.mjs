// Pakt een geëxporteerde 3D Build (build.json + STL's) in voor de VR-werkbank.
// node werkbank/tools/pak.mjs <exportmap> <naam>
// Optioneel in de exportmap: vr.json met {kort (naam op de plank), snij:{n:[x,y,z],at:mm} voor de doorsnede, yaw, motor (rad/s), coast (s uitlopen), vergroot, weg:[namen], knip:{x:[a,b],y:[a,b]} voor de omgeving, sound:{hum,coins,fastest}}
// Schrijft builds/<naam>/{build.json,geo.bin,mini.bin} en zet <naam> vooraan in builds/index.json.
import fs from 'node:fs'; import path from 'node:path'; import {fileURLToPath} from 'node:url';
const [src, naam] = process.argv.slice(2);
if (!src || !/^[a-z0-9-]+$/.test(naam || '')) { console.error('gebruik: node pak.mjs <exportmap> <naam-met-kleine-letters>'); process.exit(1); }
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'builds'), out = path.join(root, naam);
const b = JSON.parse(fs.readFileSync(path.join(src, 'build.json'), 'utf8')), CREASE = Math.cos(32 * Math.PI / 180);
const vf = path.join(src, 'vr.json'), vr = fs.existsSync(vf) ? JSON.parse(fs.readFileSync(vf, 'utf8')) : {};
b.bodies = b.bodies.filter(o => !(vr.weg || []).includes(o.name));
// geluid: elk tandpaar wordt een reeks tikjes per omwenteling van de aandrijving
const S = b.sound || {}, drv = S.click_joint || (b.joints.find(j => j.driver) || {}).name;
const paren = S.meshes ? S.meshes.map(m => m.per_driver_turn) : S.clicks_per_driver_turn ? [S.clicks_per_driver_turn] : [];
b.sound = { meshes: paren.map(n => ({ driver: drv, teethPerTurn: n })), click: S.click || null, ...(vr.sound || {}) };
for (const k of ['kort', 'yaw', 'motor', 'coast', 'vergroot', 'snij']) if (vr[k] !== undefined) b[k] = vr[k];
for (const j of b.joints) if (j.type === 'turns') for (const k of ['min', 'max']) if (j[k] != null) j[k] *= Math.PI / 180; // de viewer rekent in radialen

function stl(file) { // binaire STL -> hoekpunten per driehoek
  const d = fs.readFileSync(file), n = d.readUInt32LE(80);
  if (84 + n * 50 !== d.length) throw new Error(file + ' is geen binaire STL');
  const p = new Float32Array(n * 9); for (let t = 0; t < n; t++) for (let k = 0; k < 9; k++) p[t * 9 + k] = d.readFloatLE(84 + t * 50 + 12 + k * 4);
  return p;
}
function las(p) { // gelijke punten samen, zachte normalen behalve over scherpe randen
  const nt = p.length / 9, id = new Map(), vi = new Uint32Array(nt * 3), pos = [];
  for (let c = 0; c < nt * 3; c++) { const k = [0, 1, 2].map(i => Math.round(p[c * 3 + i] * 2000)).join(); let v = id.get(k); if (v === undefined) { v = pos.length / 3; id.set(k, v); pos.push(p[c * 3], p[c * 3 + 1], p[c * 3 + 2]); } vi[c] = v; }
  const fn = [], tris = [], at = Array.from({ length: pos.length / 3 }, () => []);
  for (let t = 0; t < nt; t++) {
    const [a, q, r] = [vi[t * 3], vi[t * 3 + 1], vi[t * 3 + 2]]; if (a === q || q === r || a === r) continue;
    const u = [0, 1, 2].map(i => pos[q * 3 + i] - pos[a * 3 + i]), v = [0, 1, 2].map(i => pos[r * 3 + i] - pos[a * 3 + i]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n); if (l < 1e-9) continue;
    const f = fn.length; fn.push({ n: n.map(x => x / l), l }); tris.push([a, q, r]); for (const x of [a, q, r]) at[x].push(f);
  }
  const P = [], N = [], I = [], seen = new Map();
  tris.forEach((t, f) => { for (const v of t) {
    const s = [0, 0, 0], m = fn[f].n; for (const g of at[v]) { const h = fn[g].n; if (h[0] * m[0] + h[1] * m[1] + h[2] * m[2] > CREASE) for (let i = 0; i < 3; i++) s[i] += h[i] * fn[g].l; }
    const l = Math.hypot(...s) || 1, q = s.map(x => Math.round(x / l * 127)), k = v + ':' + q.join(); let i = seen.get(k);
    if (i === undefined) { i = P.length / 3; seen.set(k, i); P.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); N.push(...q); } I.push(i);
  } });
  return { P, N, I };
}
function mini(p, cel) { // grove versie voor op de plank: hoekpunten per vakje samenvoegen
  const c = new Map(), key = i => [0, 1, 2].map(k => Math.round(p[i * 3 + k] / cel)).join();
  for (let i = 0; i < p.length / 3; i++) { const k = key(i), e = c.get(k) || [0, 0, 0, 0]; for (let j = 0; j < 3; j++) e[j] += p[i * 3 + j]; e[3]++; c.set(k, e); }
  const o = [], dub = new Set(); for (let t = 0; t < p.length / 9; t++) { const k = [0, 1, 2].map(j => key(t * 3 + j)); if (new Set(k).size < 3) continue; const d = [...k].sort().join('|') ; if (dub.has(d)) continue; dub.add(d); for (const x of k) { const e = c.get(x); o.push(e[0] / e[3], e[1] / e[3], e[2] / e[3]); } }
  return Float32Array.from(o);
}
function schrijf(file, delen) {
  const buf = [], info = {}; let off = 0; const add = a => { const u = Buffer.from(a.buffer, a.byteOffset, a.byteLength), pad = (4 - u.length % 4) % 4, o = off; buf.push(u, Buffer.alloc(pad)); off += u.length + pad; return o; };
  for (const [k, g] of delen) {
    const nv = g.P.length / 3, min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9]; g.P.forEach((x, i) => { min[i % 3] = Math.min(min[i % 3], x); max[i % 3] = Math.max(max[i % 3], x); });
    const size = max.map((x, i) => Math.max(x - min[i], 1e-6)), q = new Uint16Array(nv * 4), n = new Int8Array(nv * 4);
    for (let i = 0; i < nv; i++) for (let j = 0; j < 3; j++) { q[i * 4 + j] = Math.round((g.P[i * 3 + j] - min[j]) / size[j] * 65535); n[i * 4 + j] = g.N[i * 3 + j]; }
    const big = nv > 65535; info[k] = { nv, ni: g.I.length, big, min, size, p: add(q), n: add(n), i: add(big ? Uint32Array.from(g.I) : Uint16Array.from(g.I)) };
  }
  fs.writeFileSync(file, Buffer.concat(buf)); return info;
}
function knip(f, p) { // omgeving inkorten; mag alleen bij onderdelen die zonder draaiing in de build staan
  const o = b.bodies.find(o => o.stl === f); if (!vr.knip || !o.context || o.joint) return p;
  ['x', 'y', 'z'].forEach((a, k) => { const g = vr.knip[a]; if (g) for (let i = k; i < p.length; i += 3) p[i] = Math.min(g[1], Math.max(g[0], p[i] + o.matrix[12 + k])) - o.matrix[12 + k]; }); return p;
}
fs.mkdirSync(out, { recursive: true });
const ruw = new Map([...new Set(b.bodies.map(x => x.stl))].map(f => [path.basename(f, '.stl'), knip(f, stl(path.join(src, f)))]));
const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; let tri = 0; const elo = [1e9, 1e9, 1e9], ehi = [-1e9, -1e9, -1e9];
for (const o of b.bodies) { o.geo = path.basename(o.stl, '.stl'); delete o.stl; const p = ruw.get(o.geo), m = o.matrix; tri += p.length / 9; for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) { const w = m[k] * p[i] + m[4 + k] * p[i + 1] + m[8 + k] * p[i + 2] + m[12 + k]; lo[k] = Math.min(lo[k], w); hi[k] = Math.max(hi[k], w); if (!o.context && !o.accessory) { elo[k] = Math.min(elo[k], w); ehi[k] = Math.max(ehi[k], w); } } }
b.box = [lo, hi]; b.echt = ehi.map((x, i) => Math.round((x - elo[i]) * 10) / 10); b.tris = tri; const cel = Math.max(...hi.map((x, i) => x - lo[i])) / 55;
b.geo = schrijf(path.join(out, 'geo.bin'), [...ruw].map(([k, p]) => [k, las(p)]));
let mt = 0; b.mini = schrijf(path.join(out, 'mini.bin'), [...ruw].map(([k, p]) => { let m = mini(p, cel); if (!m.length) m = p; mt += m.length / 9; return [k, las(m)]; }));
fs.writeFileSync(path.join(out, 'build.json'), JSON.stringify(b));
const ix = path.join(root, 'index.json'), lijst = fs.existsSync(ix) ? JSON.parse(fs.readFileSync(ix)) : [];
fs.writeFileSync(ix, JSON.stringify([naam, ...lijst.filter(x => x !== naam)]) + '\n');
console.log(naam, hi.map((x, i) => (x - lo[i]).toFixed(1)).join(' x '), 'mm ·', tri, 'driehoeken · mini', mt, '·', Math.round((fs.statSync(path.join(out, 'geo.bin')).size + fs.statSync(path.join(out, 'mini.bin')).size) / 1024), 'kB');
if (tri > 90000) console.log('LET OP: meer dan 90.000 driehoeken is zwaar voor een Quest 2; exporteer grover.');
