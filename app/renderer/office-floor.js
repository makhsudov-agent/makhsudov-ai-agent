// Virtual ofisning "Ofis" ko'rinishi: haqiqiy xona, stollar, ekranlar va yuradigan xodimlar.
// Mebel bitta umumiy geometriyaga yig'ilgan va soyasi bir marta chizilgan, shuning uchun kuchsiz videokartada ham 120 kadr chiqadi.
import * as THREE from './vendor/three/three.module.js';
import { gpuTimer } from './office-gpu.js';
import { THEMES } from './office-scene.js';

const TAU = Math.PI * 2, FONT = '"Segoe UI Variable Display", "Segoe UI", sans-serif', CORE = 'kibriddin', AISLE = 1.6, SIDE = 1.35;
const SEATS = { boss: [0, -4.7], kibriddin: [0, -1.4], reception: [-7.3, -2.5], akkaunt: [7.3, -4.3], gemini: [7.3, -0.9], peter: [-7.6, 3.9], mark: [-3.8, 3.9], jackson: [0, 3.9], tester: [3.8, 3.9], 'abbos-marketing': [7.6, 3.9] };
const KIND = { boss: 2, kibriddin: 5, reception: 3, akkaunt: 3, gemini: 5, peter: 0, mark: 1, jackson: 0, tester: 4, 'abbos-marketing': 2 };
const REST = [[-4.2, -5.0, Math.PI], [4.4, -5.0, Math.PI], [-9.0, 0.7, -Math.PI / 2], [2.3, 0.9, 0]];

let target = null, baked, blit, renderer, scene, camera, hud, hudCam, gpu, people = null, crowd = null, seat = {}, holo, sky, tv, clock, leds = [], waves = [], bits = [], planes = [], theme = 'kosmos';
let view = { w: 1, h: 1 }, size = { w: 0, h: 0, k: 0 }, dpx = 1, detail = 1.3, prevT = 0, now = 0, hour = -1, flash = 0, nextStroll = 9, chosen = null;
const HOME = { yaw: 0.3, pitch: 0.7, zoom: 1, x: 0.35, z: 0.35 };
const cam = { ...HOME }, goal = { ...HOME }, hand = { x: 0, y: 0, down: false, moved: 0, since: 0, over: null }, mouse = { x: 0, y: 0 }, spin = { y: 0, p: 0, at: -100 };
const v = new THREE.Vector3(), clamp = (x, a, b) => Math.max(a, Math.min(b, x)), smooth = (a, b, x) => { const q = clamp((x - a) / (b - a), 0, 1); return q * q * (3 - 2 * q); };

// ---------- shakllar ----------
/** Burchaklari yumaloq quti. */
function rbox(w, h, d, r = 0.05) {
  if (Math.min(w, h, d) < 0.045) return new THREE.BoxGeometry(w, h, d); // yupqa narsada yumaloqlik baribir ko'rinmaydi
  const g = new THREE.BoxGeometry(w, h, d, 3, 3, 3), p = g.attributes.position, n = g.attributes.normal, half = [w / 2, h / 2, d / 2];
  r = Math.min(r, ...half);
  for (let i = 0; i < p.count; i++) {
    const at = [p.getX(i), p.getY(i), p.getZ(i)].map((c, a) => { const H = half[a], step = Math.round((c + H) / (2 * H) * 3); return [-H, -H + r, H - r, H][step]; });
    const inner = at.map((c, a) => clamp(c, -half[a] + r, half[a] - r)), dir = at.map((c, a) => c - inner[a]), len = Math.hypot(...dir);
    if (len > 1e-6) { p.setXYZ(i, ...inner.map((c, a) => c + dir[a] / len * r)); n.setXYZ(i, ...dir.map((c) => c / len)); }
  }
  return g;
}
const at = (g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) => { g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), Array.isArray(s) ? new THREE.Vector3(...s) : new THREE.Vector3(s, s, s))); return g; };
/** Ro'yxatdagi [shakl, rang] larni bitta geometriyaga yig'adi: bitta chizish buyrug'i. */
function merge(list) {
  const parts = list.map(([g, c]) => [g, new THREE.Color(c)]), total = parts.reduce((n, [g]) => n + g.attributes.position.count, 0);
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), col = new Float32Array(total * 3), idx = []; let o = 0;
  for (const [g, c] of parts) {
    const n = g.attributes.position.count; pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], (o + i) * 3);
    if (g.index) for (const i of g.index.array) idx.push(i + o); else for (let i = 0; i < n; i++) idx.push(i + o);
    o += n; g.dispose();
  }
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); out.setAttribute('color', new THREE.BufferAttribute(col, 3)); out.setIndex(idx);
  return out;
}
// Yorug'lik uchlarda hisoblanadi, piksel boshiga ish deyarli yo'q: kuchsiz videokartada ham 120 kadr
const light = { uSky: { value: new THREE.Color() }, uGround: { value: new THREE.Color() }, uSun: { value: new THREE.Color() }, uDir: { value: new THREE.Vector3(-7, 15, 9).normalize() } };
const solid = new THREE.ShaderMaterial({ vertexColors: true, uniforms: light, vertexShader: `uniform vec3 uSky,uGround,uSun,uDir; varying vec3 c;
  void main(){ vec4 w=modelMatrix*vec4(position,1.); vec3 n=normalize(mat3(modelMatrix)*normal), e=normalize(cameraPosition-w.xyz);
    vec3 l=mix(uGround,uSky,n.y*.5+.5)+uSun*max(dot(n,uDir),0.); l*=mix(.62,1.,smoothstep(-.05,.75,w.y));
    vec3 k=color*l*.31831+uSky*.045*pow(1.-max(dot(n,e),0.),3.); c=pow(min(k,1.),vec3(.4545)); gl_Position=projectionMatrix*viewMatrix*w; }`, fragmentShader: 'varying vec3 c; void main(){ gl_FragColor=vec4(c,1.); }' });
const ball = (r, w = 14, h = 10) => new THREE.SphereGeometry(r, w, h), rod = (a, b, h, n = 16) => new THREE.CylinderGeometry(a, b, h, n);

// ---------- ekran: har xodimning ishi shu yerda jonlanadi ----------
const screenShader = {
  vertexShader: 'attribute vec4 own; attribute vec2 kind; uniform vec4 uS[10]; varying vec2 u; varying vec3 uC; varying float uT,uOn,uP,uAsp,uK; void main(){ u=uv; vec4 s=uS[int(own.w+.5)]; uC=own.rgb; uT=s.x; uOn=s.y; uP=s.z; uK=kind.x; uAsp=kind.y; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: `varying vec2 u; varying vec3 uC; varying float uT,uOn,uP,uAsp,uK;
    float h(float n){ return fract(sin(n*91.7)*43758.5); }
    float box(vec2 p,vec2 a,vec2 b){ vec2 s=step(a,p)*step(p,b); return s.x*s.y; }
    void main(){ vec2 p=u; vec2 q=abs(p-.5)-vec2(.5-.05/uAsp,.45); q.x*=uAsp; float edge=length(max(q,0.)); if(edge>.05) discard;
      vec3 c=mix(vec3(.018,.028,.06),uC*.14,p.y*.8+.1); float on=.28+uOn*.72, sp=uT*(.05+uOn*.5), a=0.; vec3 k=uC;
      if(uK<0.5){ float y=(1.-p.y)*13.+floor(sp*3.)+smoothstep(.55,1.,fract(sp*3.)); float r=floor(y), f=fract(y), in0=.07+.05*floor(h(r)*4.), x=p.x-in0; float w1=.1+h(r+3.)*.22, w2=w1+.03+h(r+7.)*.3; float line=step(.28,f)*step(f,.68);
        a=line*(step(0.,x)*step(x,w1)); k=mix(uC,vec3(1.),.15); float b=line*step(w1+.025,x)*step(x,w2)*step(.2,h(r+1.)); c+=b*mix(vec3(.55,.6,.8),vec3(1.,.75,.4),step(.65,h(r+9.)))*.55*on; }
      else if(uK<1.5){ for(int i=0;i<4;i++){ float n=float(i), s=.5+.5*sin(uT*(.4+uOn)+n*1.7); vec2 o=vec2(.08+.22*n,.2+.12*s); c+=box(p,o,o+vec2(.18,.42))*mix(uC,vec3(h(n+2.),h(n+5.),1.),.45)*.62*on; } a=box(p,vec2(.08,.82),vec2(.08+.5*(.4+.6*uOn),.87)); }
      else if(uK<2.5){ float n=floor(p.x*11.), f=fract(p.x*11.), v0=.12+.55*h(n+2.)*(0.75+.25*sin(uT*(.6+uOn*2.)+n)); a=step(.2,f)*step(f,.8)*step(.1,p.y)*step(p.y,.1+v0); k=mix(uC,vec3(1.),p.y*.5); float g=.55+.24*sin(p.x*7.+uT*.6); a+=smoothstep(.018,.004,abs(p.y-g-.08))*.9; }
      else if(uK<3.5){ float y=(1.-p.y)*5.+sp*1.2, r=floor(y), f=fract(y), me=step(.5,h(r+4.)), w=.28+h(r)*.35, x0=mix(.07,.93-w,me); a=step(.18,f)*step(f,.8)*step(x0,p.x)*step(p.x,x0+w); k=mix(vec3(.5,.58,.78),uC,me); a*=.85; }
      else if(uK<4.5){ float y=(1.-p.y)*7., r=floor(y), f=fract(y), done=step(r,mod(uT*(.25+uOn*1.4),9.)); a=step(.3,f)*step(f,.66)*step(.2,p.x)*step(p.x,.45+h(r)*.45)*.5; float t=box(vec2(p.x,f),vec2(.07,.24),vec2(.135,.74)); c+=t*mix(vec3(.3,.34,.45),vec3(.25,.95,.55),done)*on; k=vec3(.75,.8,.95); }
      else { float d=length((p-.5)*vec2(uAsp,1.)); a=0.; for(int i=0;i<3;i++){ float n=float(i); a+=smoothstep(.02,.004,abs(p.y-.5-(.09+.13*uOn)*sin(p.x*(6.+n*4.)+uT*(1.+uOn*4.)+n)*exp(-pow((p.x-.5)*2.6,2.))))*(.9-n*.25); } a+=exp(-d*d*16.)*.35*uOn; }
      c+=a*k*on; if(uP>0.) c=mix(c,mix(vec3(.2),uC*1.5,step(p.x,uP)),step(p.y,.035)*.9);
      c*=.9+.1*sin(p.y*240.); c+=uC*.35*smoothstep(.03,.05,edge); gl_FragColor=vec4(pow(c,vec3(.72)),1.); }`,
};
const quadVert = 'varying vec2 u; void main(){ u=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }';
/** Bir xil turdagi tekis bo'laklar (ekranlar, gilamlar, oynalar) bitta geometriyada: bitta chizish buyrug'i. */
function sheet(list, extra = {}) {
  const g = new THREE.BufferGeometry(), idx = [], pos = [], uv = [], more = Object.fromEntries(Object.keys(extra).map((k) => [k, []])); let o = 0;
  list.forEach((q, i) => { const n = q.attributes.position.count; pos.push(...q.attributes.position.array); uv.push(...q.attributes.uv.array); for (const j of q.index.array) idx.push(j + o); for (const k of Object.keys(extra)) for (let j = 0; j < n; j++) more[k].push(...extra[k][i]); o += n; q.dispose(); });
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); for (const k of Object.keys(extra)) g.setAttribute(k, new THREE.Float32BufferAttribute(more[k], extra[k][0].length)); g.setIndex(idx);
  return g;
}
const state4 = { value: Array.from({ length: 10 }, () => new THREE.Vector4()) }, rug4 = { value: Array.from({ length: 10 }, () => new THREE.Vector4()) }, spot4 = { value: Array.from({ length: 10 }, () => new THREE.Vector4()) };

// ---------- xona ----------
function floorTexture() {
  const c = document.createElement('canvas'); c.width = 1280; c.height = 832; const g = c.getContext('2d');
  g.fillStyle = '#33405f'; g.fillRect(0, 0, 1280, 832);
  for (let y = 0, r = 0; y < 832; y += 26, r++) for (let x = -(r % 3) * 70; x < 1280; x += 210) { const n = Math.random(); g.fillStyle = `hsl(${222 + n * 6},${26 + n * 6}%,${25 + n * 5}%)`; g.fillRect(x + 1, y + 1, 208, 24); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
/** Derazadan ko'rinadigan shahar: haqiqiy soatga qarab kunduz yoki tun. */
function drawSky(h) {
  const day = smooth(6, 8.5, h) * (1 - smooth(17, 19.5, h)), dusk = Math.max(0, 1 - Math.abs(h - 18.3) / 1.8, 1 - Math.abs(h - 7) / 1.4);
  const g = sky.ctx, W = 1024, H = 300, mix = (a, b, q) => new THREE.Color(a).lerp(new THREE.Color(b), q).getStyle();
  const grad = g.createLinearGradient(0, 0, 0, H); grad.addColorStop(0, mix(mix('#070b20', '#3f8fe8', day), '#5b4b9a', dusk * 0.6)); grad.addColorStop(1, mix(mix('#1a2450', '#cfe8ff', day), '#ff9d6b', dusk * 0.85));
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  if (day < 0.5) for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.7 * (1 - day)})`; g.fillRect(Math.random() * W, Math.random() * 150, 1.6, 1.6); }
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let layer = 0; layer < 2; layer++) for (let x = -10; x < W;) { const w = 26 + rnd() * 46, b = 70 + rnd() * (layer ? 90 : 140); g.fillStyle = mix(layer ? '#0c1330' : '#141d44', layer ? '#5d7fae' : '#8fb0d6', day); g.fillRect(x, H - b, w, b); for (let yy = H - b + 8; yy < H - 6; yy += 11) for (let xx = x + 5; xx < x + w - 6; xx += 9) if (rnd() < 0.42) { g.fillStyle = `rgba(255,214,140,${(1 - day) * (0.35 + rnd() * 0.6)})`; g.fillRect(xx, yy, 4, 5); } x += w + 3; }
  sky.tex.needsUpdate = true;
  lights.sun.color.set(mix(mix('#8fa6ff', '#fff4e0', day), '#ffb98a', dusk * 0.7)); lights.sun.intensity = 1.5 + day * 1.1; lights.hemi.intensity = 1.55 + day * 0.75;
}
const lights = {};
function build(actors) {
  renderer = new THREE.WebGLRenderer({ antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false; gpu = gpuTimer(renderer);
  scene = new THREE.Scene(); scene.background = new THREE.Color('#0a0e1c');
  camera = new THREE.PerspectiveCamera(30, 2, 1, 90);
  lights.hemi = new THREE.HemisphereLight('#c9d8ff', '#2c3350', 1.6); lights.sun = new THREE.DirectionalLight('#fff', 2);
  lights.sun.castShadow = true; lights.sun.shadow.mapSize.set(2048, 2048); Object.assign(lights.sun.shadow.camera, { left: -13, right: 13, top: 10, bottom: -10, near: 1, far: 40 }); lights.sun.shadow.bias = -0.0008; lights.sun.shadow.normalBias = 0.03;
  lights.sun.layers.enable(1); scene.add(lights.hemi, lights.sun);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(20, 13), null); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; ground.layers.enable(1); ground.renderOrder = 9; scene.add(ground);
  baked = { ground, lit: new THREE.MeshLambertMaterial({ map: floorTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), ghost: new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), cam: new THREE.OrthographicCamera(-10, 10, 6.5, -6.5, 1, 40), to: new THREE.WebGLRenderTarget(1600, 1040, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, depthBuffer: false }) };
  baked.cam.position.y = 20; baked.cam.up.set(0, 0, -1); baked.cam.lookAt(0, 0, 0); baked.cam.layers.set(1); baked.to.texture.anisotropy = 4; baked.show = new THREE.MeshBasicMaterial({ map: baked.to.texture }); ground.material = baked.show;

  const S = [], wall = '#3a4568', wood = '#c99f72', dark = '#1b2238', steel = '#8792b3', white = '#e9edf8';
  S.push([at(rbox(20.6, 0.5, 13.6, 0.12), 0, -0.262, 0), '#1c2440'], [at(rbox(20.3, 3.7, 0.22, 0.05), 0, 1.75, -6.62), wall], [at(rbox(0.22, 3.7, 13.2, 0.05), -10.1, 1.75, 0), '#34405f'], [at(rbox(20.2, 0.14, 0.08, 0.03), 0, 0.09, -6.47), '#222b47'], [at(rbox(0.08, 0.14, 13, 0.03), -9.96, 0.09, 0), '#222b47']);
  for (const x of [-7.4, 7.4]) { S.push([at(rbox(4.5, 0.1, 0.16, 0.03), x, 3.12, -6.46), white], [at(rbox(4.5, 0.12, 0.3, 0.03), x, 1.08, -6.4), white]); for (const d of [-2.2, 0, 2.2]) S.push([at(rbox(0.09, 2.1, 0.14, 0.03), x + d, 2.1, -6.46), white]); }
  const glow = { q: [], own: [], kind: [], rug: [], q2: [] }; for (let i = 0; i < 10; i++) glow.q2.push(at(new THREE.PlaneGeometry(1, 1), 0, 0, 0, Math.PI));
  for (const [key, [x, z]] of Object.entries(SEATS)) {
    const a = actors[key], c = a?.color || '#6c72f5', big = key === 'boss' ? 1.25 : 1, W = 1.86 * big;
    S.push([at(rbox(W, 0.075, 0.86, 0.035), x, 0.8, z + 0.86), key === 'boss' ? '#7a4a2c' : wood], [at(rbox(W - 0.16, 0.42, 0.04, 0.02), x, 0.52, z + 1.2), dark], [at(rbox(W - 0.5, 0.035, 0.05, 0.015), x, 0.36, z + 1.23), c]);
    for (const dx of [-1, 1]) S.push([at(rbox(0.07, 0.78, 0.72, 0.03), x + dx * (W / 2 - 0.08), 0.39, z + 0.86), steel]);
    S.push([at(rbox(0.52, 0.03, 0.17, 0.012), x, 0.855, z + 0.62), '#2a3350'], [at(rbox(0.1, 0.03, 0.15, 0.015), x + 0.4, 0.855, z + 0.62), white], [at(rod(0.055, 0.05, 0.13), x - W / 2 + 0.24, 0.9, z + 0.72), c], [at(rbox(0.3, 0.05, 0.38, 0.01), x + W / 2 - 0.3, 0.862, z + 0.96, 0, 0.2), white], [at(rbox(0.26, 0.04, 0.34, 0.01), x + W / 2 - 0.29, 0.9, z + 0.95, 0, -0.1), c]);
    // stul
    S.push([at(rbox(0.56, 0.1, 0.54, 0.05), x, 0.5, z - 0.02), '#252d49'], [at(rbox(0.52, 0.66, 0.09, 0.045), x, 0.92, z - 0.3, -0.08), '#2c3557'], [at(rod(0.035, 0.035, 0.36, 8), x, 0.28, z), steel], [at(rod(0.3, 0.32, 0.05, 20), x, 0.06, z), '#20273f']);
    // orqadagi katta ekran ramkasi
    S.push([at(rbox(1.92 * big, 1.16 * big, 0.08, 0.05), x, 1.72 + (big - 1) * 0.4, z - 0.86), '#10162a'], [at(rbox(0.1, 1.2, 0.07, 0.03), x, 0.6, z - 0.9), steel], [at(rbox(0.9, 0.05, 0.34, 0.02), x, 0.03, z - 0.88), steel]);
    const tone = new THREE.Color(c), id = Object.keys(SEATS).indexOf(key); seat[key] = id;
    glow.q.push(at(new THREE.PlaneGeometry(1.8 * big, 1.04 * big), x, 1.72 + (big - 1) * 0.4, z - 0.815)); glow.own.push([tone.r, tone.g, tone.b, id]); glow.kind.push([KIND[key], 1.8 / 1.04]);
    glow.rug.push(at(new THREE.PlaneGeometry(3.1, 3.1), x, 0.012, z + 0.35, -Math.PI / 2));
  }
  // qabulxona peshtaxtasi, divan, qahva, server, gullar
  S.push([at(rbox(2.7, 0.94, 0.22, 0.06), -7.3, 0.47, -0.98), '#2b355a'], [at(rbox(2.9, 0.07, 0.4, 0.03), -7.3, 0.97, -1.0), white]);
  S.push([at(rbox(2.3, 0.34, 0.86, 0.1), -4.3, 0.3, -5.75), '#6d5bd0'], [at(rbox(2.3, 0.6, 0.24, 0.1), -4.3, 0.66, -6.12), '#5e4dc0'], [at(rbox(0.24, 0.5, 0.86, 0.1), -5.4, 0.44, -5.75), '#5e4dc0'], [at(rbox(0.24, 0.5, 0.86, 0.1), -3.2, 0.44, -5.75), '#5e4dc0'], [at(rod(0.42, 0.42, 0.05, 28), -4.3, 0.42, -4.45), wood], [at(rod(0.05, 0.05, 0.4, 10), -4.3, 0.21, -4.45), steel]);
  S.push([at(rbox(1.5, 0.92, 0.56, 0.05), 4.4, 0.46, -6.1), '#2b355a'], [at(rbox(1.56, 0.06, 0.62, 0.025), 4.4, 0.95, -6.08), white], [at(rbox(0.46, 0.56, 0.4, 0.06), 4.15, 1.26, -6.12), '#20273f'], [at(rbox(0.3, 0.1, 0.05, 0.02), 4.15, 1.4, -5.92), '#ef6461'], [at(rod(0.05, 0.04, 0.1), 4.6, 1.03, -6), white], [at(rod(0.05, 0.04, 0.1), 4.78, 1.03, -6.1), '#f59e42']);
  for (const z of [-1.9, -0.9]) S.push([at(rbox(0.9, 2.1, 0.8, 0.05), -9.45, 1.05, z + 3.6), '#161d33'], [at(rbox(0.03, 1.9, 0.66, 0.01), -8.99, 1.05, z + 3.6), '#0c1122']);
  for (const [x, z, s] of [[-9.3, -5.9, 1.2], [9.3, -5.9, 1.1], [9.4, 1.6, 1], [2.45, -5.9, 0.95], [-9.35, 5.9, 1]]) {
    S.push([at(rod(0.27 * s, 0.2 * s, 0.46 * s, 20), x, 0.23 * s, z), white], [at(rod(0.245 * s, 0.245 * s, 0.03, 20), x, 0.46 * s, z), '#4a3526']);
    for (let i = 0; i < 9; i++) { const q = i * 2.4, tilt = 0.25 + (i % 3) * 0.26; S.push([at(new THREE.SphereGeometry(0.13 * s, 8, 6), x + Math.cos(q) * tilt * 0.8 * s, (0.86 + (i % 4) * 0.17) * s, z + Math.sin(q) * tilt * 0.8 * s, Math.sin(q) * tilt, 0, -Math.cos(q) * tilt, [0.8, 2.5, 0.42]), i % 2 ? '#2f9e5b' : '#46b877']); }
  }
  // gologramma stoli
  S.push([at(rod(0.95, 1.05, 0.16, 40), -3.9, 0.08, -1.1), '#20294a'], [at(rod(0.5, 0.62, 0.62, 32), -3.9, 0.45, -1.1), '#2b355a'], [at(rod(0.86, 0.72, 0.1, 40), -3.9, 0.8, -1.1), '#141b30']);
  // rahbar xonasi ramkasi
  for (const x of [-2.75, 2.75]) S.push([at(rbox(0.07, 2.5, 0.07, 0.02), x, 1.25, -2.86), steel], [at(rbox(0.05, 0.05, 3.6, 0.02), x, 2.48, -4.7), steel]);
  S.push([at(rbox(5.5, 0.05, 0.05, 0.02), 0, 2.48, -2.86), steel], [at(rbox(0.06, 2.5, 0.06, 0.02), 0.72, 1.25, -2.86), steel], [at(rbox(0.06, 2.5, 0.06, 0.02), 1.98, 1.25, -2.86), steel]);
  scene.add(new THREE.Mesh(sheet(glow.q, { own: glow.own, kind: glow.kind }), new THREE.ShaderMaterial({ ...screenShader, uniforms: { uS: state4 } })));
  scene.add(new THREE.Mesh(sheet(glow.rug, { own: glow.own }), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uS: rug4 }, vertexShader: 'attribute vec4 own; uniform vec4 uS[10]; varying vec2 u,s; varying vec3 c; void main(){ u=uv*2.-1.; c=own.rgb; s=uS[int(own.w+.5)].xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying vec2 u,s; varying vec3 c; void main(){ float r=length(u); if(r>1.) discard; float ring=smoothstep(.03,.0,abs(r-.93)), run=s.y>.01&&ring>0.?.5+.5*cos(atan(u.y,u.x)-s.x*2.5):0.; gl_FragColor=vec4(c,(1.-smoothstep(.3,1.,r))*(.1+s.y*.24)+ring*(.35+s.y*run*.9)); }' })));
  const spots = new THREE.Mesh(sheet(glow.q2, { own: glow.own }), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uS: spot4 }, vertexShader: 'attribute vec4 own; uniform vec4 uS[10]; varying vec2 u; void main(){ u=uv*2.-1.; vec4 s=uS[int(own.w+.5)]; gl_Position=projectionMatrix*viewMatrix*vec4(position.x+s.x,.02,position.y+s.z,1.); }', fragmentShader: 'varying vec2 u; void main(){ gl_FragColor=vec4(0.,0.,.02,.5*(1.-smoothstep(.25,1.,length(u)))); }' })); spots.frustumCulled = false; scene.add(spots);
  const room = new THREE.Mesh(merge(S), solid); room.castShadow = true; room.layers.enable(1); scene.add(room); baked.room = room;

  const glass = new THREE.MeshBasicMaterial({ color: '#9fc4ff', transparent: true, opacity: 0.085, depthWrite: false, side: THREE.DoubleSide });
  const panes = [], pane = (w, x, z, ry = 0) => panes.push(at(new THREE.PlaneGeometry(w, 2.4), x, 1.24, z, 0, ry));
  pane(3.4, -1.02, -2.86); pane(0.76, 2.37, -2.86); pane(3.6, -2.75, -4.68, Math.PI / 2); pane(3.6, 2.75, -4.68, Math.PI / 2); scene.add(new THREE.Mesh(sheet(panes), glass));

  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; return { ctx: c.getContext('2d'), tex }; };
  sky = canvas(1024, 300);
  const views = [[-7.4, 0], [7.4, 0.5]].map(([x, o]) => { const g = at(new THREE.PlaneGeometry(4.4, 2), x, 2.1, -6.5), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 0.5 + o); return g; });
  scene.add(new THREE.Mesh(sheet(views), new THREE.MeshBasicMaterial({ map: sky.tex, toneMapped: false })));
  tv = canvas(768, 400); tv.sig = '';
  const board = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 1.62), new THREE.MeshBasicMaterial({ map: tv.tex, toneMapped: false })); board.position.set(0, 2.62, -6.48); scene.add(board);
  // yorug'lik chiziqlari va server chiroqlari
  const strip = (w, x, y, z, ry = 0) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.05), new THREE.MeshBasicMaterial({ color: '#4ee3ff', toneMapped: false })); m.position.set(x, y, z); m.rotation.y = ry; scene.add(m); leds.push(m); };
  strip(20, 0, 3.52, -6.49); strip(13, -9.97, 3.52, 0, Math.PI / 2);
  const rack = new THREE.Mesh(new THREE.PlaneGeometry(1.66, 1.84), new THREE.ShaderMaterial({ uniforms: { uT: { value: 0 }, uOn: { value: 0 }, uC: { value: new THREE.Color() } }, vertexShader: quadVert, fragmentShader: 'varying vec2 u; uniform float uT,uOn; uniform vec3 uC; float h(vec2 n){ return fract(sin(dot(n,vec2(12.9,78.2)))*43758.5); } void main(){ vec2 g=u*vec2(18.,20.), i=floor(g), f=fract(g)-.5; float s=step(.55,h(i)), b=step(.35,h(i+floor(uT*(1.+uOn*7.)*(.3+h(i.yx))))); vec3 k=mix(uC,vec3(.3,1.,.55),step(.7,h(i+3.))); gl_FragColor=vec4(vec3(.012,.018,.04)+k*s*b*smoothstep(.42,.15,length(f*vec2(1.,1.6))),1.); }' }));
  rack.position.set(-8.96, 1.05, 2.2); rack.rotation.y = Math.PI / 2; scene.add(rack); leds.rack = rack;

  buildHolo();
  people = {}; for (const key of Object.keys(SEATS)) if (actors[key]) people[key] = person(actors[key]);
  gather();
  // xona alohida, videokartaga mos o'lchamda chiziladi; yozuvlar esa doim ekran tiniqligida
  blit = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { uMap: { value: null }, uPx: { value: new THREE.Vector2() } }, vertexShader: 'varying vec2 u; void main(){ u=uv; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: `varying vec2 u; uniform sampler2D uMap; uniform vec2 uPx;
    float l(vec3 c){ return dot(c,vec3(.299,.587,.114)); }
    void main(){ vec3 m=texture2D(uMap,u).rgb, o=m; // qirralar silliqligi (FXAA)
      float nw=l(texture2D(uMap,u+vec2(-.5,.5)*uPx).rgb), ne=l(texture2D(uMap,u+vec2(.5,.5)*uPx).rgb), sw=l(texture2D(uMap,u+vec2(-.5,-.5)*uPx).rgb), se=l(texture2D(uMap,u+vec2(.5,-.5)*uPx).rgb), c=l(m), lo=min(c,min(min(nw,ne),min(sw,se))), hi=max(c,max(max(nw,ne),max(sw,se)));
      if(hi-lo>max(.025,hi*.08)){ vec2 d=vec2((sw+se)-(nw+ne),(nw+sw)-(ne+se)); float k=1./(min(abs(d.x),abs(d.y))+max((nw+ne+sw+se)*.02,.004)); d=clamp(d*k,-6.,6.)*uPx;
        vec3 a=.5*(texture2D(uMap,u-d*.1667).rgb+texture2D(uMap,u+d*.1667).rgb), b=a*.5+.25*(texture2D(uMap,u-d*.5).rgb+texture2D(uMap,u+d*.5).rgb); float t=l(b); o=t<lo||t>hi?a:b; }
      vec2 p=u-.5; gl_FragColor=vec4(o*(1.-dot(p,p)*.42),1.); }` })); blit.frustumCulled = false; blit.renderOrder = -1;
  hud = new THREE.Scene(); hud.add(blit); hudCam = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);
  scene.traverse((o) => { if (o.isMesh && o.parent === scene) { o.updateMatrix(); o.matrixAutoUpdate = false; } });
  paint();
}
/** Polga tushadigan yumshoq soyalar: quyosh va osmonning 28 nuqtasidan bir marta hisoblab, rasmga yoziladi. */
function bakeFloor() {
  const { ground, room, lit, ghost, show, cam: eye, to } = baked, { sun, hemi } = lights, power = sun.intensity, tint = sun.color.clone(), bg = scene.background, SUN = 12, SKY = 16;
  light.uSky.value.copy(hemi.color).multiplyScalar(hemi.intensity); light.uGround.value.copy(hemi.groundColor).multiplyScalar(hemi.intensity); light.uSun.value.copy(tint).multiplyScalar(power);
  scene.background = null; ground.material = lit; room.material = ghost; hemi.visible = false; renderer.autoClear = false; renderer.setRenderTarget(to); renderer.setClearColor(0, 1); renderer.clear(true, false, false);
  for (let i = 0; i < SUN + SKY; i++) {
    const day = i < SUN, n = day ? i : i - SUN, r = Math.sqrt((n + 0.5) / (day ? SUN : SKY)), a = n * 2.39996;
    if (day) { sun.position.set(-7 + Math.cos(a) * r * 1.3, 15, 9 + Math.sin(a) * r * 1.3); sun.color.copy(tint); sun.intensity = power / SUN; }
    else { const y = Math.max(0.3, Math.sqrt(1 - r * r)); sun.position.set(Math.cos(a) * r, y, Math.sin(a) * r).normalize(); sun.intensity = hemi.intensity / SKY / sun.position.y; sun.position.multiplyScalar(19); sun.color.copy(hemi.color); }
    renderer.shadowMap.needsUpdate = true; renderer.render(scene, eye);
  }
  sun.color.copy(tint); sun.intensity = power; hemi.visible = true; scene.background = bg; ground.material = show; room.material = solid; renderer.autoClear = true; renderer.setRenderTarget(null);
}
function paint() {
  const c = new THREE.Color((THEMES[theme] || THEMES.kosmos).start);
  leds.forEach((m) => m.material.color.copy(c)); leds.rack.material.uniforms.uC.value.copy(c);
  holo.core.material.color.copy(c); holo.dust.material.uniforms.uC.value.copy(c); holo.ring.material.uniforms.uC.value.copy(c);
}

/** Markaziy gologramma: joriy ishning necha foizi tayyorligini ko'rsatadi. */
function buildHolo() {
  const g = new THREE.Group(); g.position.set(-3.9, 0.86, -1.1); scene.add(g);
  const add = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
  const core = new THREE.LineSegments(new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(0.46, 1)), new THREE.LineBasicMaterial({ color: '#4ee3ff', opacity: 0.75, ...add })); core.position.y = 0.92; g.add(core);
  const n = 420, pos = new Float32Array(n * 3), rnd = new Float32Array(n); for (let i = 0; i < n; i++) { const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * 0.74; pos.set([Math.cos(a) * r, Math.random(), Math.sin(a) * r], i * 3); rnd[i] = Math.random(); }
  const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); dg.setAttribute('rnd', new THREE.BufferAttribute(rnd, 1));
  const dust = new THREE.Points(dg, new THREE.ShaderMaterial({ ...add, uniforms: { uT: { value: 0 }, uOn: { value: 0 }, uC: { value: new THREE.Color() }, uS: { value: 1 } }, vertexShader: 'attribute float rnd; uniform float uT,uOn,uS; varying float a; void main(){ float y=fract(position.y+uT*(.06+uOn*.22)*(.5+rnd)); a=(1.-y)*.9; vec3 p=vec3(position.x*(1.-y*.45),y*1.7,position.z*(1.-y*.45)); vec4 mv=modelViewMatrix*vec4(p,1.); gl_Position=projectionMatrix*mv; gl_PointSize=(1.4+rnd*3.)*uS*24./-mv.z; }', fragmentShader: 'uniform vec3 uC; varying float a; void main(){ float d=length(gl_PointCoord-.5); if(d>.5) discard; gl_FragColor=vec4(uC,a*smoothstep(.5,.1,d)); }' })); dust.frustumCulled = false; g.add(dust);
  const ring = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.1), new THREE.ShaderMaterial({ ...add, side: THREE.DoubleSide, uniforms: { uP: { value: 0 }, uC: { value: new THREE.Color() } }, vertexShader: 'varying vec2 u; void main(){ u=uv*2.-1.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying vec2 u; uniform float uP; uniform vec3 uC; void main(){ float r=length(u), e=smoothstep(.055,.03,abs(r-.82)); float a=atan(u.x,-u.y)/6.2831853; a=a<0.?a+1.:a; float tick=smoothstep(.02,.0,abs(r-.95))*step(.5,fract(a*36.)); gl_FragColor=vec4(uC,e*mix(.14,1.,step(a,uP))+tick*.4); }' })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.05; g.add(ring);
  holo = { g, core, dust, ring, on: 0, p: 0 };
}

// ---------- xodimlar ----------
/** Qismlar (bosh, qo'l, oyoq…) alohida harakatlanadi, lekin hammasi bitta buyruq bilan chiziladi. */
function gather() {
  const joints = Object.values(people).flatMap((p) => p.joints), n = joints.length, total = joints.reduce((k, j) => k + j.userData.geo.attributes.position.count, 0), g = new THREE.BufferGeometry(), idx = [], bone = new Float32Array(total); let o = 0;
  const buf = { position: new Float32Array(total * 3), normal: new Float32Array(total * 3), color: new Float32Array(total * 3) };
  joints.forEach((j, i) => { const q = j.userData.geo, c = q.attributes.position.count; for (const k of Object.keys(buf)) buf[k].set(q.attributes[k].array, o * 3); bone.fill(i, o, o + c); for (const x of q.index.array) idx.push(x + o); o += c; q.dispose(); });
  for (const k of Object.keys(buf)) g.setAttribute(k, new THREE.BufferAttribute(buf[k], 3)); g.setAttribute('bone', new THREE.BufferAttribute(bone, 1)); g.setIndex(idx);
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexColors: true, uniforms: { ...light, uM: { value: joints.map((j) => j.matrixWorld) } }, vertexShader: `attribute float bone; uniform mat4 uM[${n}];\n${solid.vertexShader.replace('vec4 w=modelMatrix*', 'mat4 b=uM[int(bone+.5)]; vec4 w=b*').replace('mat3(modelMatrix)', 'mat3(b)')}`, fragmentShader: solid.fragmentShader }));
  m.frustumCulled = false; m.renderOrder = -1; scene.add(m); crowd = { m, joints };
}
function person(a) {
  const [x, z] = SEATS[a.key], root = new THREE.Group(); root.position.set(x, 0, z); scene.add(root);
  const body = new THREE.Group(); root.add(body);
  const skin = a.skin || '#dfe7f5', shirt = a.color, shade = new THREE.Color(shirt).multiplyScalar(0.72).getStyle(), hair = a.hair || '#222', H = [], T = [];
  if (a.robot) {
    H.push([rbox(0.54, 0.42, 0.42, 0.13), white0], [at(rbox(0.44, 0.24, 0.06, 0.05), 0, 0, 0.2), '#0d1326'], [at(ball(0.05), -0.1, 0.01, 0.23), '#5ff2e6'], [at(ball(0.05), 0.1, 0.01, 0.23), '#5ff2e6'], [at(rod(0.015, 0.015, 0.16, 8), 0, 0.28, 0), '#8792b3'], [at(ball(0.045), 0, 0.38, 0), shirt], [at(rbox(0.07, 0.2, 0.2, 0.03), -0.3, 0, 0), shirt], [at(rbox(0.07, 0.2, 0.2, 0.03), 0.3, 0, 0), shirt]);
    T.push([at(rbox(0.52, 0.56, 0.36, 0.15), 0, 0.3, 0), white0], [at(ball(0.075), 0, 0.36, 0.165), shirt]);
  } else {
    H.push([at(ball(0.25, 20, 14), 0, 0, 0, 0, 0, 0, [0.96, 1.04, 0.96]), skin], [at(new THREE.SphereGeometry(0.272, 24, 14, 0, TAU, 0, Math.PI * 0.5), 0, 0.03, -0.025, -0.24), hair], [at(ball(0.034), -0.085, 0.015, 0.222), '#1a1c26'], [at(ball(0.034), 0.085, 0.015, 0.222), '#1a1c26'], [at(ball(0.036), 0, -0.045, 0.24), skin], [at(new THREE.TorusGeometry(0.062, 0.012, 6, 14, Math.PI), 0, -0.085, 0.222, 0.2, 0, Math.PI), '#a0483f'], [at(ball(0.05), -0.245, -0.01, 0), skin], [at(ball(0.05), 0.245, -0.01, 0), skin]);
    if (a.long) H.push([at(rbox(0.52, 0.52, 0.2, 0.1), 0, -0.12, -0.17), hair]);
    if (a.beret) H.push([at(ball(0.27, 20, 12), 0.05, 0.2, -0.02, 0, 0, -0.2, [1.12, 0.42, 1.08]), '#c0395a'], [at(ball(0.03), 0.08, 0.33, 0), '#c0395a']);
    if (a.glasses) for (const s of [-1, 1]) H.push([at(new THREE.TorusGeometry(0.07, 0.012, 8, 20), s * 0.09, 0.015, 0.245), '#11141f']);
    if (a.phones) H.push([at(new THREE.TorusGeometry(0.285, 0.028, 8, 24, Math.PI), 0, 0.03, 0), '#1c2338'], [at(rod(0.09, 0.09, 0.07), -0.28, 0, 0, 0, 0, Math.PI / 2), shirt], [at(rod(0.09, 0.09, 0.07), 0.28, 0, 0, 0, 0, Math.PI / 2), shirt]);
    if (a.key === 'boss') H.push([at(rod(0.17, 0.15, 0.09, 24), 0, 0.3, 0), '#ffce54'], ...Array.from({ length: 5 }, (_, i) => [at(new THREE.ConeGeometry(0.045, 0.12, 8), Math.cos(i * TAU / 5) * 0.14, 0.38, Math.sin(i * TAU / 5) * 0.14), '#ffce54']));
    T.push([at(new THREE.CapsuleGeometry(0.235, 0.3, 8, 20), 0, 0.3, 0, 0, 0, 0, [1.08, 1, 0.8]), shirt], [at(rod(0.08, 0.09, 0.12), 0, 0.62, 0), skin], [at(new THREE.ConeGeometry(0.09, 0.16, 3), 0, 0.53, 0.165, Math.PI, 0, 0), '#f4f6fc']);
    if (a.key === 'boss' || a.key === CORE) T.push([at(rbox(0.055, 0.28, 0.03, 0.012), 0, 0.38, 0.205), a.key === 'boss' ? '#b03030' : '#232a45']);
  }
  const joints = [], joint = (list) => { const m = new THREE.Object3D(); m.userData.geo = merge(list); joints.push(m); return m; };
  const head = joint(H), torso = joint(T); head.position.y = 0.88; body.add(torso, head);
  const limb = (r, len, c1, c2, foot) => { const m = joint([[at(new THREE.CapsuleGeometry(r, len, 5, 10), 0, -len / 2, 0), c1], [foot ? at(rbox(r * 2.1, 0.11, 0.28, 0.05), 0, -len - 0.06, 0.06) : at(ball(r * 1.15), 0, -len - 0.03, 0), c2]]); body.add(m); return m; };
  const arms = [-1, 1].map((s) => { const m = limb(0.075, 0.38, a.robot ? '#c9d3ea' : shade, a.robot ? shirt : skin); m.position.set(s * 0.31, 0.52, 0.02); return m; });
  const legs = [-1, 1].map((s) => { const m = limb(0.095, 0.44, a.robot ? '#8792b3' : '#27304f', '#11152a', true); m.position.set(s * 0.125, 0.06, 0); return m; });
  const paper = joint([[rbox(0.3, 0.38, 0.035, 0.012), '#f4f6fc'], [at(rbox(0.3, 0.09, 0.04, 0.012), 0, 0.15, 0.001), shirt]]); paper.position.set(0, 0.36, 0.36); paper.rotation.x = -0.5; paper.visible = false; body.add(paper);
  return { joints, key: a.key, root, body, head, torso, arms, legs, paper, home: [x, z], plan: [], sit: 1, on: 0, ry: 0, step: 0, phase: Math.random() * 9, look: 0, hover: 0, away: false };
}
const white0 = '#e6ecfa';
/** O'rindiqdan yo'lakka chiqib, manzilgacha yurish va qaytish rejasi. */
function visit(p, to, { carry = false, wait = 1.1, face = -Math.PI / 2, direct = false } = {}) {
  if (!p || p.plan.length) return false;
  const [hx, hz] = p.home, out = [hx + SIDE, hz], lane = [hx + SIDE, AISLE], [tx, tz] = to;
  const route = direct ? [out, [tx, hz + 0.01], to] : [out, lane, [tx, AISLE], to];
  p.plan = [{ carry, up: true }, ...route.map((q) => ({ to: q })), { wait, face }, { carry: false }, ...route.slice(0, -1).reverse().map((q) => ({ to: q })), { to: p.home }, { sit: true }]; p.away = true;
  return true;
}
function moveMan(p, a, dt) {
  const s = p.plan[0]; let walking = false, face = 0;
  if (s) {
    if (s.to) {
      const dx = s.to[0] - p.root.position.x, dz = s.to[1] - p.root.position.z, d = Math.hypot(dx, dz), stride = dt * (a.working && p.plan.length < 6 ? 4.6 : 2.5);
      if (d <= stride) { p.root.position.x = s.to[0]; p.root.position.z = s.to[1]; p.plan.shift(); } else { p.root.position.x += dx / d * stride; p.root.position.z += dz / d * stride; }
      if (d > 0.02) p.goal = Math.atan2(dx, dz); walking = true;
    } else if (s.wait !== undefined) { s.wait -= dt; p.goal = s.face; if (s.wait <= 0) p.plan.shift(); } else { if (s.carry !== undefined) p.paper.visible = s.carry; if (s.sit) p.away = false; p.plan.shift(); }
    face = p.goal || 0;
  }
  let turn = ((face - p.ry + Math.PI) % TAU + TAU) % TAU - Math.PI; p.ry += turn * Math.min(1, dt * 10);
  p.sit += ((p.away ? 0 : 1) - p.sit) * Math.min(1, dt * 7); p.on += ((a.working ? 1 : 0) - p.on) * Math.min(1, dt * 4); p.step += dt * (walking ? 9.5 : 0);
  const t = now + p.phase, w = walking ? Math.sin(p.step) : 0, type = p.on * p.sit;
  p.root.rotation.y = p.ry; p.body.position.y = 0.6 + (1 - p.sit) * 0.02 + Math.abs(w) * 0.045 + Math.sin(t * 1.7) * 0.008 + p.hover * 0.05;
  p.torso.rotation.x = 0.05 * p.sit + type * 0.08; p.torso.scale.y = 1 + Math.sin(t * 1.7) * 0.012;
  if (t > (p.next || 0)) { p.next = t + 1.6 + Math.random() * 3.5; p.gaze = (Math.random() - 0.5) * (a.working ? 0.35 : 1.1); }
  p.look += ((p.gaze || 0) - p.look) * Math.min(1, dt * 4);
  p.head.rotation.set(type * (0.16 + Math.sin(t * 2.3) * 0.04) + (a.say ? Math.sin(t * 9) * 0.05 : 0), p.look * (walking ? 0.3 : 1), Math.sin(t * 0.8) * 0.03); p.head.scale.setScalar(1 + p.hover * 0.08);
  p.arms.forEach((m, i) => { const side = i ? 1 : -1, tap = type * Math.sin(t * 17 + i * 2.1) * 0.07; if (p.paper.visible) m.rotation.set(-0.95, 0, -side * 0.35); else m.rotation.set(-p.sit * (0.95 + tap) + (1 - p.sit) * (i ? w : -w) * 0.75 - (a.say && !a.working ? (0.5 + Math.sin(t * 5) * 0.3) * (i ? 1 : 0) : 0), 0, side * (0.09 + p.sit * -0.14)); });
  p.legs.forEach((m, i) => { m.rotation.x = -p.sit * 1.35 + (1 - p.sit) * (i ? -w : w) * 0.7; m.scale.y = 1 - p.sit * 0.08; });
  p.paper.scale.setScalar(p.paper.visible ? 1 : 0.0001); spot4.value[seat[p.key]].set(p.root.position.x, 0, p.root.position.z, 0);
}

// ---------- effektlar ----------
function wave(x, z, color, max) { const m = new THREE.Mesh(new THREE.RingGeometry(0.972, 1, 72), new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.03, z); scene.add(m); waves.push({ m, age: 0, max }); }
function confetti(x, y, z, count, colors, power) {
  const vel = new Float32Array(count * 3), col = new Float32Array(count * 3), rnd = new Float32Array(count), c = new THREE.Color();
  for (let i = 0; i < count; i++) { const a = Math.random() * TAU, s = power * (0.3 + Math.random()); vel.set([Math.cos(a) * s * 0.7, power * (0.7 + Math.random() * 0.9), Math.sin(a) * s * 0.7], i * 3); c.set(colors[i % colors.length]); col.set([c.r, c.g, c.b], i * 3); rnd[i] = Math.random(); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(vel, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('rnd', new THREE.BufferAttribute(rnd, 1));
  const m = new THREE.Points(g, new THREE.ShaderMaterial({ vertexColors: true, transparent: true, depthWrite: false, uniforms: { uT: { value: 0 }, uY: { value: y }, uS: { value: size.h / 800 } }, vertexShader: 'attribute float rnd; uniform float uT,uS,uY; varying vec3 c; varying float a; void main(){ c=color; a=1.-smoothstep(1.8,2.8,uT); vec3 p=position*(1.-exp(-uT*1.6))/1.6; p.y-=uT*uT*1.15*(.5+rnd); p.x+=sin(uT*5.+rnd*30.)*.12; p.y=max(p.y,.03-uY); vec4 mv=modelViewMatrix*vec4(p,1.); gl_Position=projectionMatrix*mv; gl_PointSize=(3.+rnd*5.)*uS*24./-mv.z; }', fragmentShader: 'varying vec3 c; varying float a; void main(){ vec2 p=abs(gl_PointCoord-.5); if(max(p.x,p.y*1.6)>.45) discard; gl_FragColor=vec4(c,a); }' }));
  m.position.set(x, y, z); m.frustumCulled = false; scene.add(m); bits.push({ m, age: 0 });
}
const planeShape = (() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0.3, -0.2, 0.05, -0.2, 0, 0, -0.14, 0, 0, 0.3, 0, 0, -0.14, 0.2, 0.05, -0.2, 0, 0, 0.3, 0, -0.1, -0.18, 0, 0, -0.14]), 3)); g.computeVertexNormals(); return g; })();
/** Qog'oz samolyot: topshiriq rahbardan xodimga uchib boradi. */
function throwPlane(from, to) { const m = new THREE.Mesh(planeShape, new THREE.MeshBasicMaterial({ color: '#f4f8ff', side: THREE.DoubleSide })); m.scale.setScalar(1.5); scene.add(m); planes.push({ m, a: new THREE.Vector3(from.x, 1.5, from.z), b: new THREE.Vector3(to.x, 1.35, to.z), age: 0 }); }

// ---------- yozuvlar (ekran pikselida, doim tiniq) ----------
const tags = new Map(), measure = document.createElement('canvas').getContext('2d');
function tag(id, sig, w, h, draw) {
  let l = tags.get(id);
  if (!l) { const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false })); mesh.frustumCulled = false; hud.add(mesh); l = { mesh, sig: '' }; tags.set(id, l); }
  if (l.sig !== sig) {
    const c = document.createElement('canvas'); c.width = Math.ceil(w * dpx); c.height = Math.ceil(h * dpx); const g = c.getContext('2d'); g.scale(dpx, dpx); draw(g);
    l.mesh.material.map?.dispose(); const tex = new THREE.CanvasTexture(c); tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter; tex.colorSpace = THREE.SRGBColorSpace; l.mesh.material.map = tex; l.mesh.material.needsUpdate = true; l.sig = sig; l.w = c.width / dpx; l.h = c.height / dpx;
  }
  return l;
}
const put = (l, x, bottom, order) => { const left = Math.round((x - l.w / 2) * dpx) / dpx, top = Math.round((bottom - l.h) * dpx) / dpx; l.mesh.scale.set(l.w, l.h, 1); l.mesh.position.set(left + l.w / 2, view.h - top - l.h / 2, 0); l.mesh.renderOrder = order; l.mesh.visible = true; };
const fits = new Map();
function fit(text, font, max) { const key = `${font}|${max}|${text}`; let v2 = fits.get(key); if (!v2) { if (fits.size > 300) fits.clear(); fits.set(key, v2 = cut(text, font, max)); } return v2; }
function cut(text, font, max) { measure.font = font; let s = String(text || ''); if (measure.measureText(s).width <= max) return [s, measure.measureText(s).width]; while (s.length > 1 && measure.measureText(`${s}…`).width > max) s = s.slice(0, -1); s += '…'; return [s, measure.measureText(s).width]; }
function project(x, y, z) { v.set(x, y, z).project(camera); return { x: (v.x + 1) / 2 * view.w, y: (1 - v.y) / 2 * view.h, d: v.z }; }
function drawTags(state) {
  const u = clamp(view.w / 1250, 0.82, 1.2);
  for (const l of tags.values()) l.mesh.visible = false;
  const rows = Object.values(people).map((p) => ({ p, a: state.actors[p.key], at: project(p.root.position.x, 1.98 + p.body.position.y - 0.6, p.root.position.z) })).sort((q, r) => r.at.d - q.at.d);
  rows.forEach(({ p, a, at: q }, i) => {
    const f1 = `600 ${13 * u}px ${FONT}`, f2 = `${11.5 * u}px ${FONT}`, sel = state.selected === p.key, [name, w1] = fit(a.name, f1, 150 * u);
    const line = a.working ? a.task || 'Ishlayapti' : '', [sub, w2] = line ? fit(line, f2, 170 * u) : ['', 0], w = Math.max(w1 + 18 * u, w2) + 22 * u, h = (line ? 40 : 25) * u;
    const l = tag(p.key, [name, sub, a.color, sel, a.working, u, dpx].join('|'), w + 4, h + 4, (g) => {
      g.beginPath(); g.roundRect(2, 2, w, h, 10 * u); g.fillStyle = sel ? 'rgba(18,30,62,.96)' : 'rgba(9,13,28,.82)'; g.fill(); g.lineWidth = sel ? 1.8 : 1; g.strokeStyle = sel || a.working ? a.color : 'rgba(150,180,240,.22)'; g.stroke();
      const x0 = 2 + (w - w1 - 14 * u) / 2; g.beginPath(); g.arc(x0 + 4 * u, 2 + 12.5 * u, 3.6 * u, 0, TAU); g.fillStyle = a.working ? '#4be38a' : '#7f8db0'; g.fill();
      g.textBaseline = 'middle'; g.font = f1; g.fillStyle = '#f5f8ff'; g.fillText(name, x0 + 14 * u, 2 + 13 * u); if (sub) { g.font = f2; g.fillStyle = '#c3cfec'; g.textAlign = 'center'; g.fillText(sub, 2 + w / 2, 2 + 28 * u); }
    });
    p.label = { l, x: q.x, y: q.y, w: l.w, h: l.h, i };
    if (!a.say) { p.say = null; return; }
    const f3 = `500 ${12.5 * u}px ${FONT}`, [say, sw] = fit(a.say.text, f3, 230 * u), bw = sw + 24 * u, bh = 28 * u;
    p.say = tag(`${p.key}:say`, [say, u, dpx].join('|'), bw + 6, bh + 12, (g) => { g.fillStyle = '#f7f9ff'; g.beginPath(); g.roundRect(3, 2, bw, bh, 12 * u); g.fill(); g.beginPath(); g.moveTo(bw / 2 - 5, bh + 1); g.lineTo(bw / 2 + 3, bh + 10); g.lineTo(bw / 2 + 9, bh + 1); g.fill(); g.font = f3; g.fillStyle = '#18203a'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(say, 3 + bw / 2, 2 + bh / 2 + 0.5); });
  });
  const taken = []; // oldingi xodim yozuvi joyida qoladi, orqadagisi yuqoriga suriladi
  for (const { p } of rows.reverse()) {
    const L = p.label; let up = 0; for (const b of taken) if (Math.abs(b.x - L.x) < (b.w + L.w) / 2 && L.y - up > b.y - b.h && L.y - up - L.h < b.y) up = L.y - (b.y - b.h) + 2;
    p.lift = (p.lift || 0) + (up - (p.lift || 0)) * 0.14; const y = L.y - p.lift; taken.push({ ...L, y: L.y - up, h: L.h + (p.say ? p.say.h - 6 : 0) }); put(L.l, L.x, y, L.i * 2 + 1); if (p.say) put(p.say, L.x, y - L.h, L.i * 2 + 2);
  }
  if (state.progress != null) { const q = project(-3.9, 3.05, -1.1), text = state.progressText || '', f = `700 ${21 * u}px ${FONT}`, [, w] = fit(text, f, 200); put(tag('holo', [text, theme, u, dpx].join('|'), w + 24, 34 * u, (g) => { g.shadowColor = (THEMES[theme] || THEMES.kosmos).start; g.shadowBlur = 12; g.font = f; g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2 + 12, 17 * u); }), q.x, q.y, 0); }
  renderer.setRenderTarget(null); renderer.render(hud, hudCam);
}
/** Devordagi ekran: soat, bugungi ishlar, haftalik ustunlar. */
function drawBoard(b) {
  const sig = JSON.stringify([b, theme]); if (!b || tv.sig === sig) return; tv.sig = sig;
  const g = tv.ctx, tone = (THEMES[theme] || THEMES.kosmos).start, put2 = (s, x, y, font, color, align = 'left') => { g.font = `${font} ${FONT}`; g.fillStyle = color; g.textAlign = align; g.fillText(s, x, y); };
  const bg = g.createLinearGradient(0, 0, 768, 400); bg.addColorStop(0, '#0d1530'); bg.addColorStop(1, '#0a0f22'); g.fillStyle = bg; g.fillRect(0, 0, 768, 400); g.textBaseline = 'alphabetic';
  put2(b.time, 40, 112, '700 92px', '#ffffff'); put2(b.date, 44, 156, '26px', '#9fb0d6'); b.stats.forEach(([k, n], i) => { put2(String(n), 420 + i * 118, 92, '700 50px', i ? '#ffffff' : tone); put2(k, 420 + i * 118, 126, '19px', '#9fb0d6'); });
  const top = Math.max(1, ...b.week.map((x) => x.n)); b.week.forEach((x, i) => { const h = 12 + x.n / top * 128, X = 44 + i * 99; g.fillStyle = i === b.week.length - 1 ? tone : 'rgba(130,160,230,.42)'; g.beginPath(); g.roundRect(X, 344 - h, 72, h, 10); g.fill(); put2(String(x.n), X + 36, 334 - h, '600 21px', '#dfe8ff', 'center'); put2(x.d, X + 36, 378, '20px', '#8fa1c9', 'center'); });
  tv.tex.needsUpdate = true;
}

function resize(w, h, k) {
  if (size.w !== w || size.h !== h || size.dpr !== k) { renderer.setPixelRatio(k); renderer.setSize(w, h, false); }
  size = { w, h, k: k * detail, dpr: k }; camera.aspect = w / h; target?.dispose();
  target = new THREE.WebGLRenderTarget(Math.round(w * k * detail), Math.round(h * k * detail), { internalFormat: 'RGBA8', colorSpace: THREE.SRGBColorSpace, generateMipmaps: false });
  target.isXRRenderTarget = true; // ranglar ekrandagidek (sRGB) yozilsin
  blit.material.uniforms.uMap.value = target.texture; blit.material.uniforms.uPx.value.set(1 / target.width, 1 / target.height);
}
function placeCamera(dt, state) {
  if (!hand.down) { goal.yaw += spin.y * dt; goal.pitch += spin.p * dt; const slow = Math.exp(-dt * 3); spin.y *= slow; spin.p *= slow; }
  if (state.tour && !hand.down && now - spin.at > 3) goal.yaw = HOME.yaw + Math.sin(now * 0.12) * 0.75;
  goal.yaw = clamp(goal.yaw, -1.05, 1.35); goal.pitch = clamp(goal.pitch, 0.24, 1.35);
  const q = Math.min(1, dt * 7); for (const k of Object.keys(goal)) cam[k] += (goal[k] - cam[k]) * q;
  const wide = Math.max(1, 1.72 / camera.aspect), dist = 26.5 * wide / cam.zoom, yaw = cam.yaw + mouse.x * 0.05 / cam.zoom, pitch = cam.pitch - mouse.y * 0.03 / cam.zoom;
  camera.position.set(cam.x + Math.sin(yaw) * Math.cos(pitch) * dist, 0.9 + Math.sin(pitch) * dist, cam.z + Math.cos(yaw) * Math.cos(pitch) * dist); camera.lookAt(cam.x, 0.9, cam.z); camera.updateProjectionMatrix(); camera.updateMatrixWorld();
}

window.OfficeFloor = {
  _parts: () => ({ renderer, scene, target, solid }),
  look(x, y) { mouse.x = x; mouse.y = y; },
  down(x, y) { Object.assign(hand, { x, y, down: true, moved: 0, since: now, over: null }); spin.y = spin.p = 0; spin.at = now; },
  move(x, y) {
    if (!people) return null; const dx = x - hand.x, dy = y - hand.y; hand.x = x; hand.y = y;
    if (hand.down) { hand.moved += Math.hypot(dx, dy); if (hand.moved > 6) { goal.yaw -= dx * 0.005; goal.pitch += dy * 0.004; spin.y = -dx * 0.12; spin.p = dy * 0.08; spin.at = now; hand.last = now; } return null; }
    hand.over = this.pick(x, y); return hand.over;
  },
  up(x, y) { if (!hand.down) return undefined; hand.down = false; if (now - (hand.last || 0) > 0.08) spin.y = spin.p = 0; return hand.moved < 7 ? this.pick(x, y) : undefined; },
  leave() { hand.over = null; mouse.x = mouse.y = 0; },
  zoom(f, x = view.w / 2, y = view.h / 2) { const z = clamp(goal.zoom * f, 0.65, 4), k = 1 - goal.zoom / z; const c = Math.cos(cam.yaw), s = Math.sin(cam.yaw), unit = 26.5 * 0.54 / goal.zoom / view.h, dx = (x - view.w / 2) * unit * k, dy = (y - view.h / 2) * unit * k / Math.max(0.35, Math.sin(cam.pitch)); goal.x = clamp(goal.x + dx * c + dy * s, -9, 9); goal.z = clamp(goal.z - dx * s + dy * c, -6, 6); goal.zoom = z; spin.at = now; },
  pan(dx, dy) { const c = Math.cos(cam.yaw), s = Math.sin(cam.yaw), k = 0.016 / goal.zoom; goal.x = clamp(goal.x + (dx * c + dy * s) * k, -9, 9); goal.z = clamp(goal.z + (-dx * s + dy * c) * k, -6, 6); },
  reset() { Object.assign(goal, HOME); spin.y = spin.p = 0; },
  rotate(dx, dy) { goal.yaw += dx * 0.0032; goal.pitch += dy * 0.0026; spin.at = now; },
  zoomLevel: () => goal.zoom, camera: () => ({ ...cam }), canvas: () => renderer?.domElement || null, gpu: () => gpu?.ms || 0, resetGpu: () => gpu?.reset(),
  setQuality(q) { const next = Math.round((0.7 + q * 0.6) * 10) / 10; if (next !== detail) { detail = next; size.w = 0; } },
  setTheme(name) { if (!THEMES[name] || name === theme) return; theme = name; if (people) paint(); },
  at(key) { const p = people?.[key]; if (!p) return null; const q = project(p.root.position.x, 1.35, p.root.position.z); return { ...q, r: 44 * cam.zoom }; },
  pick(x, y) { if (!people) return null; let best = null, near = 46 * Math.max(1, cam.zoom * 0.9); for (const p of Object.values(people)) for (const h of [1.95, 1.3, 0.8]) { const q = project(p.root.position.x, h, p.root.position.z), d = Math.hypot(q.x - x, q.y - y); if (d < near) { near = d; best = p.key; } } return best; },
  fx(kind, key) {
    if (!people) return; const p = people[key], m = people[CORE], pos = p?.root.position, tone = (THEMES[theme] || THEMES.kosmos).start;
    if (kind === 'start') { flash = 1; wave(-3.9, -1.1, tone, 6); visit(people.boss, [m.home[0] + SIDE, m.home[1] + 0.25], { carry: true, direct: true }); }
    else if (kind === 'done') { flash = 1; wave(-3.9, -1.1, '#8dffcf', 10); for (const x of [-6, 0, 6]) confetti(x, 0.6, 1, 240, ['#4ee3ff', '#ffc14d', '#ec5fa0', '#5dffc0', '#a272f7'], 5.2); }
    else if (kind === 'send') throwPlane(m.root.position, pos);
    else if (kind === 'back') { if (!visit(p, [m.home[0] + SIDE, m.home[1] + 0.25], { carry: true })) throwPlane(pos, m.root.position); }
    else if (kind === 'hit' && pos) { wave(pos.x, pos.z, p.color || state0?.[key]?.color || tone, 2); confetti(pos.x, 1.2, pos.z, 50, [state0?.[key]?.color || tone, '#ffffff'], 2.4); }
    else if (kind === 'fail' && pos) { wave(pos.x, pos.z, '#ff3b4e', 3); confetti(pos.x, 1.2, pos.z, 60, ['#ff3b4e'], 2.2); }
  },
  render(host, state) {
    const { actors, t, w, h } = state; state0 = actors;
    if (!people) { build(actors); renderer.domElement.className = 'scene-gl scene-floor'; host.before(renderer.domElement); }
    view = { w, h }; dpx = state.dpr || 1; now = t; if (size.w !== w || size.h !== h || size.k !== dpx * detail) resize(w, h, dpx);
    const dt = clamp(t - prevT, 0, 0.05); prevT = t; flash = Math.max(0, flash - dt);
    const time = new Date(), hh = time.getHours() + Math.floor(time.getMinutes() / 10) / 6; if (hh !== hour) { hour = hh; drawSky(hh); bakeFloor(); }
    if (chosen !== state.selected) { chosen = state.selected; if (chosen && people[chosen]) { const [x, z] = people[chosen].home; Object.assign(goal, { x: x * 0.86, z: z * 0.86, zoom: Math.max(1.75, Math.min(goal.zoom, 2.6)) }); } else Object.assign(goal, { x: HOME.x, z: HOME.z, zoom: 1 }); }
    let busy = 0;
    for (const p of Object.values(people)) {
      const a = actors[p.key]; p.hover += ((hand.over === p.key ? 1 : 0) - p.hover) * Math.min(1, dt * 9); moveMan(p, a, dt); if (a.working) busy++;
      state4.value[seat[p.key]].set(t + p.phase * 7, p.on, a.working ? state.steps?.[p.key] || 0 : 0, 0); rug4.value[seat[p.key]].set(t, Math.max(p.on, p.hover * 0.7, state.selected === p.key ? 0.8 : 0), 0, 0);
    }
    if (t > nextStroll) { // bo'sh xodimlar ba'zan qahvaga yoki deraza oldiga boradi
      nextStroll = t + 11 + Math.random() * 14; const free = Object.values(people).filter((p) => !p.away && !actors[p.key].working && !['boss', CORE, 'gemini'].includes(p.key)), p = free[Math.floor(Math.random() * free.length)], spot = REST[Math.floor(Math.random() * 4)];
      if (p) { const low = spot[1] < -2; p.plan = []; if (low) { const lane = spot[0] < 0 ? -5.75 : 3.2; visit(p, [lane, AISLE], { wait: 0, face: Math.PI }); const back = p.plan.findIndex((x) => x.wait !== undefined); p.plan.splice(back, 1, { to: [lane, -4.3] }, { to: [spot[0], spot[1]] }, { wait: 4 + Math.random() * 4, face: spot[2] }, { to: [lane, -4.3] }, { to: [lane, AISLE] }); } else visit(p, [spot[0], spot[1]], { wait: 3 + Math.random() * 4, face: spot[2] }); }
    }
    holo.on += ((busy ? 1 : 0) - holo.on) * Math.min(1, dt * 2); holo.p += ((state.progress ?? 0) - holo.p) * Math.min(1, dt * 3);
    holo.core.rotation.set(t * 0.21, t * (0.35 + holo.on * 0.9), 0); holo.core.scale.setScalar(0.85 + holo.on * 0.22 + Math.sin(t * 2.2) * 0.025 + flash * 0.4); holo.core.material.opacity = 0.35 + holo.on * 0.5;
    const du = holo.dust.material.uniforms; du.uT.value = t; du.uOn.value = holo.on; du.uS.value = h * dpx * detail / 800; holo.ring.material.uniforms.uP.value = holo.p;
    leds.rack.material.uniforms.uT.value = t; leds.rack.material.uniforms.uOn.value = holo.on;
    for (const x of waves) { x.age += dt / 1.1; x.m.scale.setScalar(0.4 + x.max * (1 - (1 - x.age) ** 3)); x.m.material.opacity = Math.max(0, 1 - x.age); } waves = waves.filter((x) => { if (x.age < 1) return true; scene.remove(x.m); x.m.geometry.dispose(); x.m.material.dispose(); return false; });
    for (const x of bits) { x.age += dt; x.m.material.uniforms.uT.value = x.age; } bits = bits.filter((x) => { if (x.age < 2.8) return true; scene.remove(x.m); x.m.geometry.dispose(); x.m.material.dispose(); return false; });
    for (const x of planes) { x.age += dt / 0.95; const q = clamp(x.age, 0, 1), e = q * q * (3 - 2 * q), arcY = Math.sin(e * Math.PI) * 1.9; x.m.position.lerpVectors(x.a, x.b, e); x.m.position.y += arcY; v.lerpVectors(x.a, x.b, Math.min(1, e + 0.04)); v.y += Math.sin(Math.min(1, e + 0.04) * Math.PI) * 1.9; if (q < 0.97) x.m.lookAt(v); x.m.rotation.z += Math.sin(t * 7) * 0.12; } planes = planes.filter((x) => { if (x.age < 1) return true; scene.remove(x.m); x.m.material.dispose(); return false; });
    drawBoard(state.board); placeCamera(dt, state);
    hudCam.right = w; hudCam.top = h; hudCam.updateProjectionMatrix();
    gpu.begin(); renderer.setRenderTarget(target); renderer.render(scene, camera); drawTags(state); gpu.end();
  },
};
let state0 = null;
