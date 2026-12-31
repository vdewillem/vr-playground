// FIELD NOTES — shared by every game in VR Playground.
// Hold a button, say what you think, let go. The game keeps your voice together with a
// snapshot of what you were looking at and the game state at that moment.
// Notes are stored in this browser (IndexedDB) and sent live to the inbox page (../notes/)
// that you leave open on your computer. Pair once with the inbox's 4-character code.
import * as THREE from 'three';

/* ---------- storage, shared with the inbox page ---------- */
export const DB_NAME = 'vr-fieldnotes', STORE = 'notes', PEER_PREFIX = 'vrfieldnotes-v1-';
let dbP = null;
export function openDB() {
  return dbP || (dbP = new Promise((ok, no) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  }));
}
function tx(mode, fn) {
  return openDB().then(db => new Promise((ok, no) => {
    const t = db.transaction(STORE, mode), req = fn(t.objectStore(STORE));
    t.oncomplete = () => ok(req && req.result); t.onerror = () => no(t.error);
  }));
}
export const putNote = n => tx('readwrite', s => s.put(n));
export const getNote = id => tx('readonly', s => s.get(id));
export const getNotes = () => tx('readonly', s => s.getAll()).then(a => a.sort((x, y) => x.t - y.t));
export const deleteNote = id => tx('readwrite', s => s.delete(id));

/* ---------- link to the inbox: PeerJS, or a BroadcastChannel with ?notes=local for testing ---------- */
export const LOCAL = new URLSearchParams(location.search).get('notes') === 'local';
export function loadPeer() {
  return window.Peer ? Promise.resolve() : new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.5/dist/peerjs.min.js';
    s.onload = ok; s.onerror = () => no(new Error('could not load the network library')); document.head.appendChild(s);
  });
}
export const validCode = c => /^[A-Z2-9]{4}$/.test(c || '');
// notes travel as plain objects; blobs become ArrayBuffers on the wire
export async function packNote(n) {
  const o = { ...n }; delete o.sent;
  if (n.image) o.image = await n.image.arrayBuffer();
  if (n.audio) o.audio = await n.audio.arrayBuffer();
  return o;
}
export function unpackNote(o) {
  const n = { ...o };
  if (o.image) n.image = o.image instanceof Blob ? o.image : new Blob([o.image], { type: o.imageType || 'image/jpeg' });
  if (o.audio) n.audio = o.audio instanceof Blob ? o.audio : new Blob([o.audio], { type: o.audioType || 'audio/webm' });
  return n;
}

function makeLink(onAck, onStatus) {
  const L = { code: '', conn: null, peer: null, timer: 0, status: 'off' };
  const set = s => { L.status = s; onStatus(s); };
  const retry = () => { clearTimeout(L.timer); if (L.code) L.timer = setTimeout(() => L.connect(L.code), 10000); };
  L.close = () => {
    clearTimeout(L.timer);
    try { L.conn && L.conn.close && L.conn.close(); } catch (e) {}
    try { L.peer && L.peer.destroy(); } catch (e) {}
    L.conn = L.peer = null;
  };
  L.connect = async code => {
    L.close(); L.code = code; if (!validCode(code)) { set('off'); return; }
    set('connecting');
    if (LOCAL) {
      const bc = new BroadcastChannel('vrfieldnotes-' + code);
      bc.onmessage = e => { const d = e.data; if (d && d.k === 'ack') onAck(d.id); if (d && d.k === 'hi-back') set('on'); };
      L.conn = { open: true, send: d => bc.postMessage(d), close: () => bc.close() };
      bc.postMessage({ k: 'hi' });
      setTimeout(() => { if (L.status === 'connecting') { set('away'); } }, 1500);
      return;
    }
    try { await loadPeer(); } catch (e) { set('away'); retry(); return; }
    const peer = new Peer(); L.peer = peer;
    const to = setTimeout(() => { if (L.peer === peer && L.status !== 'on') { set('away'); L.close(); retry(); } }, 15000);
    peer.on('error', e => { if (L.peer !== peer) return; clearTimeout(to); set(e.type === 'peer-unavailable' ? 'away' : 'away'); L.close(); retry(); });
    peer.on('open', () => {
      const c = peer.connect(PEER_PREFIX + code, { reliable: true });
      c.on('open', () => { clearTimeout(to); L.conn = c; set('on'); c.send({ k: 'hi' }); });
      c.on('data', d => { if (d && d.k === 'ack') onAck(d.id); });
      c.on('close', () => { if (L.conn === c) { L.conn = null; set('away'); retry(); } });
      c.on('error', () => {});
    });
  };
  L.send = d => { if (L.status === 'on' && L.conn) { try { L.conn.send(d); return true; } catch (e) {} } return false; };
  return L;
}

/* ---------- the recorder that lives inside a game ---------- */
export function createFieldNotes(opt) {
  const { game, renderer, scene, camera, getState, prepSnap } = opt;
  const SW = 640, SH = 360, MAXLEN = 60;
  const S = {
    code: (localStorage.getItem('fieldnotes-code') || '').toUpperCase(), stream: null, AC: null, an: null, lvl: new Uint8Array(256),
    rec: null, chunks: [], recording: false, t0: 0, held: false, snapWanted: false, snap: null, state: null, src: null,
    toast: '', toastT: 0, ui: null, unsent: 0, total: 0, session: 'desktop', busy: false,
  };

  /* inbox link */
  const link = makeLink(async id => { const n = await getNote(id); if (n && !n.sent) { n.sent = true; await putNote(n); } refreshCounts(); },
    s => { if (s === 'on') flushUnsent(); paintPanel(); });
  async function flushUnsent() {
    for (const n of await getNotes()) if (!n.sent && n.game === game) { if (!link.send({ k: 'note', note: await packNote(n) })) break; }
  }
  async function refreshCounts() {
    try { const all = (await getNotes()).filter(n => n.game === game); S.total = all.length; S.unsent = all.filter(n => !n.sent).length; } catch (e) {}
    paintPanel();
  }
  if (validCode(S.code)) link.connect(S.code);
  refreshCounts();

  /* microphone */
  // a headset can take the microphone away (sleep, switching apps, entering VR): only a live track counts
  const micLive = () => !!S.stream && S.stream.getAudioTracks().some(t => t.readyState === 'live');
  let micP = null;
  const micOn = () => micLive() ? Promise.resolve(true) : micP || (micP = askMic().finally(() => { micP = null; }));
  async function askMic() {
    S.stream = null;
    try {
      const st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      S.stream = st; S.micError = '';
      for (const t of st.getAudioTracks()) t.addEventListener('ended', () => { if (S.stream === st) { S.stream = null; S.an = null; paintPanel(); } });
      localStorage.setItem('fieldnotes-mic', '1');
      try {
        S.AC = S.AC || new (window.AudioContext || window.webkitAudioContext)(); S.AC.resume();
        S.an = S.AC.createAnalyser(); S.an.fftSize = 512; S.AC.createMediaStreamSource(S.stream).connect(S.an);
      } catch (e) { S.an = null; }
      paintPanel(); return true;
    } catch (e) { S.micError = e.name === 'NotAllowedError' ? 'the browser blocked the microphone' : 'no microphone found'; paintPanel(); return false; }
  }
  // if the microphone was already allowed on this site, switch it on without asking again
  if (localStorage.getItem('fieldnotes-mic') === '1' && navigator.permissions) {
    navigator.permissions.query({ name: 'microphone' }).then(p => { if (p.state === 'granted') micOn(); }).catch(() => {});
  }
  const mime = (() => { if (!window.MediaRecorder) return ''; for (const m of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']) if (MediaRecorder.isTypeSupported(m)) return m; return ''; })();

  /* little sounds and buzzes so you know it is listening */
  function beep(up) {
    const AC = S.AC; if (!AC) return; const t = AC.currentTime, o = AC.createOscillator(), g = AC.createGain();
    o.frequency.setValueAtTime(up ? 660 : 880, t); o.frequency.linearRampToValueAtTime(up ? 880 : 520, t + 0.12);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.08, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    o.connect(g); g.connect(AC.destination); o.start(t); o.stop(t + 0.2);
  }
  const buzz = (v, ms) => { try { S.src && S.src.gamepad.hapticActuators[0].pulse(v, ms); } catch (e) {} };

  /* badge just below your view: REC with a level meter, then a short confirmation */
  const bc = document.createElement('canvas'); bc.width = 512; bc.height = 112; const bx = bc.getContext('2d');
  const btex = new THREE.CanvasTexture(bc); btex.colorSpace = THREE.SRGBColorSpace;
  const badge = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.04375), new THREE.MeshBasicMaterial({ map: btex, transparent: true, depthTest: false, depthWrite: false }));
  badge.position.set(0, -0.15, -0.55); badge.rotation.x = 0.25; badge.renderOrder = 999; badge.frustumCulled = false; badge.visible = false; camera.add(badge);
  function drawBadge(main, sub, rec, level) {
    bx.clearRect(0, 0, 512, 112); bx.fillStyle = 'rgba(20,12,8,.82)';
    bx.beginPath(); bx.roundRect(4, 4, 504, 104, 24); bx.fill();
    let x = 34;
    if (rec) { bx.fillStyle = (performance.now() / 400 | 0) % 2 ? '#ff4a3a' : '#c02a1e'; bx.beginPath(); bx.arc(48, 56, 18, 0, 7); bx.fill(); x = 82; }
    bx.fillStyle = '#fff2dc'; bx.font = '700 38px system-ui,sans-serif'; bx.textAlign = 'left'; bx.fillText(main, x, sub ? 50 : 70);
    if (sub) { bx.fillStyle = '#ffc27a'; bx.font = '500 26px system-ui,sans-serif'; bx.fillText(sub, x, 88); }
    if (rec && level !== null) { for (let i = 0; i < 10; i++) { bx.fillStyle = i < level * 10 ? (i > 7 ? '#ff8a3a' : '#9be27a') : 'rgba(255,255,255,.15)'; bx.fillRect(330 + i * 16, 36, 11, 40); } }
    btex.needsUpdate = true;
  }

  /* snapshot of what you see, rendered from your head into a small picture */
  let rt = null; const snapCam = new THREE.PerspectiveCamera(80, SW / SH, 0.05, 6000), sc = new THREE.Vector3();
  function snapshot() {
    try {
      if (!rt) { rt = new THREE.WebGLRenderTarget(SW, SH); rt.texture.colorSpace = THREE.SRGBColorSpace; }
      camera.updateMatrixWorld(); camera.matrixWorld.decompose(snapCam.position, snapCam.quaternion, sc); snapCam.updateMatrixWorld();
      const restore = prepSnap ? prepSnap(SW, SH) : null, prev = renderer.getRenderTarget(), xrOn = renderer.xr.enabled, bv = badge.visible;
      badge.visible = false; renderer.xr.enabled = false; renderer.setRenderTarget(rt); renderer.clear(); renderer.render(opt.getScene ? opt.getScene() : scene, snapCam);
      const px = new Uint8Array(SW * SH * 4); renderer.readRenderTargetPixels(rt, 0, 0, SW, SH, px);
      renderer.setRenderTarget(prev); renderer.xr.enabled = xrOn; badge.visible = bv; if (restore) restore();
      const c = document.createElement('canvas'); c.width = SW; c.height = SH; const x = c.getContext('2d'), im = x.createImageData(SW, SH);
      for (let y = 0; y < SH; y++) im.data.set(px.subarray((SH - 1 - y) * SW * 4, (SH - y) * SW * 4), y * SW * 4);
      x.putImageData(im, 0, 0);
      return new Promise(ok => c.toBlob(b => ok(b), 'image/jpeg', 0.82));
    } catch (e) { console.warn('field notes: snapshot failed', e); return Promise.resolve(null); }
  }

  function viewInfo() {
    const d = new THREE.Vector3(); camera.getWorldDirection(d); const p = new THREE.Vector3(); camera.getWorldPosition(p);
    return { head_world: [+p.x.toFixed(1), +p.y.toFixed(1), +p.z.toFixed(1)],
      look_pitch_deg: Math.round(Math.asin(Math.max(-1, Math.min(1, d.y))) * 180 / Math.PI),
      look_compass_deg: Math.round(((Math.atan2(d.x, -d.z) * 180 / Math.PI) % 360 + 360) % 360) };
  }

  /* start and stop */
  function start() {
    if (S.recording || S.busy) return;
    S.recording = true; S.t0 = performance.now(); S.snapWanted = true; S.snap = null; S.chunks = [];
    try { S.state = { ...(getState ? getState() : {}), view: viewInfo() }; } catch (e) { S.state = { error: String(e) }; }
    S.rec = null;
    if (micLive()) record();
    else micOn().then(ok => { if (ok && S.recording && !S.rec) record(); }); // bring the microphone back while you hold the button
    beep(true); buzz(0.5, 40);
  }
  function record() {
    if (S.AC && S.AC.state === 'suspended') S.AC.resume();
    if (mime) {
      try { S.rec = new MediaRecorder(S.stream, { mimeType: mime, audioBitsPerSecond: 32000 }); S.rec.ondataavailable = e => e.data.size && S.chunks.push(e.data); S.rec.start(); }
      catch (e) { S.rec = null; }
    }
  }
  async function stop() {
    if (!S.recording) return; S.recording = false; S.busy = true;
    const dur = (performance.now() - S.t0) / 1000;
    let audio = null;
    if (S.rec) { await new Promise(ok => { S.rec.onstop = ok; setTimeout(ok, 1500); try { if (S.rec.state === 'inactive') setTimeout(ok, 100); else S.rec.stop(); } catch (e) { ok(); } }); if (S.chunks.length) audio = new Blob(S.chunks, { type: S.rec.mimeType || mime }); }
    S.rec = null; beep(false); buzz(0.3, 30);
    if (dur < 0.4) { S.busy = false; showToast('Hold to record', 'keep the button down while you talk'); return; }
    let image = null; try { image = await S.snap; } catch (e) {}
    const d = new Date(), id = game + '-' + d.toISOString().replace(/[-:.TZ]/g, '').slice(0, 14) + '-' + Math.random().toString(36).slice(2, 6);
    const note = { id, game, t: d.getTime(), dur: Math.round(dur * 10) / 10, session: S.session, state: S.state,
      image, imageType: image ? image.type : '', audio, audioType: audio ? audio.type : '', text: '', sent: false };
    try { await putNote(note); } catch (e) { S.busy = false; showToast('Could not save note', String(e.message || e)); return; }
    S.total++; S.unsent++;
    const sent = link.send({ k: 'note', note: await packNote(note) });
    showToast('Note ' + S.total + ' saved', !audio ? 'NO SOUND: microphone is off' : sent ? 'sent to the inbox' : link.code ? 'kept on the headset, sent later' : 'kept on the headset');
    S.busy = false; paintPanel();
  }
  function showToast(a, b) { S.toast = [a, b]; S.toastT = 3; drawBadge(a, b, false, null); }

  /* input: the game passes the button state each frame; N on the keyboard works everywhere */
  function button(pressed, src) {
    if (src) S.src = src;
    if (pressed && !S.held) start(); else if (!pressed && S.held) stop();
    S.held = pressed;
  }
  let keyHeld = false;
  addEventListener('keydown', e => { if (e.code !== 'KeyN' || e.repeat || /INPUT|TEXTAREA/.test(document.activeElement?.tagName || '')) return; keyHeld = true; S.src = null; start(); });
  addEventListener('keyup', e => { if (e.code === 'KeyN' && keyHeld) { keyHeld = false; stop(); } });

  /* per frame, before the game renders */
  function frame(dt) {
    S.session = renderer.xr.isPresenting ? 'vr' : 'desktop';
    if (S.snapWanted) { S.snapWanted = false; S.snap = snapshot(); }
    if (S.recording) {
      const t = (performance.now() - S.t0) / 1000;
      if (t > MAXLEN) { S.held = false; keyHeld = false; stop(); }
      let level = null;
      if (S.an) { S.an.getByteTimeDomainData(S.lvl); let m = 0; for (const v of S.lvl) m = Math.max(m, Math.abs(v - 128)); level = Math.min(1, m / 70); }
      drawBadge('REC ' + Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0'), S.rec ? '' : 'no mic: marker only', true, S.rec ? level : null);
      badge.visible = true;
    } else if (S.toastT > 0) {
      S.toastT -= dt; badge.visible = S.toastT > 0;
      badge.material.opacity = Math.min(1, S.toastT * 2);
    } else badge.visible = false;
    if (S.recording) badge.material.opacity = 1;
  }

  /* panel on the start card */
  function mountPanel(el) {
    S.ui = el;
    el.innerHTML = `<style>
      .fn{margin-top:14px;padding:12px 14px;border:1px solid rgba(255,255,255,.15);border-radius:12px;font-size:13px}
      .fn h2{font-size:13px;margin:0 0 4px;color:var(--acc,#ffb35c)}.fn p{margin:0 0 8px;opacity:.85}
      .fn .r{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
      .fn button{border:1px solid rgba(255,255,255,.25);background:transparent;color:inherit;border-radius:10px;padding:7px 12px;font-weight:700}
      .fn button.on{border-color:#9be27a;color:#9be27a}
      .fn input{width:5.2em;text-transform:uppercase;letter-spacing:.2em;font:inherit;font-weight:700;padding:6px 8px;border-radius:8px;border:1px solid rgba(255,255,255,.25);background:rgba(0,0,0,.25);color:inherit}
      .fn .st{opacity:.8}.fn a{color:var(--acc,#ffb35c)}</style>
      <div class="fn"><h2>FIELD NOTES</h2>
      <p>Hold <b>X</b> on the left controller (desktop: hold <b>N</b>) and say what you think. Each note keeps a picture of what you saw and where you were.</p>
      <div class="r"><button data-mic>Turn on microphone</button>
      <label>Inbox code <input data-code maxlength="4" placeholder="····" autocomplete="off" spellcheck="false"></label>
      <span class="st" data-st></span></div>
      <p style="margin:8px 0 0">Open the <a href="../notes/${LOCAL ? '?notes=local' : ''}" target="_blank">notes inbox</a> on your computer for the code, and leave it open while you play.</p></div>`;
    const inp = el.querySelector('[data-code]'); inp.value = S.code;
    inp.addEventListener('input', () => { const c = inp.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); inp.value = c;
      if (validCode(c)) { S.code = c; localStorage.setItem('fieldnotes-code', c); link.connect(c); } else if (!c) { S.code = ''; localStorage.removeItem('fieldnotes-code'); link.close(); link.code = ''; link.status = 'off'; paintPanel(); } });
    inp.addEventListener('keydown', e => e.stopPropagation());
    el.querySelector('[data-mic]').onclick = () => micOn();
    paintPanel();
  }
  function paintPanel() {
    if (!S.ui) return; const b = S.ui.querySelector('[data-mic]'), st = S.ui.querySelector('[data-st]');
    if (b) { b.textContent = micLive() ? 'Microphone on' : S.micError ? 'Try microphone again' : 'Turn on microphone'; b.classList.toggle('on', micLive()); }
    if (st) {
      const ln = { off: '', connecting: 'connecting…', on: '● inbox connected', away: 'inbox not reachable, notes wait here' }[link.status] || '';
      const cnt = S.unsent ? ` · ${S.unsent} note${S.unsent > 1 ? 's' : ''} waiting to send` : S.total ? ` · ${S.total} note${S.total > 1 ? 's' : ''} sent` : '';
      st.textContent = (S.micError && !S.stream ? S.micError + ' · ' : '') + ln + cnt;
    }
  }

  return { frame, button, mountPanel, micOn, get recording() { return S.recording; }, _S: S, _link: link };
}
