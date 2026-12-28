// The world around the jet: sky, ground, runway, airfield buildings, trees, hills and clouds.
// World axes: Y up, metres. The runway runs along Z, centred on the origin.
import * as THREE from 'three';
import { makeTex } from './tex.js';

export const RUNWAY = { length: 3000, width: 45, start: -1500 };

function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}

function rand(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function grassTex() {
  const r = rand(7);
  return canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#5d7a3a'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) {
      const v = r();
      g.fillStyle = v < 0.33 ? '#6b8a44' : v < 0.66 ? '#526d33' : '#738f4b';
      g.fillRect(r() * w, r() * h, 2 + r() * 4, 2 + r() * 4);
    }
    for (let i = 0; i < 40; i++) {
      g.fillStyle = `rgba(${90 + r() * 40},${100 + r() * 30},${50 + r() * 20},0.25)`;
      g.beginPath(); g.arc(r() * w, r() * h, 20 + r() * 60, 0, 7); g.fill();
    }
  }, [400, 400]);
}

function runwayTex() {
  // One texture for the whole runway: 45 m wide x 3000 m long, drawn at 8 px per metre across.
  return canvasTex(360, 8192, (g, w, h) => {
    const r = rand(3);
    g.fillStyle = '#3b3d40'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 30000; i++) { g.fillStyle = r() < 0.5 ? '#35373a' : '#424448'; g.fillRect(r() * w, r() * h, 2, 2); }
    const m = h / 3000; // px per metre along
    g.fillStyle = '#e9e9e2';
    // side stripes
    g.fillRect(8, 0, 6, h); g.fillRect(w - 14, 0, 6, h);
    // centre line dashes: 30 m line, 20 m gap
    for (let z = 120; z < 2880; z += 50) g.fillRect(w / 2 - 3, z * m, 6, 30 * m);
    // threshold piano keys at both ends
    for (const end of [0, 1]) {
      for (let k = 0; k < 12; k++) {
        const x = 22 + k * 27 + (k >= 6 ? 12 : 0);
        const y0 = end ? h - (6 + 45) * m : 6 * m;
        g.fillRect(x, y0, 14, 45 * m);
      }
      // touchdown zone bars at 300 m
      for (const side of [-1, 1]) {
        const x = w / 2 + side * 70 - 15;
        const y0 = end ? h - (300 + 45) * m : 300 * m;
        g.fillRect(x, y0, 30, 45 * m);
      }
    }
    // runway numbers
    g.save(); g.font = 'bold 150px Arial'; g.textAlign = 'center';
    g.translate(w / 2, 80 * m); g.rotate(Math.PI); g.scale(1, 2.2); g.fillText('36', 0, 0); g.restore();
    g.save(); g.font = 'bold 150px Arial'; g.textAlign = 'center';
    g.translate(w / 2, h - 80 * m); g.scale(1, 2.2); g.fillText('18', 0, 0); g.restore();
  });
}

function skyDome() {
  const geo = new THREE.SphereGeometry(30000, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color('#2f6fc4') }, mid: { value: new THREE.Color('#8fbbe8') }, bottom: { value: new THREE.Color('#d9e6ee') }, sun: { value: new THREE.Vector3() }, sunCol: { value: new THREE.Color('#fff0d0') }, disc: { value: 1.5 }, halo: { value: 0.25 } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 bottom; uniform vec3 sun; uniform vec3 sunCol; uniform float disc; uniform float halo; varying vec3 vP;
      void main(){ float h = vP.y; vec3 c = h > 0.0 ? mix(mid, top, pow(clamp(h,0.0,1.0),0.6)) : mix(mid, bottom, clamp(-h*6.0,0.0,1.0));
        float s = max(dot(vP, normalize(sun)), 0.0); c += sunCol*pow(s,400.0)*disc + sunCol*pow(s,8.0)*halo;
        gl_FragColor = vec4(c,1.0); }`
  });
  const m = new THREE.Mesh(geo, mat); m.renderOrder = -1; m.frustumCulled = false;
  return m;
}

function cloudTex() {
  // the same soft puffs as before, worked out pixel by pixel so the colour stays pure white
  const r = rand(11), puffs = [];
  for (let i = 0; i < 26; i++) puffs.push([0.25 + r() * 0.5, 0.35 + r() * 0.3, (30 + r() * 50) / 256]);
  return makeTex(256, 256, (u, v) => {
    let a = 0; // stacking see-through layers: each puff covers part of what's left
    for (const [x, y, rad] of puffs) { const d = Math.hypot(u - x, v - y) / rad; if (d < 1) a += (1 - a) * 0.55 * (1 - d); }
    return a;
  });
}

export function buildWorld(scene) {
  const sunDir = new THREE.Vector3(-0.45, 0.75, 0.35).normalize();
  const sky = skyDome(); sky.material.uniforms.sun.value.copy(sunDir); scene.add(sky);
  scene.fog = new THREE.Fog('#c7d9e6', 2500, 26000);

  const hemi = new THREE.HemisphereLight('#cfe3ff', '#56603e', 0.7); scene.add(hemi);
  const sun = new THREE.DirectionalLight('#fff3df', 2.4);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera; sc.left = -30; sc.right = 30; sc.top = 30; sc.bottom = -30; sc.near = 1; sc.far = 400;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
  scene.add(sun); scene.add(sun.target);

  // ground
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(60000, 60000), new THREE.MeshLambertMaterial({ map: grassTex() }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

  // runway
  const rw = new THREE.Mesh(new THREE.PlaneGeometry(RUNWAY.width, RUNWAY.length), new THREE.MeshLambertMaterial({ map: runwayTex() }));
  rw.rotation.x = -Math.PI / 2; rw.position.y = 0.03; rw.receiveShadow = true; scene.add(rw);
  // the canvas top maps to the south (-Z) end, where runway 36 starts

  // taxiway and apron
  const asphalt = new THREE.MeshLambertMaterial({ color: '#4a4c4f' });
  const twy = new THREE.Mesh(new THREE.PlaneGeometry(23, 2600), asphalt); twy.rotation.x = -Math.PI / 2; twy.position.set(-150, 0.02, 0); twy.receiveShadow = true; scene.add(twy);
  for (const z of [-1300, 0, 1300]) { const c = new THREE.Mesh(new THREE.PlaneGeometry(130, 23), asphalt); c.rotation.x = -Math.PI / 2; c.position.set(-85, 0.021, z); c.receiveShadow = true; scene.add(c); }
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(160, 420), new THREE.MeshLambertMaterial({ color: '#8a8b86' })); apron.rotation.x = -Math.PI / 2; apron.position.set(-260, 0.02, 0); apron.receiveShadow = true; scene.add(apron);

  // runway edge lights
  const lightGeo = new THREE.SphereGeometry(0.35, 6, 4);
  const edgeMat = new THREE.MeshBasicMaterial({ color: '#fff4c8' });
  const edges = new THREE.InstancedMesh(lightGeo, edgeMat, 2 * 51);
  const mtx = new THREE.Matrix4(); let n = 0;
  for (let i = 0; i <= 50; i++) for (const s of [-1, 1]) { mtx.makeTranslation(s * (RUNWAY.width / 2 + 1.5), 0.4, RUNWAY.start + i * 60); edges.setMatrixAt(n++, mtx); }
  scene.add(edges);
  const blueMat = new THREE.MeshBasicMaterial({ color: '#3d6dff' });
  const blue = new THREE.InstancedMesh(lightGeo, blueMat, 2 * 44); n = 0;
  for (let i = 0; i < 44; i++) for (const s2 of [-1, 1]) { mtx.makeTranslation(-150 + s2 * 13, 0.35, -1290 + i * 60); blue.setMatrixAt(n++, mtx); }
  scene.add(blue);
  // approach lights south of runway 36: a line of white bars leading in
  const appr = new THREE.InstancedMesh(new THREE.BoxGeometry(14, 0.3, 0.6), new THREE.MeshBasicMaterial({ color: '#fff7d8' }), 12);
  for (let i = 0; i < 12; i++) { mtx.makeTranslation(0, 0.4, RUNWAY.start - 60 - i * 60); appr.setMatrixAt(i, mtx); }
  scene.add(appr);

  // hangars and tower
  const wall = new THREE.MeshLambertMaterial({ color: '#b9bdb8' }), roof = new THREE.MeshLambertMaterial({ color: '#6f7a80' });
  const windowMat = new THREE.MeshLambertMaterial({ color: '#30383d', emissive: '#ffcf7a', emissiveIntensity: 0 });
  for (let i = 0; i < 4; i++) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(46, 14, 40), wall); body.position.y = 7; body.castShadow = body.receiveShadow = true; g.add(body);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(23.5, 23.5, 41, 24, 1, false, 0, Math.PI), roof); top.rotation.z = Math.PI / 2; top.rotation.y = Math.PI / 2; top.scale.set(1, 1, 0.35); top.position.y = 14; top.castShadow = true; g.add(top);
    const door = new THREE.Mesh(new THREE.PlaneGeometry(38, 11), windowMat); door.position.set(23.05, 5.6, 0); door.rotation.y = Math.PI / 2; g.add(door);
    g.position.set(-370, 0, -150 + i * 100); scene.add(g);
  }
  const tower = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(7, 26, 7), wall); shaft.position.y = 13; shaft.castShadow = true; tower.add(shaft);
  const cab = new THREE.Mesh(new THREE.CylinderGeometry(6.5, 5, 5, 8), windowMat); cab.position.y = 28.5; cab.castShadow = true; tower.add(cab);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(7.5, 7.5, 1, 8), roof); cap.position.y = 31.5; tower.add(cap);
  tower.position.set(-300, 0, 330); scene.add(tower);

  // windsock
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 6, 6), new THREE.MeshLambertMaterial({ color: '#ddd' })); pole.position.set(60, 3, -1300); scene.add(pole);
  const sock = new THREE.Mesh(new THREE.ConeGeometry(0.5, 3, 10, 1, true), new THREE.MeshLambertMaterial({ color: '#ff6a13', side: THREE.DoubleSide })); sock.rotation.z = -Math.PI / 2.3; sock.position.set(61.4, 5.6, -1300); scene.add(sock);

  // trees
  const trunk = new THREE.CylinderGeometry(0.3, 0.4, 3, 5); trunk.translate(0, 1.5, 0);
  const crown = new THREE.ConeGeometry(3, 9, 7); crown.translate(0, 7, 0);
  const tN = 1400, tr = new THREE.InstancedMesh(trunk, new THREE.MeshLambertMaterial({ color: '#5b4330' }), tN), cr = new THREE.InstancedMesh(crown, new THREE.MeshLambertMaterial({ color: '#2f5a2c' }), tN);
  const r = rand(21); const q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i < tN; i++) {
    let x, z;
    do { x = (r() - 0.5) * 9000; z = (r() - 0.5) * 9000; } while ((Math.abs(x) < 520 && Math.abs(z) < 2300));
    const k = 0.7 + r() * 0.9; s.set(k, k * (0.8 + r() * 0.5), k); p.set(x, 0, z); q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * 6);
    mtx.compose(p, q, s); tr.setMatrixAt(i, mtx); cr.setMatrixAt(i, mtx);
  }
  cr.castShadow = true; scene.add(tr, cr);

  // distant hills
  const hillMat = new THREE.MeshLambertMaterial({ color: '#6f8460', flatShading: true });
  for (let i = 0; i < 46; i++) {
    const a = (i / 46) * Math.PI * 2 + r() * 0.1, d = 11000 + r() * 6000, hgt = 500 + r() * 1400;
    const hill = new THREE.Mesh(new THREE.ConeGeometry(1500 + r() * 2200, hgt, 7), hillMat);
    hill.position.set(Math.cos(a) * d, hgt / 2 - 20, Math.sin(a) * d); scene.add(hill);
  }

  // clouds
  const ct = cloudTex(); const clouds = [];
  for (let i = 0; i < 90; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: ct, transparent: true, depthWrite: false, opacity: 0.85 }));
    const size = 500 + r() * 900; sp.scale.set(size * 1.8, size, 1);
    sp.position.set((r() - 0.5) * 24000, 1300 + r() * 1500, (r() - 0.5) * 24000); scene.add(sp); clouds.push(sp);
  }

  // stars, seen only at night
  const starGeo = new THREE.BufferGeometry(); const sp3 = [];
  for (let i = 0; i < 2500; i++) { const u = r() * 2 - 1, a = r() * Math.PI * 2, h = Math.abs(u) * 0.95 + 0.05; const rr = Math.sqrt(1 - h * h); sp3.push(Math.cos(a) * rr * 25000, h * 25000, Math.sin(a) * rr * 25000); }
  starGeo.setAttribute('position', new THREE.Float32BufferAttribute(sp3, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: '#ffffff', size: 2, sizeAttenuation: false, fog: false, transparent: true, opacity: 0 }));
  stars.frustumCulled = false; scene.add(stars);

  const TIMES = {
    day: { top: '#2f6fc4', mid: '#8fbbe8', bottom: '#d9e6ee', fog: '#c7d9e6', near: 2500, far: 26000, sunDir: [-0.45, 0.75, 0.35], sunCol: '#fff3df', sunI: 2.4, hemiSky: '#cfe3ff', hemiGnd: '#56603e', hemiI: 0.7, exposure: 0.95, disc: 1.5, halo: 0.25, stars: 0, glow: 0, cloud: '#ffffff', lights: 0.5 },
    sunset: { top: '#2c3d78', mid: '#f0905a', bottom: '#f6c48a', fog: '#d9977a', near: 1800, far: 20000, sunDir: [-0.75, 0.1, 0.65], sunCol: '#ffa45c', sunI: 1.9, hemiSky: '#ffc49a', hemiGnd: '#4a3a30', hemiI: 0.45, exposure: 0.95, disc: 2.5, halo: 0.6, stars: 0, glow: 0.4, cloud: '#ffb58a', lights: 0.8 },
    night: { top: '#01030a', mid: '#0a1430', bottom: '#111a2c', fog: '#0a1120', near: 1500, far: 18000, sunDir: [0.4, 0.6, -0.5], sunCol: '#9fb4ff', sunI: 0.22, hemiSky: '#4a62a8', hemiGnd: '#0c0c10', hemiI: 0.18, exposure: 1.15, disc: 0.4, halo: 0.02, stars: 1, glow: 1, cloud: '#3a4460', lights: 1.5 },
  };
  const setTime = (name) => {
    const t = TIMES[name] || TIMES.day, u = sky.material.uniforms;
    u.top.value.set(t.top); u.mid.value.set(t.mid); u.bottom.value.set(t.bottom); u.sunCol.value.set(t.sunCol); u.disc.value = t.disc; u.halo.value = t.halo;
    sunDir.set(...t.sunDir).normalize(); u.sun.value.copy(sunDir);
    scene.fog.color.set(t.fog); scene.fog.near = t.near; scene.fog.far = t.far;
    sun.color.set(t.sunCol); sun.intensity = t.sunI;
    hemi.color.set(t.hemiSky); hemi.groundColor.set(t.hemiGnd); hemi.intensity = t.hemiI;
    stars.material.opacity = t.stars;
    windowMat.emissiveIntensity = t.glow;
    for (const c of clouds) c.material.color.set(t.cloud);
    edgeMat.color.setRGB(1, 0.95, 0.75).multiplyScalar(t.lights); blueMat.color.set('#3d6dff').multiplyScalar(t.lights * 1.2);
    world.time = name; world.exposure = t.exposure;
  };
  const world = { sun, sunDir, sky, setTime, time: 'day', exposure: 0.95 };
  setTime('day');
  return world;
}
