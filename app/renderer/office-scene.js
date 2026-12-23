// Virtual ofis sahnasi: "tirik yadro". Markazda boshqaruvchi, atrofida agentlar zarrali sharlar ko'rinishida.
// Yozuv va ikonkalar ham shu WebGL canvasida; e'lon va kartalar office.js dagi HTML qatlamda.
import * as THREE from './vendor/three/three.module.js';
import { gpuTimer } from './office-gpu.js';

const TAU = Math.PI * 2;
const FONT = '"Segoe UI Variable Display", "Segoe UI", sans-serif';
const ORDER = ['boss', 'gemini', 'akkaunt', 'tester', 'jackson', 'abbos-marketing', 'mark', 'peter', 'reception'];
const CORE_KEY = 'kibriddin';

let renderer, scene, camera, core, nodes = null, stars, waves = [], sparks = [];
let targets = null, quad, quadCam, blurMat, fxMat, compMat, size = { w: 0, h: 0 };
let detail = 0.7; // fon zarralarining chizilish o'lchami: videokarta bo'sh bo'lsa oshadi, band bo'lsa kamayadi (yozuvlar doim to'liq tiniq)
let quality = 0.7, gpu = null, theme = 'kosmos', dpx = 1;
export const THEMES = {
  kosmos: { shell: ['#4b2bff', '#35e8ff'], heart: ['#ffffff', '#7a8cff'], rings: ['#4ee3ff', '#8a6bff', '#ffffff', '#35e8ff', '#c06bff'], hue: [0.52, 0.33], sky: [232, 258, 282, 196, 215, 318], orbit: '#3f86d0', start: '#4ee3ff' },
  zumrad: { shell: ['#0b7a5c', '#5dffc0'], heart: ['#ffffff', '#6dffcf'], rings: ['#5dffc0', '#2fbf8a', '#ffffff', '#a6ffde', '#3ad6c5'], hue: [0.36, 0.2], sky: [160, 172, 190, 145, 205, 178], orbit: '#2f9e78', start: '#5dffc0' },
  quyosh: { shell: ['#ff3d1f', '#ffc14d'], heart: ['#ffffff', '#ffb45e'], rings: ['#ffc14d', '#ff7a3d', '#ffffff', '#ffe08a', '#ff5f6d'], hue: [0.02, 0.13], sky: [18, 345, 28, 330, 8, 300], orbit: '#c9782f', start: '#ffc14d' },
  tun: { shell: ['#37415f', '#cfe0ff'], heart: ['#ffffff', '#b8c8f0'], rings: ['#cfe0ff', '#8796bd', '#ffffff', '#a9bbe6', '#6f7fa8'], hue: [0.58, 0.06], sky: [222, 226, 230, 218, 224, 235], orbit: '#5d6d95', start: '#cfe0ff' },
};
const look3 = () => THEMES[theme] || THEMES.kosmos;
let prevT = 0, energy = 0, flash = 0;
const mouse = { x: 0, y: 0 };

// ko'rinish: kattalashtirish va surish (silliq ergashadi)
const view3 = { zoom: 1, x: 0, y: 0, z: 0, tz: 1, tx: 0, ty: 0, twz: 0 };
// aylantirish: otilgan tomonga inersiya bilan aylanadi
const orbit = { yaw: 0, pitch: 0, vy: 0, vp: 0, wy: 0, wp: 0, touched: -100, moved: -100, home: false };
const drift = { x: 0, y: 0 };
const clampPitch = (p) => Math.max(-1.15, Math.min(1.15, p));
const ringZ = (ang) => Math.sin(ang * 2) * 1.6;
let galaxy, meteors = [], nextMeteor = 1;
// ko'rsatkich: bosilgan holat, magnit kuchi, tortilayotgan agent
const hand = { x: 0, y: 0, nx: 0, ny: 0, down: false, since: 0, moved: 0, drag: null, over: null, mag: 0, lastPush: 0, spin: 0, orbit: false };
const TRAIL = 14;
const trail = Array.from({ length: TRAIL }, () => ({ x: 0, y: 0, born: -100, f: 0 }));
let trailAt = 0, now = 0, born = -1;

// hamma zarrachalar uchun umumiy: ko'rsatkich izi sochadi, prujina qayta yig'adi, bosib turilsa magnit tortadi
const shared = {
  uTrail: { value: Array.from({ length: TRAIL }, () => new THREE.Vector4()) },
  uAspect: { value: 2 }, uMag: { value: new THREE.Vector4() }, uIntro: { value: 1 },
  uCrisp: { value: 1 }, uActive: { value: 0 },
};
const WARP = `
  uniform vec4 uTrail[${TRAIL}]; uniform float uAspect, uIntro, uCrisp, uActive; uniform vec4 uMag; varying float vHot;
  vec4 warp(vec4 clip, float rnd){
    if(clip.w<=0.) return clip;
    vec2 p=clip.xy/clip.w; p.x*=uAspect; vec2 off=vec2(0.);
    if(uActive>0.) for(int i=0;i<${TRAIL};i++){
      vec4 h=uTrail[i]; if(h.w<=0.) continue;
      vec2 d=p-vec2(h.x*uAspect,h.y); float l2=dot(d,d); if(l2>.42) continue; float l=sqrt(l2)+1e-4;
      float fall=exp(-l2/.075);
      float spring=exp(-h.z*(1.05+rnd*.8))*cos(h.z*(4.+rnd*4.5));
      vec2 dir=d/l, tang=vec2(-dir.y,dir.x);
      off+=(dir*(.3+rnd*.9)+tang*(fract(rnd*17.3)-.5)*1.1)*fall*h.w*spring;
    }
    float len=length(off); if(len>.45) off*=.45/len;
    if(uMag.z>0.){
      vec2 d=vec2(uMag.x*uAspect,uMag.y)-p; float r2=dot(d,d);
      float g=uMag.z*min(1.,exp(-r2*1.5)*1.35);
      float a=g*(2.+rnd*3.)+uMag.w*(1.5+3.5*fract(rnd*3.1))*g; float c=cos(a), s=sin(a);
      vec2 swirl=mat2(c,s,-s,c)*(-d);
      float arm=.05+.3*fract(rnd*7.7)*fract(rnd*7.7);
      off+=d*g+swirl*g*(arm+.04/(length(d)+.12));
    }
    off+=vec2(fract(rnd*31.7)-.5,fract(rnd*53.1)-.5)*uIntro*uIntro*(2.+rnd*5.);
    vHot=clamp(length(off)*3.,0.,1.);
    p+=off; p.x/=uAspect; clip.xy=p*clip.w; return clip;
  }`;
const uni = (extra) => ({ ...extra, uTrail: shared.uTrail, uAspect: shared.uAspect, uMag: shared.uMag, uIntro: shared.uIntro, uCrisp: shared.uCrisp, uActive: shared.uActive });

const NOISE = `
  float hash(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
  float noise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
    return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
               mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);}`;
const DOT = `float d=length(gl_PointCoord-.5); if(d>.5) discard; float a=smoothstep(.5,.28,d);`;

function orb(count, radius, inner, outer, pointSize, amp, shape, stray = 1) {
  const pos = new Float32Array(count * 3), rnd = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const y = 1 - (i / (count - 1)) * 2, r = Math.sqrt(1 - y * y), a = i * 2.399963;
    pos.set([Math.cos(a) * r, y, Math.sin(a) * r], i * 3);
    rnd[i] = Math.random();
  }
  if (shape) pos.set(shape);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('rnd', new THREE.BufferAttribute(rnd, 1));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: uni({ uT: { value: 0 }, uAmp: { value: amp }, uR: { value: radius }, uSize: { value: pointSize }, uScale: { value: 1 }, uBright: { value: 1 }, uA: { value: new THREE.Color(inner) }, uB: { value: new THREE.Color(outer) }, uStray: { value: stray } }),
    vertexShader: `attribute float rnd; uniform float uT,uAmp,uR,uSize,uScale,uStray; varying float vN; varying float vR; ${NOISE} ${WARP}
      void main(){ vec3 n=position; float k=noise(n*2.1+vec3(0.,uT*.55,uT*.3)); float k2=.5+.5*sin(n.x*9.+uT*1.3+k*6.)*sin(n.y*8.-uT*1.1)*sin(n.z*9.+uT*.9);
        vN=k; vR=rnd; float r=uR*(1.+uAmp*(k-.45)*1.5+uAmp*.35*(k2-.5)); if(rnd>.965) r*=1.+uStray*(.18+.25*sin(uT*1.7+rnd*90.));
        vec4 mv=modelViewMatrix*vec4(n*r,1.); gl_Position=warp(projectionMatrix*mv,rnd); gl_PointSize=clamp(uSize*uScale*uCrisp*(.6+rnd*.7)*(14./-mv.z)*(1.+vHot*.6),1.7,34.); }`,
    fragmentShader: `uniform vec3 uA,uB; uniform float uBright,uT; varying float vN,vR,vHot;
      void main(){ ${DOT} vec3 c=mix(uA,uB,smoothstep(.25,.75,vN)); float tw=.7+.3*sin(uT*3.+vR*60.); gl_FragColor=vec4(mix(c*uBright*tw,c*1.35+vec3(.04,.07,.14),vHot*.7),a*(.85-vHot*.3)); }`,
  });
  const points = new THREE.Points(g, m); points.frustumCulled = false;
  return points;
}

function ring(radius, color, count, spread) {
  const pos = new Float32Array(count * 3), rnd = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const a = Math.random() * TAU, r = radius + (Math.random() - 0.5) * spread;
    pos.set([Math.cos(a) * r, (Math.random() - 0.5) * spread * 0.25, Math.sin(a) * r], i * 3);
    rnd[i] = Math.random();
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('rnd', new THREE.BufferAttribute(rnd, 1));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: uni({ uColor: { value: new THREE.Color(color) }, uOpacity: { value: 0.75 }, uSize: { value: 2.2 }, uScale: { value: 1 } }),
    vertexShader: `attribute float rnd; uniform float uSize,uScale; ${WARP}
      void main(){ vec4 mv=modelViewMatrix*vec4(position,1.); gl_Position=warp(projectionMatrix*mv,rnd); gl_PointSize=clamp(uSize*uScale*uCrisp*(.65+rnd*.6)*(14./-mv.z)*(1.+vHot*.8),1.5,24.); }`,
    fragmentShader: `uniform vec3 uColor; uniform float uOpacity; varying float vHot;
      void main(){ ${DOT} gl_FragColor=vec4(mix(uColor,uColor*1.5+vec3(.1),vHot*.6),a*uOpacity*(1.-vHot*.35)); }`,
  });
  const points = new THREE.Points(g, m); points.frustumCulled = false;
  return points;
}

// har agentning ikonkasi (icons.js to'plamidan)
const AGENT_ICON = { boss: 'crown', gemini: 'spark', akkaunt: 'send', tester: 'shield', jackson: 'code', 'abbos-marketing': 'trend', mark: 'pen', peter: 'doc', reception: 'chat' };
const tiles = new Map();
function tileSprite(key, accent) {
  let mesh = tiles.get(key);
  if (mesh) return mesh;
  const c = document.createElement('canvas'); c.width = c.height = 384; // eng katta zoomda ham tiniq
  window.StudioIcons.tile(c.getContext('2d'), AGENT_ICON[key] || 'spark', 384, accent);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
  mesh.frustumCulled = false; hud.add(mesh); tiles.set(key, mesh);
  return mesh;
}

// bir marta chizib olinadigan tumanlik osmoni
function nebula() {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 1024;
  const g = c.getContext('2d');
  g.fillStyle = '#02030a'; g.fillRect(0, 0, 2048, 1024);
  g.globalCompositeOperation = 'lighter';
  const hues = look3().sky;
  for (let i = 0; i < 230; i++) {
    const x = Math.random() * 2048, y = 512 + Math.sin(x / 2048 * TAU) * 150 + (Math.random() - 0.5) * (Math.random() * 620);
    const r = 40 + Math.random() * Math.random() * 280, hue = hues[Math.floor((x / 2048 * 6 + Math.random() * 1.5)) % 6];
    for (const dx of [-2048, 0, 2048]) {
      const grad = g.createRadialGradient(x + dx, y, 0, x + dx, y, r);
      grad.addColorStop(0, `hsla(${hue},85%,55%,${0.07 + Math.random() * 0.07})`); grad.addColorStop(1, 'hsla(0,0%,0%,0)');
      g.fillStyle = grad; g.fillRect(x + dx - r, y - r, r * 2, r * 2);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping; tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// yadro atrofidagi spiral galaktika
function spiral(count) {
  const pos = new Float32Array(count * 3), col = new Float32Array(count * 3), rnd = new Float32Array(count), k0 = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const k = k0[i] = Math.pow(Math.random(), 1.4), r = 3.4 + k * 9, a = (i % 3) * (TAU / 3) + r * 0.62 + (Math.random() - 0.5) * (Math.random() * 1.3);
    pos.set([Math.cos(a) * r, Math.sin(a) * r, (Math.random() - 0.5) * 0.5 * (1 - k) + (Math.random() - 0.5) * 0.15], i * 3);
    rnd[i] = Math.random();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('rnd', new THREE.BufferAttribute(rnd, 1));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, vertexColors: true, blending: THREE.AdditiveBlending, uniforms: uni({ uScale: { value: 1 }, uT: { value: 0 } }),
    vertexShader: `attribute float rnd; uniform float uScale,uT; varying vec3 vC; varying float vA; ${WARP}
      void main(){ vC=color; vA=.35+.35*sin(uT*(.8+rnd*2.)+rnd*40.)+step(.985,rnd)*.6; vec4 mv=modelViewMatrix*vec4(position,1.); gl_Position=warp(projectionMatrix*mv,rnd);
        gl_PointSize=clamp((1.6+rnd*rnd*3.)*uScale*uCrisp*(14./-mv.z)*(1.+vHot*.6),1.4,9.); }`,
    fragmentShader: `varying vec3 vC; varying float vA,vHot; void main(){ ${DOT} gl_FragColor=vec4(vC*(1.+vHot),a*vA); }`,
  });
  const points = new THREE.Points(g, m); points.frustumCulled = false; points.userData.k = k0;
  return points;
}
/** Mavzu ranglari: geometriya qayta qurilmaydi, faqat ranglar almashadi. */
function paintTheme() {
  const L = look3(), c = new THREE.Color(), { shell, heart, rings } = core.userData;
  for (const [mesh, pair] of [[shell, L.shell], [heart, L.heart]]) { mesh.material.uniforms.uA.value.set(pair[0]); mesh.material.uniforms.uB.value.set(pair[1]); }
  rings.forEach((m, i) => m.material.uniforms.uColor.value.set(L.rings[i]));
  orbitLine.material.color.set(L.orbit);
  const col = galaxy.geometry.attributes.color;
  galaxy.userData.k.forEach((k, i) => { c.setHSL((L.hue[0] + k * L.hue[1]) % 1, theme === 'tun' ? 0.35 : 0.9, 0.62 - k * 0.2); col.setXYZ(i, c.r, c.g, c.b); });
  col.needsUpdate = true;
  scene.background?.dispose(); scene.background = nebula();
}

function meteor() {
  const from = new THREE.Vector3((Math.random() - 0.5) * 34, 6 + Math.random() * 8, -6 - Math.random() * 10);
  const vel = new THREE.Vector3((Math.random() < 0.5 ? -1 : 1) * (10 + Math.random() * 10), -(7 + Math.random() * 7), 0);
  const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), vel.clone().multiplyScalar(-0.16)]);
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array([0.8, 0.95, 1, 0, 0, 0]), 3));
  const line = new THREE.Line(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  line.position.copy(from); line.frustumCulled = false; scene.add(line);
  meteors.push({ line, vel, age: 0 });
}

// yadrodan agentga egri yo'l bo'ylab oqadigan zarralar
function stream(from, to, color) {
  const count = 300, seed = new Float32Array(count * 3), pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) seed.set([Math.random(), Math.random() - 0.5, Math.random() - 0.5], i * 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('seed', new THREE.BufferAttribute(seed, 3));
  const mid = from.clone().add(to).multiplyScalar(0.5); mid.z += 2.6; mid.y += 0.6;
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: uni({ uT: { value: 0 }, uOn: { value: 0 }, uScale: { value: 1 }, uFrom: { value: from }, uMid: { value: mid }, uTo: { value: to }, uColor: { value: new THREE.Color(color) } }),
    vertexShader: `attribute vec3 seed; uniform float uT,uOn,uScale; uniform vec3 uFrom,uMid,uTo; varying float vA; ${WARP}
      void main(){ float k=fract(seed.x+uT*(.05+uOn*.22+abs(seed.y)*.05));
        vec3 p=mix(mix(uFrom,uMid,k),mix(uMid,uTo,k),k);
        float w=sin(k*3.14159); p+=vec3(sin(uT*3.+seed.x*40.)*.05,seed.y,seed.z)*w*(.12+uOn*.34);
        float keep=step(abs(seed.z)*2.,.16+uOn*.84);
        vA=w*max(keep*(.4+uOn*.6),step(abs(seed.y),.09)*.55);
        vec4 mv=modelViewMatrix*vec4(p,1.); gl_Position=warp(projectionMatrix*mv,seed.x); gl_PointSize=uCrisp*(2.6+uOn*2.2+step(.47,seed.y)*uOn*7.)*uScale*(14./-mv.z); }`,
    fragmentShader: `uniform vec3 uColor; uniform float uOn; varying float vA;
      void main(){ ${DOT} gl_FragColor=vec4(mix(uColor,vec3(1.),a*a*uOn*.7)*(1.+uOn),a*vA); }`,
  });
  const points = new THREE.Points(g, m); points.frustumCulled = false;
  return points;
}

function shockwave(at, color, max = 13) {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.97, 1, 160), new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
  m.position.copy(at); m.quaternion.copy(camera.quaternion); scene.add(m); waves.push({ m, age: 0, max });
}

// portlash videokartada hisoblanadi: har kadr minglab nuqtani protsessorda surish shart emas
const burstShader = {
  vertexShader: `attribute float rnd; uniform float uAge,uScale; varying float vA;
    void main(){ float go=(1.-exp(-uAge*1.7))/1.7; vec4 mv=modelViewMatrix*vec4(position*go,1.); gl_Position=projectionMatrix*mv; vA=max(0.,1.-uAge/1.8); gl_PointSize=clamp((2.+rnd*4.)*uScale*(14./-mv.z)*(.4+vA*.6),1.2,16.); }`,
  fragmentShader: `uniform vec3 uColor; varying float vA; void main(){ float d=length(gl_PointCoord-.5); if(d>.5) discard; gl_FragColor=vec4(mix(uColor,vec3(1.),.35)*smoothstep(.5,.1,d),vA); }`,
};
function burst(at, color, count = 500, speed = 7) {
  const vel = new Float32Array(count * 3), rnd = new Float32Array(count), d = new THREE.Vector3();
  for (let i = 0; i < count; i++) { d.randomDirection().multiplyScalar(speed * (0.25 + Math.random())); vel.set([d.x, d.y, d.z], i * 3); rnd[i] = Math.random(); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(vel, 3)); g.setAttribute('rnd', new THREE.BufferAttribute(rnd, 1));
  const p = new THREE.Points(g, new THREE.ShaderMaterial({ ...burstShader, uniforms: { uAge: { value: 0 }, uScale: { value: 1 }, uColor: { value: new THREE.Color(color) } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  p.position.copy(at); p.frustumCulled = false; scene.add(p); sparks.push({ p, age: 0 });
}

// topshiriq kapsulasi: rahbardan agentga (yoki qaytib) egri yo'l bo'ylab uchadi
const capsuleShape = new THREE.SphereGeometry(0.13, 16, 12);
function capsule(key, back) {
  const n = nodes[key]; if (!n) return;
  const m = new THREE.Mesh(capsuleShape, new THREE.MeshBasicMaterial({ color: new THREE.Color(n.color).lerp(new THREE.Color('#fff'), 0.45) }));
  scene.add(m); capsules.push({ m, n, back, age: 0 });
}
let capsules = [], orbitLine = null;

// ma'lumot halqasi: ulushni yoy bilan ko'rsatadi (piksel o'lchamida, doim tiniq)
const arcs = new Map();
function arc(id, x, y, radius, part, color, alpha = 1, thick = 3) {
  let m = arcs.get(id);
  if (!m) {
    m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, uniforms: { uP: { value: 0 }, uR: { value: 1 }, uW: { value: 3 }, uA: { value: 1 }, uColor: { value: new THREE.Color(color) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv*2.-1.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `uniform float uP,uR,uW,uA; uniform vec3 uColor; varying vec2 vUv;
        void main(){ float r=length(vUv)*(uR+uW), d=abs(r-uR); float e=1.-smoothstep(uW*.5-.6,uW*.5+.6,d); if(e<=0.) discard;
          float a=atan(vUv.x,vUv.y)/6.2831853; a=a<0.?a+1.:a; float on=step(a,uP); gl_FragColor=vec4(mix(vec3(.55,.68,.95),uColor,on),e*uA*mix(.16,1.,on)); }` }));
    m.frustumCulled = false; hud.add(m); arcs.set(id, m);
  }
  const u = m.material.uniforms, full = (radius + thick) * 2;
  u.uP.value += (part - u.uP.value) * 0.12; u.uR.value = radius; u.uW.value = thick; u.uA.value = alpha; u.uColor.value.set(color);
  m.scale.set(full, full, 1); m.position.set(x, view.h - y, 0); m.renderOrder = 15; m.visible = true;
}

function build(actors) {
  renderer = new THREE.WebGLRenderer({ antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1); renderer.info.autoReset = true; gpu = gpuTimer(renderer);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(45, 2, 0.1, 200); camera.position.set(0, 0, 14);

  const n = 2600, sp = new Float32Array(n * 3), sc = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    sp.set(new THREE.Vector3().randomDirection().multiplyScalar(30 + Math.random() * 40).toArray(), i * 3); // har tomonda: aylanganda ham yulduz ko'rinadi
    const c = new THREE.Color().setHSL(0.55 + Math.random() * 0.22, 0.7, 0.35 + Math.random() * 0.5); sc.set([c.r, c.g, c.b], i * 3);
  }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); sg.setAttribute('color', new THREE.BufferAttribute(sc, 3));
  const rs = new Float32Array(n); for (let i = 0; i < n; i++) rs[i] = Math.random();
  sg.setAttribute('rnd', new THREE.BufferAttribute(rs, 1));
  stars = new THREE.Points(sg, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, vertexColors: true, uniforms: uni({ uScale: { value: 1 } }),
    vertexShader: `attribute float rnd; uniform float uScale; varying vec3 vC; ${WARP}
      void main(){ vC=color; vec4 mv=modelViewMatrix*vec4(position,1.); gl_Position=warp(projectionMatrix*mv,rnd*.35); gl_PointSize=max(1.3,(1.4+rnd*rnd*2.6)*uScale*(45./-mv.z)); }`,
    fragmentShader: `varying vec3 vC; varying float vHot; void main(){ ${DOT} gl_FragColor=vec4(vC+vec3(.05,.12,.3)*vHot,a); }`,
  }));
  stars.frustumCulled = false; scene.add(stars);

  // agentlar orbitasi
  const path = [];
  for (let i = 0; i <= 240; i++) { const a = (i / 240) * TAU; path.push(new THREE.Vector3(Math.cos(a) * 8.4, Math.sin(a) * 4.05 + 0.45, ringZ(a))); }
  orbitLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(path), new THREE.LineBasicMaterial({ color: '#3f86d0', transparent: true, opacity: 0.38, depthWrite: false, blending: THREE.AdditiveBlending })); scene.add(orbitLine);
  const disk = new THREE.Group(); disk.rotation.set(1.34, 0.12, 0); disk.position.y = -0.2; scene.add(disk);
  galaxy = spiral(8000); disk.add(galaxy);

  core = new THREE.Group(); scene.add(core);
  core.userData.shell = orb(13000, 2.05, '#4b2bff', '#35e8ff', 2.75, 0.42);
  core.userData.heart = orb(2000, 0.95, '#ffffff', '#7a8cff', 3.4, 0.7);
  core.userData.rings = [ring(2.95, '#4ee3ff', 1100, 0.12), ring(3.35, '#8a6bff', 700, 0.3), ring(2.6, '#ffffff', 300, 0.05), ring(4.15, '#35e8ff', 440, 0.04), ring(4.75, '#c06bff', 360, 0.04)];
  core.userData.rings[0].rotation.set(1.25, 0, 0.3); core.userData.rings[1].rotation.set(1.05, 0, -0.45); core.userData.rings[2].rotation.set(1.45, 0, 0.1);
  core.userData.rings[3].rotation.set(0.45, 0, 0.9); core.userData.rings[4].rotation.set(2.5, 0, -0.7);
  core.add(core.userData.shell, core.userData.heart, ...core.userData.rings);

  nodes = {};
  ORDER.forEach((key, i) => {
    if (!actors[key]) return;
    const color = actors[key].color, ang = Math.PI / 2 - (i / ORDER.length) * TAU;
    const at = new THREE.Vector3(Math.cos(ang) * 8.4, Math.sin(ang) * 4.05 + 0.45, ringZ(ang));
    const group = new THREE.Group(); group.position.copy(at); scene.add(group);
    const halo = ring(0.92, color, 260, 0.02); halo.rotation.x = 1.2;
    group.add(halo);
    const flow = stream(new THREE.Vector3(0, 0, 0), group.position, color); scene.add(flow);
    nodes[key] = { home: at, group, color, halo, flow, vel: new THREE.Vector3(), on: 0, hover: 0 };
  });

  quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const vertexShader = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
  blurMat = new THREE.ShaderMaterial({
    uniforms: { tex: { value: null }, dir: { value: new THREE.Vector2() }, cut: { value: 0 } }, vertexShader,
    fragmentShader: `uniform sampler2D tex; uniform vec2 dir; uniform float cut; varying vec2 vUv;
      vec3 s(vec2 o){ vec3 c=texture2D(tex,vUv+dir*o.x).rgb; return max(c-cut,0.); }
      void main(){ vec3 c=s(vec2(0.))*.227; c+=(s(vec2(1.385))+s(vec2(-1.385)))*.316; c+=(s(vec2(3.231))+s(vec2(-3.231)))*.07; gl_FragColor=vec4(c,1.); }`,
  });
  fxMat = new THREE.ShaderMaterial({
    uniforms: { far: { value: null }, sun: { value: new THREE.Vector2(0.5, 0.5) }, glow: { value: 0 } }, vertexShader,
    fragmentShader: `uniform sampler2D far; uniform vec2 sun; uniform float glow; varying vec2 vUv;
      void main(){ vec2 st=(sun-vUv)/12., uv=vUv; vec3 rays=vec3(0.); float w=1.;
        for(int i=0;i<11;i++){ uv+=st; rays+=texture2D(far,uv).rgb*w; w*=.85; }
        vec3 streak=vec3(0.); for(int i=1;i<7;i++){ float o=float(i)*.03, f=1.-float(i)/7.; streak+=(texture2D(far,vUv+vec2(o,0.)).rgb+texture2D(far,vUv-vec2(o,0.)).rgb)*f; }
        gl_FragColor=vec4(rays*(.05+glow*.06)+streak*vec3(.16,.34,.95)*.11,1.); }`,
  });
  compMat = new THREE.ShaderMaterial({
    uniforms: { base: { value: null }, near: { value: null }, far: { value: null }, fx: { value: null }, rays: { value: 1 }, bloom: { value: 1 }, flash: { value: 0 } }, vertexShader,
    fragmentShader: `uniform sampler2D base,near,far,fx; uniform float flash,rays,bloom; varying vec2 vUv;
      void main(){ vec2 q=vUv-.5;
        vec3 c=texture2D(base,vUv).rgb*1.08+(texture2D(near,vUv).rgb*.6+texture2D(far,vUv).rgb*1.1)*bloom;
        if(rays>0.) c+=texture2D(fx,vUv).rgb;
        float neb=exp(-dot(q*vec2(1.3,1.9),q*vec2(1.3,1.9))*5.);
        c=1.-exp(-c*1.3); c*=1.-dot(q,q)*.6; c+=flash*vec3(.35,.5,.8)*neb;
        gl_FragColor=vec4(c,1.); }`,
  });
  quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), blurMat);
  hud = new THREE.Scene(); hudCam = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);
  paintTheme();
}

function resize(w, h) {
  size = { w, h };
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // tor oynada ham barcha agentlar ko'rinsin
  camera.fov = 2 * Math.atan(Math.max(Math.tan(Math.PI / 8), 9.8 / 14 / camera.aspect)) * (180 / Math.PI);
  camera.updateProjectionMatrix();
  targets?.forEach((t) => t.dispose());
  // 11-11-10 format: HDR, lekin yarim-float'dan ikki baravar yengil
  const make = (d) => new THREE.WebGLRenderTarget(Math.max(1, Math.round((w * detail) / d)), Math.max(1, Math.round((h * detail) / d)), { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat, depthBuffer: false });
  targets = [make(1), make(3), make(3), make(8), make(8), make(4)];
}

function pass(material, out) { quad.material = material; renderer.setRenderTarget(out); renderer.render(quad, quadCam); }

function compose() {
  const [main, a, b, c, d, fx] = targets;
  renderer.setRenderTarget(main); renderer.render(scene, camera);
  const blur = (from, to, x, y, cut) => { blurMat.uniforms.tex.value = from.texture; blurMat.uniforms.dir.value.set(x, y); blurMat.uniforms.cut.value = cut; pass(blurMat, to); };
  blur(main, a, 1.5 / a.width, 0, 0.18); blur(a, b, 0, 1.5 / a.height, 0);
  blur(b, c, 1.6 / c.width, 0, 0); blur(c, d, 0, 1.6 / c.height, 0);
  const rays = quality > 0.35;
  if (rays) {
    v.set(0, 0, 0).project(camera);
    fxMat.uniforms.far.value = d.texture; fxMat.uniforms.sun.value.set((v.x + 1) / 2, (v.y + 1) / 2); fxMat.uniforms.glow.value = energy + flash;
    pass(fxMat, fx);
  }
  const u = compMat.uniforms;
  u.base.value = main.texture; u.near.value = b.texture; u.far.value = d.texture; u.fx.value = fx.texture;
  u.rays.value = rays ? 1 : 0; u.flash.value = flash; u.bloom.value = 1 / Math.sqrt(Math.max(1, view3.zoom));
  pass(compMat, null);
}

const v = new THREE.Vector3();
let view = { w: 1, h: 1 };
function project(p) {
  const depth = -v.copy(p).applyMatrix4(camera.matrixWorldInverse).z;
  v.copy(p).project(camera);
  // depth: kameragacha masofa, s: shu masofadagi kattalik
  return { x: ((v.x + 1) / 2) * view.w, y: ((1 - v.y) / 2) * view.h, depth, s: Math.min(3.5, 14 / Math.max(1, depth)), seen: depth > 1.5 };
}
const placed = () => Object.entries(nodes).map(([key, n]) => ({ key, ...project(n.group.position) })).filter((p) => p.seen);

function text(ctx, s, x, y, font, color, max) {
  ctx.font = `${font} ${FONT}`; ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  let out = String(s || '');
  if (max && ctx.measureText(out).width > max) { while (out.length > 1 && ctx.measureText(`${out}…`).width > max) out = out.slice(0, -1); out += '…'; }
  ctx.fillText(out, x, y);
}

const labels = new Map();
let hud, hudCam;
const measure = document.createElement('canvas').getContext('2d');

// yozuv faqat mazmuni o'zgarganda qayta chiziladi
function label(id, sig, w, h, draw) {
  let l = labels.get(id);
  if (!l) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
    mesh.frustumCulled = false; hud.add(mesh);
    l = { mesh, sig: '', canvas: null, w: 0, h: 0 }; labels.set(id, l);
  }
  if (l.sig !== sig) {
    const W = Math.ceil(w * dpx), H = Math.ceil(h * dpx);
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'); g.scale(dpx, dpx); draw(g);
    l.mesh.material.map?.dispose();
    const tex = new THREE.CanvasTexture(c);
    tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter; tex.colorSpace = THREE.SRGBColorSpace; // ranglar canvasdagidek chiqadi
    l.mesh.material.map = tex; l.mesh.material.needsUpdate = true;
    l.sig = sig; l.w = W / dpx; l.h = H / dpx;
  }
  return l;
}
function place(l, x, top, alpha = 1, order = 0) {
  // qurilma pikseliga tekislanadi, shunda harf tiniq qoladi
  const left = Math.round((x - l.w / 2) * dpx) / dpx, t = Math.round(top * dpx) / dpx;
  l.mesh.scale.set(l.w, l.h, 1); l.mesh.position.set(left + l.w / 2, view.h - t - l.h / 2, 0);
  l.mesh.material.opacity = alpha; l.mesh.renderOrder = order; l.mesh.visible = true;
}

function plate(id, x, y, u, name, msg, color, lit, strong, alpha, order) {
  measure.font = `600 ${14 * u}px ${FONT}`; const wn = measure.measureText(name).width;
  measure.font = `${11.5 * u}px ${FONT}`; let line = String(msg || '');
  while (line.length > 1 && measure.measureText(line).width > 200 * u) line = `${line.slice(0, -2)}…`;
  const w = Math.max(wn, measure.measureText(line).width) + 28 * u, h = 40 * u;
  const l = label(id, [name, line, color, lit, strong, u, dpx].join('|'), w, h, (g) => {
    g.shadowColor = 'rgba(0,0,0,.95)'; g.shadowBlur = 7;
    text(g, name, w / 2, 13 * u, `600 ${14 * u}px`, '#f5f8ff');
    text(g, line, w / 2, 28 * u, `${11.5 * u}px`, lit || strong ? color : '#aebbda');
  });
  place(l, x, y - 11 * u, alpha, order);
}

function words(id, x, y, lines, alpha = 1) {
  measure.font = `${lines[0][1]} ${FONT}`;
  const w = Math.max(...lines.map(([s, font]) => { measure.font = `${font} ${FONT}`; return measure.measureText(s).width; })) + 30;
  let h = 12; const at = lines.map(([, , , size]) => { const mid = h + size / 2; h += size; return mid - 6; });
  const l = label(id, JSON.stringify([lines, dpx]), w, h, (g) => {
    if (id === 'core') { // yorqin yadro ustida ism o'qiladigan bo'lsin
      const soft = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      soft.addColorStop(0, 'rgba(2,4,14,.72)'); soft.addColorStop(1, 'rgba(2,4,14,0)');
      g.save(); g.translate(0, h / 2); g.scale(1, h / w); g.translate(0, -w / 2); g.fillStyle = soft; g.fillRect(0, 0, w, w); g.restore();
    }
    g.shadowColor = 'rgba(0,0,0,.95)'; g.shadowBlur = 8;
    lines.forEach(([s, font, color], i) => text(g, s, w / 2, at[i], font, color));
  });
  place(l, x, y - h / 2, alpha, 50);
}

function labelsPass(state) {
  const { actors, selected, caption } = state;
  const u = Math.max(0.75, Math.min(1.35, view.w / 1300));
  for (const l of labels.values()) l.mesh.visible = false;
  for (const m of tiles.values()) m.visible = false;
  for (const m of arcs.values()) m.visible = false;
  const far = 14 / view3.zoom;
  placed().sort((a, b) => b.depth - a.depth).forEach((p, i) => {
    const a = actors[p.key], fade = Math.max(0.35, Math.min(1, 1 - (p.depth - far) / 13));
    const n = nodes[p.key], tile = tileSprite(p.key, a.color);
    const side = Math.max(44, 80 * u * p.s) * (1 + n.hover * 0.16 + n.on * 0.14 + Math.sin(now * 1.3 + a.phase) * 0.012);
    tile.scale.set(side, side, 1); tile.position.set(Math.round(p.x), Math.round(view.h - p.y), 0);
    tile.material.opacity = Math.max(0.55, fade); tile.renderOrder = i; tile.visible = true;
    if (state.load?.[p.key] || n.on > 0.05) arc(p.key, p.x, p.y, side * 0.66, state.load?.[p.key] || 0, a.color, fade * 0.9, 2.5 * u);
    plate(p.key, p.x, p.y + side * 0.42 + 11 * u, u, a.name, a.say?.text || (a.working ? a.task || 'Ishlayapti' : a.role), a.color, !!(a.say || a.working || hand.over === p.key), selected === p.key, fade, i + 20);
  });
  const boss = actors[CORE_KEY], c = project(core.position);
  const busy = Object.values(actors).filter((a) => a.working).length;
  if (c.seen) {
    words('core', c.x, c.y + 6 * u, [[boss.name, `600 ${32 * u}px`, '#ffffff', 40 * u], [busy ? `${busy} agent ishlayapti` : 'Tayyor turibman', `${13 * u}px`, '#a8e9ff', 20 * u]]);
    if (state.progress != null) arc('core', c.x, c.y, view.h * 0.285 * c.s, state.progress, look3().start, 0.95, 5 * u);
    const under = boss.say?.text || (boss.working ? boss.task : '');
    if (under && !caption) words('under', c.x, c.y + view.h * 0.2 * c.s, [[under, `${14 * u}px`, '#dbe8ff', 20 * u]]);
  }
  renderer.autoClear = false; renderer.setRenderTarget(null); renderer.render(hud, hudCam); renderer.autoClear = true;
}

// ko'rsatkich nurini berilgan nuqtadan o'tuvchi (kameraga qaragan) tekislikka tushiradi
function unproject(nx, ny, through) {
  const fwd = camera.getWorldDirection(new THREE.Vector3());
  const dir = new THREE.Vector3(nx, ny, 0.5).unproject(camera).sub(camera.position);
  const k = through.clone().sub(camera.position).dot(fwd) / dir.dot(fwd);
  return dir.multiplyScalar(k).add(camera.position);
}
const target = () => new THREE.Vector3(view3.tx, view3.ty, view3.twz);
function push(f) {
  trail[trailAt] = { x: hand.nx, y: hand.ny, born: now, f };
  trailAt = (trailAt + 1) % TRAIL;
}
function track(x, y) {
  const nx = (x / view.w) * 2 - 1, ny = 1 - (y / view.h) * 2;
  const dist = Math.hypot(x - hand.x, y - hand.y);
  Object.assign(hand, { x, y, nx, ny });
  return dist;
}

window.OfficeScene = {
  look(x, y) { mouse.x = x; mouse.y = y; },
  down(x, y) {
    if (!nodes) return;
    track(x, y);
    const key = window.OfficeScene.pick(x, y);
    Object.assign(hand, { down: true, since: now, moved: 0, drag: key && nodes[key] ? key : null, over: null, orbit: false });
    Object.assign(orbit, { vy: 0, vp: 0, touched: now, home: false });
    if (!hand.drag) push(0.2);
  },
  move(x, y) {
    if (!nodes) return null;
    const px = hand.x, py = hand.y;
    const dist = track(x, y);
    hand.moved += dist;
    if (hand.down && !hand.drag && hand.mag < 0.15 && hand.moved > 8) hand.orbit = true;
    if (hand.orbit && hand.down) {
      const dyaw = -(x - px) * 0.0062, dpitch = (y - py) * 0.0045, gap = Math.max(0.012, now - orbit.moved);
      orbit.yaw += dyaw; orbit.pitch = clampPitch(orbit.pitch + dpitch);
      orbit.vy = orbit.vy * 0.4 + Math.max(-9, Math.min(9, dyaw / gap)) * 0.6;
      orbit.vp = orbit.vp * 0.4 + Math.max(-4, Math.min(4, dpitch / gap)) * 0.6;
      orbit.moved = now; orbit.touched = now;
    }
    if (hand.down && !hand.drag && now - hand.lastPush > 0.045 && dist > 3) {
      push(Math.min(hand.orbit ? 0.14 : 0.26, dist * 0.006));
      hand.lastPush = now;
    }
    hand.over = hand.down ? null : window.OfficeScene.pick(x, y);
    return hand.over;
  },
  // qaytaradi: oddiy bosish bo'lsa agent kaliti, sudrash bo'lsa undefined
  up(x, y) {
    if (!hand.down) return undefined;
    track(x, y);
    const click = hand.moved < 7 && now - hand.since < 0.45;
    if (!click && hand.mag > 0.25) {
      push(0.18 + hand.mag * 0.2);
      const hit = unproject(hand.nx, hand.ny, target());
      shockwave(hit, '#7fe9ff', 4.5);
      flash = 0.35;
    }
    if (now - orbit.moved > 0.09) { orbit.vy = 0; orbit.vp = 0; }
    orbit.touched = now;
    hand.down = false; hand.drag = null; hand.orbit = false;
    return click ? window.OfficeScene.pick(x, y) : undefined;
  },
  leave() { hand.over = null; mouse.x = 0; mouse.y = 0; },
  // ko'rsatkich ostidagi nuqta joyida qoladigan zoom
  zoom(f, x = view.w / 2, y = view.h / 2) {
    if (!nodes) return;
    const nx = (x / view.w) * 2 - 1, ny = 1 - (y / view.h) * 2;
    const z = Math.min(3.5, Math.max(0.6, view3.tz * f));
    const hit = unproject(nx, ny, target());
    const next = target().sub(hit).multiplyScalar(view3.tz / z).add(hit);
    view3.tx = next.x; view3.ty = next.y; view3.twz = next.z; view3.tz = z;
    orbit.touched = now;
    this.clamp();
  },
  pan(dx, dy) {
    const unit = (2 * Math.tan((camera.fov * Math.PI) / 360) * (14 / view3.tz)) / view.h;
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    const next = target().addScaledVector(right, dx * unit).addScaledVector(up, -dy * unit);
    view3.tx = next.x; view3.ty = next.y; view3.twz = next.z; this.clamp();
  },
  clamp() {
    const next = target().clampLength(0, 11 * Math.max(0, 1 - 1 / view3.tz));
    view3.tx = next.x; view3.ty = next.y; view3.twz = next.z;
  },
  reset() { view3.tz = 1; view3.tx = 0; view3.ty = 0; view3.twz = 0; Object.assign(orbit, { vy: 0, vp: 0, wy: 0, wp: 0, home: true }); },
  zoomLevel: () => view3.tz,
  // ikki barmoq yoki g'ildirak: kamerani aylantiradi (silliq)
  rotate(dx, dy) {
    orbit.wy = Math.max(-2.5, Math.min(2.5, orbit.wy + dx * 0.0042));
    orbit.wp = Math.max(-1.2, Math.min(1.2, orbit.wp - dy * 0.0034));
    orbit.vy = 0; orbit.vp = 0; orbit.home = false; orbit.touched = now;
  },
  /** 0.2 (eng tez) dan 1 gacha (eng tiniq): o'lcham pog'onalab o'zgaradi, har safar bufer qayta ochilmaydi. */
  setQuality(q) { quality = q; const next = Math.round((0.4 + q * 0.5) * 20) / 20; if (next !== detail) { detail = next; size = { w: 0, h: 0 }; } },
  gpu: () => gpu?.ms || 0,
  resetGpu: () => gpu?.reset(),
  setTheme(name) { if (!THEMES[name] || name === theme) return; theme = name; if (nodes) paintTheme(); },
  canvas: () => renderer?.domElement || null,
  /** Agent ekranda qayerda turibdi (karta shu yerga qo'yiladi). */
  at(key) { if (!nodes) return null; const p = project(nodes[key] ? nodes[key].group.position : core.position); return p.seen ? { x: p.x, y: p.y, r: key === CORE_KEY ? view.h * 0.17 * p.s : 46 * p.s } : null; },
  camera: () => ({ yaw: orbit.yaw, pitch: orbit.pitch, zoom: view3.zoom }),
  fx(kind, key) {
    if (!nodes) return;
    const n = nodes[key], at = n ? n.group.position : core.position, color = n ? n.color : look3().start;
    if (kind === 'start') { shockwave(core.position, look3().start); flash = 1; energy = 1.6; }
    else if (kind === 'done') { shockwave(core.position, '#8dffcf'); shockwave(core.position, '#8a6bff', 9); burst(core.position, '#bfefff', 2600, 9); flash = 1.2; energy = 2; }
    else if (kind === 'hit') { shockwave(at, color, 2.4); burst(at, color, 220, 3.5); }
    else if (kind === 'send' || kind === 'back') capsule(key, kind === 'back');
    else if (kind === 'fail') { shockwave(at, '#ff3b4e', 4); burst(at, '#ff3b4e', 300, 4); }
  },
  render(host, state) {
    const { actors, t, w, h } = state;
    if (!nodes) {
      build(actors);
      renderer.domElement.className = 'scene-gl';
      host.before(renderer.domElement);
    }
    view = { w, h };
    const k = state.dpr || 1, W = Math.round(w * k), H = Math.round(h * k);
    if (size.w !== W || size.h !== H) resize(W, H);
    shared.uCrisp.value = Math.pow(view3.zoom, -0.5) * detail;
    const crowd = Math.min(1, 0.45 + quality * 0.8); // yuklama oshsa zarralar ham siyraklashadi
    galaxy.geometry.setDrawRange(0, Math.round(8000 * crowd)); stars.geometry.setDrawRange(0, Math.round(2600 * crowd));
    const dt = Math.max(0, Math.min(0.05, t - prevT)); prevT = t;
    const boss = actors[CORE_KEY], busy = Object.values(actors).filter((a) => a.working).length;
    energy += ((boss.working || busy ? 0.75 : 0) - energy) * Math.min(1, dt * 1.5);
    now = t; if (born < 0) born = t;
    shared.uIntro.value = Math.max(0, 1 - (t - born) / 2.6);
    shared.uAspect.value = W / H;
    let active = 0;
    for (let i = 0; i < TRAIL; i++) { const p = trail[i], age = t - p.born, f = age < 4 ? p.f : 0; if (f > 0) active = 1; shared.uTrail.value[i].set(p.x, p.y, age, f); }
    shared.uActive.value = active;
    // bosib turilganda magnit kuchayadi (agent tortilayotganda emas)
    const wantMag = hand.down && !hand.drag && !hand.orbit ? Math.min(1, Math.max(0, t - hand.since - 0.18) * 1.6) : 0;
    hand.mag += (wantMag - hand.mag) * Math.min(1, dt * (wantMag ? 5 : 14));
    hand.spin = hand.mag < 0.01 ? 0 : hand.spin + dt * (0.6 + hand.mag * 1.4);
    shared.uMag.value.set(hand.nx, hand.ny, hand.mag < 0.01 ? 0 : hand.mag * 0.3, hand.spin * 0.45);
    const ease = Math.min(1, dt * 9);
    view3.zoom += (view3.tz - view3.zoom) * ease; view3.x += (view3.tx - view3.x) * ease; view3.y += (view3.ty - view3.y) * ease; view3.z += (view3.twz - view3.z) * ease;
    flash = Math.max(0, flash - dt * 1.6);

    const scale = H / 800;
    const { shell, heart, rings } = core.userData;
    for (const [p, speed] of [[shell, 0.09], [heart, -0.22]]) {
      p.rotation.y += dt * speed * (1 + energy * 2.5);
      const u = p.material.uniforms;
      u.uT.value = t; u.uScale.value = scale; u.uAmp.value = (p === shell ? 0.34 : 0.6) + energy * 0.22; u.uBright.value = 0.5 + energy * 0.35;
    }
    rings.forEach((r, i) => { r.rotateY(dt * (i % 2 ? -0.3 : 0.45) * (1 + energy * 2)); r.material.uniforms.uSize.value = 2.2 + energy * 0.8; r.material.uniforms.uScale.value = scale; });
    stars.material.uniforms.uScale.value = scale;
    galaxy.rotation.z += dt * (0.035 + energy * 0.09);
    galaxy.material.uniforms.uT.value = t; galaxy.material.uniforms.uScale.value = scale;
    if (t > nextMeteor) { meteor(); nextMeteor = t + 0.7 + Math.random() * 2.6; }
    for (const m of meteors) { m.age += dt; m.line.position.addScaledVector(m.vel, dt); m.line.material.opacity = Math.max(0, Math.sin(Math.min(1, m.age / 1.3) * Math.PI)); }
    meteors = meteors.filter((m) => { if (m.age < 1.3) return true; scene.remove(m.line); m.line.geometry.dispose(); m.line.material.dispose(); return false; });
    core.scale.setScalar(1 + Math.sin(t * (1.4 + energy * 3)) * 0.018 * (1 + energy));

    for (const [key, n] of Object.entries(nodes)) {
      const a = actors[key], pos = n.group.position;
      // tortilsa qo'lga ergashadi, qo'yib yuborilsa prujinadek joyiga qaytadi
      if (hand.drag === key) {
        const goal = unproject(hand.nx, hand.ny, n.home);
        n.vel.copy(goal).sub(pos).multiplyScalar(14); pos.lerp(goal, Math.min(1, dt * 18));
      } else {
        n.vel.addScaledVector(v.copy(n.home).sub(pos), dt * 42).multiplyScalar(Math.exp(-dt * 5));
        pos.addScaledVector(n.vel, dt);
      }
      n.flow.material.uniforms.uMid.value.copy(pos).multiplyScalar(0.5).add(v.set(0, 0.6, 2.6));
      n.hover += ((hand.over === key ? 1 : 0) - n.hover) * Math.min(1, dt * 6);
      n.on += ((a.working ? 1 : 0) - n.on) * Math.min(1, dt * 3);
      n.halo.visible = n.on > 0.06; // halqa faqat agent ishlayotganda
      n.group.scale.setScalar(1 + n.on * 0.28 + n.hover * 0.12 + Math.sin(t * 1.3 + a.phase) * 0.012);
      n.halo.rotation.z += dt * (0.2 + n.on * 2.2); n.halo.rotation.x = 1.2 + Math.sin(t * 0.7 + a.phase) * 0.35;
      n.halo.material.uniforms.uOpacity.value = 0.55 + n.on * 0.45; n.halo.material.uniforms.uScale.value = scale;
      const f = n.flow.material.uniforms; f.uT.value = t; f.uOn.value = n.on; f.uScale.value = scale;
    }

    for (const wave of waves) { wave.age += dt; const q = wave.age / 1.5; wave.m.scale.setScalar(0.3 + wave.max * (1 - (1 - q) ** 3)); wave.m.material.opacity = Math.max(0, 1 - q); }
    waves = waves.filter((wave) => { if (wave.age < 1.5) return true; scene.remove(wave.m); wave.m.geometry.dispose(); wave.m.material.dispose(); return false; });
    for (const s of sparks) { s.age += dt; s.p.material.uniforms.uAge.value = s.age; s.p.material.uniforms.uScale.value = scale; }
    sparks = sparks.filter((s) => { if (s.age < 1.8) return true; scene.remove(s.p); s.p.geometry.dispose(); s.p.material.dispose(); return false; });

    for (const c of capsules) {
      c.age += dt / 0.95; const q = Math.min(1, c.age), e = q * q * (3 - 2 * q), k = c.back ? 1 - e : e, to = c.n.group.position;
      v.copy(to).multiplyScalar(0.5); v.y += 0.6; v.z += 2.6;
      c.m.position.set(2 * k * (1 - k) * v.x + k * k * to.x, 2 * k * (1 - k) * v.y + k * k * to.y, 2 * k * (1 - k) * v.z + k * k * to.z);
      c.m.scale.setScalar(0.6 + Math.sin(q * Math.PI) * 0.9);
    }
    capsules = capsules.filter((c) => { if (c.age < 1) return true; scene.remove(c.m); c.m.material.dispose(); return false; });
    stars.rotation.z = t * 0.004;
    // yaqinlashganda suzish kamayadi, shunda ko'rsatkich ostidagi joy qimirlamaydi
    const calm = 1 / (view3.zoom * view3.zoom * view3.zoom);
    drift.x += (mouse.x * 0.06 + Math.sin(t * 0.13) * 0.035 - drift.x) * Math.min(1, dt * 2);
    drift.y += (-mouse.y * 0.045 + Math.cos(t * 0.11) * 0.02 - drift.y) * Math.min(1, dt * 2);
    if (!hand.down) {
      orbit.yaw += orbit.vy * dt; orbit.pitch = clampPitch(orbit.pitch + orbit.vp * dt);
      const slow = Math.exp(-dt * 1.25); orbit.vy *= slow; orbit.vp *= Math.exp(-dt * 2.5);
      // biroz tinch qolsa, old ko'rinishga silliq qaytadi
      if (orbit.home || t - orbit.touched > 12) {
        const back = Math.min(1, dt * (orbit.home ? 4 : 0.7));
        orbit.yaw += (Math.round(orbit.yaw / TAU) * TAU - orbit.yaw) * back; orbit.pitch -= orbit.pitch * back;
      }
    }
    const take = Math.min(1, dt * 7);
    orbit.yaw += orbit.wy * take; orbit.pitch = clampPitch(orbit.pitch + orbit.wp * take); orbit.wy *= 1 - take; orbit.wp *= 1 - take;
    const yaw = orbit.yaw + drift.x * calm, pitch = orbit.pitch + drift.y * calm, dist = 14 / view3.zoom - flash * 0.5;
    camera.position.set(view3.x + Math.sin(yaw) * Math.cos(pitch) * dist, view3.y + Math.sin(pitch) * dist, view3.z + Math.cos(yaw) * Math.cos(pitch) * dist);
    camera.lookAt(view3.x, view3.y, view3.z); camera.updateMatrixWorld();

    dpx = k;
    hudCam.right = w; hudCam.top = h; hudCam.updateProjectionMatrix();
    gpu.begin(); compose(); labelsPass(state); gpu.end();
  },
  pick(x, y) {
    if (!nodes) return null;
    const c = project(core.position);
    const near = placed().filter((p) => Math.hypot(p.x - x, p.y + 16 * p.s - y) < Math.max(40, 56 * p.s)).sort((a, b) => a.depth - b.depth)[0];
    if (near) return near.key;
    return c.seen && Math.hypot(c.x - x, c.y - y) < view.h * 0.17 * c.s ? CORE_KEY : null;
  },
};
