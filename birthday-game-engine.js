/**
 * ============================================================
 * BIRTHDAY INTERACTIVE ENGINE — STATE 1 & STATE 2
 * ============================================================
 * Stack: Three.js r165 (importmap), GSAP 3.x (CDN)
 * Architecture: Module pattern, mobile-first, Termux-optimized
 * Theme: Midnight Cyberpunk / Premium Luxury
 * ============================================================
 */

import * as THREE from 'three';

// ─────────────────────────────────────────────────────────────
// CONSTANTS & CONFIG
// ─────────────────────────────────────────────────────────────

const CONFIG = {
  GAME: {
    TARGET_POPS:     5,          // Number of orbs to pop to unlock (easy mode)
    ORBS_COUNT:      12,         // Total floating orbs in scene
    PARTICLE_COUNT:  180,        // Particles per explosion burst
    PARTICLE_LIFE:   1.2,        // Seconds a burst lives
  },
  CAMERA: {
    INITIAL_Z:       22,
    FLYTHROUGH_Z:   -30,         // Where camera ends up after transition
    FLYTHROUGH_DUR:  2.6,        // GSAP tween duration (seconds)
  },
  COLORS: {
    BG:         0x4a0f2e,        // Deep pink background
    PINK:       0xff8fc7,
    PINK_EMISS: 0xf9427e,
    LAVENDER:   0xffc1e0,
    LAV_EMISS:  0xe0559a,
    STAR:       0xfff0f6,
    PARTICLE_A: 0xff8fc7,
    PARTICLE_B: 0xffc1e0,
    PARTICLE_C: 0xffffff,
  },
};

// ─────────────────────────────────────────────────────────────
// STATE MACHINE
// ─────────────────────────────────────────────────────────────

const State = {
  GAME:       'GAME',
  TRANSITION: 'TRANSITION',
  REVEAL:     'REVEAL',
};

let currentState = State.GAME;
let poppedCount  = 0;

// ─────────────────────────────────────────────────────────────
// THREE.JS CORE SETUP
// ─────────────────────────────────────────────────────────────

const canvas   = document.getElementById('bg-canvas');
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias:   true,
  alpha:       false,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2)); // Cap at 2× for perf
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping      = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;

const scene  = new THREE.Scene();
scene.background = new THREE.Color(CONFIG.COLORS.BG);
scene.fog        = new THREE.FogExp2(0x3a0c22, 0.018); // Warm pink haze for depth

const camera = new THREE.PerspectiveCamera(
  60,
  window.innerWidth / window.innerHeight,
  0.1,
  200
);
camera.position.set(0, 0, CONFIG.CAMERA.INITIAL_Z);

// ─────────────────────────────────────────────────────────────
// LIGHTING — Cinematic 3-point rig
// ─────────────────────────────────────────────────────────────

const ambientLight = new THREE.AmbientLight(0x3d0f27, 1.0); // Warm pink ambient
scene.add(ambientLight);

const keyLight = new THREE.PointLight(0xff6fae, 90, 60);   // Rose pink key
keyLight.position.set(8, 10, 10);
scene.add(keyLight);

const fillLight = new THREE.PointLight(0xffb0d8, 50, 50);  // Soft pink fill
fillLight.position.set(-10, -6, 8);
scene.add(fillLight);

const rimLight = new THREE.PointLight(0xff9ecb, 25, 40);   // Pink rim for depth
rimLight.position.set(0, 0, -10);
scene.add(rimLight);

// ─────────────────────────────────────────────────────────────
// STAR FIELD — Ambient depth layer
// ─────────────────────────────────────────────────────────────

function buildStarField() {
  const count   = 2200;
  const geo     = new THREE.BufferGeometry();
  const pos     = new Float32Array(count * 3);
  const sizes   = new Float32Array(count);
  const alphas  = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    pos[i * 3]     = (Math.random() - 0.5) * 160;
    pos[i * 3 + 1] = (Math.random() - 0.5) * 160;
    pos[i * 3 + 2] = (Math.random() - 0.5) * 160;
    sizes[i]  = Math.random() * 1.4 + 0.3;
    alphas[i] = Math.random() * 0.7 + 0.3;
  }

  geo.setAttribute('position',  new THREE.BufferAttribute(pos,    3));
  geo.setAttribute('size',      new THREE.BufferAttribute(sizes,  1));
  geo.setAttribute('alpha',     new THREE.BufferAttribute(alphas, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: `
      attribute float size;
      attribute float alpha;
      varying float vAlpha;
      uniform float uTime;
      void main() {
        vAlpha = alpha;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = size * (280.0 / -mv.z);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        if (d > 0.5) discard;
        float edge = 1.0 - smoothstep(0.2, 0.5, d);
        gl_FragColor = vec4(1.0, 0.97, 0.93, vAlpha * edge);
      }
    `,
    transparent: true,
    depthWrite:  false,
    blending:    THREE.AdditiveBlending,
  });

  const stars = new THREE.Points(geo, mat);
  scene.add(stars);
  return { stars, mat };
}

const { stars: starField, mat: starMat } = buildStarField();

// ─────────────────────────────────────────────────────────────
// INTERACTIVE ORBS — State 1 game objects
// ─────────────────────────────────────────────────────────────

const orbGroup    = new THREE.Group();
const orbMeshes   = [];
const orbVelocities = [];

scene.add(orbGroup);

function createOrb(index) {
  const isRose    = index % 3 === 0;
  const isSmall   = index % 4 === 0;
  const radius    = isSmall ? 0.7 : (0.9 + Math.random() * 0.5);

  // Alternate between icosahedron (premium feel) and sphere
  const geo = index % 2 === 0
    ? new THREE.IcosahedronGeometry(radius, 4)
    : new THREE.SphereGeometry(radius, 32, 32);

  const mat = new THREE.MeshPhysicalMaterial({
    color:            isRose ? CONFIG.COLORS.LAVENDER : CONFIG.COLORS.PINK,
    emissive:         isRose ? CONFIG.COLORS.LAV_EMISS : CONFIG.COLORS.PINK_EMISS,
    emissiveIntensity: 0.22,
    metalness:        0.15,
    roughness:        0.08,
    transmission:     0.72,         // Glass-like transmission
    thickness:        1.4,
    ior:              1.5,
    clearcoat:        1.0,
    clearcoatRoughness: 0.05,
    transparent:      true,
    opacity:          0.88,
  });

  const mesh = new THREE.Mesh(geo, mat);

  // Scatter in a loose sphere volume, keep away from center
  let x, y, z;
  do {
    x = (Math.random() - 0.5) * 18;
    y = (Math.random() - 0.5) * 10;
    z = (Math.random() - 0.5) * 8;
  } while (Math.sqrt(x*x + y*y) < 2.5);

  mesh.position.set(x, y, z);
  mesh.rotation.set(
    Math.random() * Math.PI,
    Math.random() * Math.PI,
    Math.random() * Math.PI
  );

  // Store metadata on mesh for raycasting handler
  mesh.userData = {
    id:       index,
    alive:    true,
    baseY:    y,
    floatAmp: 0.3 + Math.random() * 0.4,
    floatSpd: 0.4 + Math.random() * 0.6,
    floatOff: Math.random() * Math.PI * 2,
    rotSpd:   new THREE.Vector3(
      (Math.random() - 0.5) * 0.008,
      (Math.random() - 0.5) * 0.012,
      (Math.random() - 0.5) * 0.006,
    ),
  };

  orbGroup.add(mesh);
  orbMeshes.push(mesh);
  orbVelocities.push(new THREE.Vector3(
    (Math.random() - 0.5) * 0.004,
    (Math.random() - 0.5) * 0.003,
    0
  ));
}

for (let i = 0; i < CONFIG.GAME.ORBS_COUNT; i++) createOrb(i);

// ─────────────────────────────────────────────────────────────
// PARTICLE BURST SYSTEM — Per-pop explosion
// ─────────────────────────────────────────────────────────────

const activeBursts = [];  // Array of live burst objects

function spawnBurst(position) {
  const count = CONFIG.GAME.PARTICLE_COUNT;
  const geo   = new THREE.BufferGeometry();

  const pos      = new Float32Array(count * 3);
  const vel      = new Float32Array(count * 3);   // custom attribute for shader
  const colors   = new Float32Array(count * 3);
  const sizes    = new Float32Array(count);

  const palette = [
    new THREE.Color(CONFIG.COLORS.PARTICLE_A),
    new THREE.Color(CONFIG.COLORS.PARTICLE_B),
    new THREE.Color(CONFIG.COLORS.PARTICLE_C),
  ];

  for (let i = 0; i < count; i++) {
    // All start at pop origin
    pos[i * 3]     = position.x;
    pos[i * 3 + 1] = position.y;
    pos[i * 3 + 2] = position.z;

    // Randomise velocity in sphere
    const theta  = Math.random() * Math.PI * 2;
    const phi    = Math.acos(2 * Math.random() - 1);
    const speed  = 0.04 + Math.random() * 0.12;
    vel[i * 3]     = Math.sin(phi) * Math.cos(theta) * speed;
    vel[i * 3 + 1] = Math.sin(phi) * Math.sin(theta) * speed;
    vel[i * 3 + 2] = Math.cos(phi) * speed;

    const c = palette[Math.floor(Math.random() * palette.length)];
    colors[i * 3]     = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;

    sizes[i] = Math.random() * 3.5 + 1.2;
  }

  geo.setAttribute('position', new THREE.BufferAttribute(pos,    3));
  geo.setAttribute('vel',      new THREE.BufferAttribute(vel,    3));
  geo.setAttribute('color',    new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('size',     new THREE.BufferAttribute(sizes,  1));

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uProgress: { value: 0.0 },  // 0 → 1 over PARTICLE_LIFE seconds
    },
    vertexShader: `
      attribute vec3 vel;
      attribute float size;
      attribute vec3 color;
      uniform float uProgress;
      varying vec3  vColor;
      varying float vAlpha;

      void main() {
        vColor = color;
        // Ease-out movement: fast start, decelerate
        float t   = uProgress;
        float ease = 1.0 - pow(1.0 - t, 3.0);
        vec3 p    = position + vel * ease * 14.0;

        // Gravity droop
        p.y -= 2.8 * t * t;

        // Fade: quick in, slow fade out
        vAlpha = (1.0 - smoothstep(0.5, 1.0, t)) * smoothstep(0.0, 0.08, t);

        vec4 mv  = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = size * (300.0 / -mv.z) * (1.0 - t * 0.6);
        gl_Position  = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      varying vec3  vColor;
      varying float vAlpha;
      void main() {
        float d    = length(gl_PointCoord - vec2(0.5));
        if (d > 0.5) discard;
        float core = 1.0 - smoothstep(0.0, 0.35, d);
        float ring = 1.0 - smoothstep(0.35, 0.5, d);
        float mask = core * 1.4 + ring * 0.4;
        gl_FragColor = vec4(vColor * mask, vAlpha * mask);
      }
    `,
    transparent: true,
    depthWrite:  false,
    blending:    THREE.AdditiveBlending,
    vertexColors: false,
  });

  const points = new THREE.Points(geo, mat);
  scene.add(points);

  const burst = {
    points,
    mat,
    progress: 0,
    life:     CONFIG.GAME.PARTICLE_LIFE,
    done:     false,
  };

  activeBursts.push(burst);
  return burst;
}

function updateBursts(delta) {
  for (let i = activeBursts.length - 1; i >= 0; i--) {
    const b = activeBursts[i];
    b.progress += delta / b.life;
    b.mat.uniforms.uProgress.value = Math.min(b.progress, 1.0);

    if (b.progress >= 1.0) {
      scene.remove(b.points);
      b.points.geometry.dispose();
      b.mat.dispose();
      activeBursts.splice(i, 1);
    }
  }
}

// ─────────────────────────────────────────────────────────────
// RAYCASTING — Unified pointer/touch handler
// ─────────────────────────────────────────────────────────────

const raycaster = new THREE.Raycaster();
raycaster.params.Points.threshold = 0.1;

const pointer  = new THREE.Vector2();

/**
 * Normalise any pointer/touch event into NDC [-1, +1] space.
 * Handles both mouse and multi-touch (uses first touch).
 */
function getNDC(event) {
  let clientX, clientY;

  if (event.touches && event.touches.length > 0) {
    clientX = event.touches[0].clientX;
    clientY = event.touches[0].clientY;
  } else if (event.changedTouches && event.changedTouches.length > 0) {
    // touchend provides changedTouches, not touches
    clientX = event.changedTouches[0].clientX;
    clientY = event.changedTouches[0].clientY;
  } else {
    clientX = event.clientX;
    clientY = event.clientY;
  }

  return new THREE.Vector2(
    (clientX  / window.innerWidth)  * 2 - 1,
    -(clientY / window.innerHeight) * 2 + 1,
  );
}

/**
 * Core interaction handler — called on tap/click during State.GAME only.
 * Fires raycaster against live orb meshes, triggers pop on hit.
 */
function handleInteraction(event) {
  if (currentState !== State.GAME) return;

  // Prevent scroll / default touch behavior
  event.preventDefault();

  const ndc = getNDC(event);
  raycaster.setFromCamera(ndc, camera);

  // Only cast against alive orbs for efficiency
  const liveOrbs = orbMeshes.filter(m => m.userData.alive);
  const hits     = raycaster.intersectObjects(liveOrbs, false);

  if (hits.length > 0) {
    const hit  = hits[0];
    const mesh = hit.object;
    if (mesh.userData.alive) {
      popOrb(mesh, hit.point);
    }
  }
}

// Attach both touch and mouse for Termux/desktop parity
canvas.addEventListener('touchend',  handleInteraction, { passive: false });
canvas.addEventListener('click',     handleInteraction);

// ─────────────────────────────────────────────────────────────
// POP LOGIC — Orb destruction + score + transition trigger
// ─────────────────────────────────────────────────────────────

// DOM refs (IDs assumed from HTML scaffold)
const uiCard       = document.getElementById('ui-card');       // Intro overlay card
const scoreDisplay = document.getElementById('score-display'); // "3 / 7" counter
const progressBar  = document.getElementById('progress-bar');  // Fill bar (0–100%)
const hintText     = document.getElementById('hint-text');     // "Tap the orbs" prompt

function popOrb(mesh, hitPoint) {
  mesh.userData.alive = false;
  poppedCount++;

  // 1. Particle explosion at exact 3D hit coordinates
  spawnBurst(hitPoint || mesh.position);

  // 2. Orb vanish — micro GSAP scale-down then remove from scene
  gsap.to(mesh.scale, {
    x: 0, y: 0, z: 0,
    duration: 0.28,
    ease: 'back.in(2)',
    onComplete: () => {
      orbGroup.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
    },
  });

  // 3. Brief emissive flash on nearby alive orbs (premium ripple feel)
  orbMeshes
    .filter(m => m.userData.alive && m !== mesh)
    .forEach(m => {
      const dist = m.position.distanceTo(mesh.position);
      if (dist < 7) {
        const origInt = m.material.emissiveIntensity;
        gsap.to(m.material, {
          emissiveIntensity: 0.6,
          duration: 0.15,
          yoyo: true,
          repeat: 1,
          ease: 'power2.inOut',
          onComplete: () => { m.material.emissiveIntensity = origInt; },
        });
      }
    });

  // 4. Update UI score
  updateScoreUI();

  // 5. Check win condition
  if (poppedCount >= CONFIG.GAME.TARGET_POPS) {
    scheduleTransition();
  }
}

function updateScoreUI() {
  // Fill heart slots — the HTML has 7 .heart-slot elements
  if (typeof window.__fillHeart === 'function') {
    window.__fillHeart(poppedCount);
  }
}

// ─────────────────────────────────────────────────────────────
// STATE 2 — GSAP TRANSITION TIMELINE
// ─────────────────────────────────────────────────────────────

function scheduleTransition() {
  if (currentState !== State.GAME) return;
  currentState = State.TRANSITION;

  // Small delay — let last burst breathe
  gsap.delayedCall(0.5, runTransition);
}

/**
 * GSAP master timeline for the State 1 → State 2 → State 3 hand-off.
 *
 * Sequence:
 *   0.0s  UI card fades out
 *   0.3s  Hint text disappears
 *   0.5s  Score UI fades
 *   0.6s  Camera begins dramatic flythrough
 *   1.4s  Stars accelerate (streak effect via fog density)
 *   2.2s  Scene fades to black
 *   2.6s  onComplete fires → triggers State 3 reveal callback
 */
function runTransition() {
  const tl = gsap.timeline({
    onComplete: () => {
      currentState = State.REVEAL;
      onRevealReady();
    },
  });

  // ── PHASE 1: Dismiss UI overlays ──────────────────────────

  if (uiCard) {
    tl.to(uiCard, {
      opacity:   0,
      y:        -40,
      scale:     0.94,
      duration:  0.7,
      ease:      'power3.inOut',
    }, 0);
  }

  if (hintText) {
    tl.to(hintText, {
      opacity:  0,
      duration: 0.35,
      ease:     'power2.out',
    }, 0.1);
  }

  if (scoreDisplay) {
    tl.to(scoreDisplay.parentElement || scoreDisplay, {
      opacity:  0,
      y:        20,
      duration: 0.4,
      ease:     'power2.in',
    }, 0.3);
  }

  // ── PHASE 2: Three.js camera flythrough ───────────────────

  /**
   * Camera Z animates from INITIAL_Z (22) toward FLYTHROUGH_Z (-30),
   * creating a forward warp-speed dive through the star field.
   * X/Y drift gives a subtle drift — cinematic, not mechanical.
   */
  tl.to(camera.position, {
    z:        CONFIG.CAMERA.FLYTHROUGH_Z,
    y:        camera.position.y + 1.5,
    duration: CONFIG.CAMERA.FLYTHROUGH_DUR,
    ease:     'power2.inOut',
    onUpdate: () => {
      // Continuously look slightly forward during fly
      camera.lookAt(0, 0, camera.position.z - 30);
    },
  }, 0.55);

  // Compress fog for warp-speed star-streak illusion
  tl.to(scene.fog, {
    density:  0.065,
    duration: 1.8,
    ease:     'power3.in',
  }, 0.8);

  // Slight FOV expansion — tension / acceleration feel
  tl.to(camera, {
    fov:      80,
    duration: 2.0,
    ease:     'power2.in',
    onUpdate: () => camera.updateProjectionMatrix(),
  }, 0.55);

  // Subtly spin the orb group as it recedes
  tl.to(orbGroup.rotation, {
    y: orbGroup.rotation.y + Math.PI * 0.4,
    duration: 2.2,
    ease: 'power1.inOut',
  }, 0.5);

  // ── PHASE 3: Fade to black ─────────────────────────────────

  /**
   * We animate a full-screen overlay div to opacity 1.
   * This is cheaper and more reliable than renderer clear color tweening.
   * The div should be: position fixed, inset 0, bg black, opacity 0, pointer-events none
   */
  const veil = document.getElementById('transition-veil');
  if (veil) {
    tl.to(veil, {
      opacity:  1,
      duration: 0.8,
      ease:     'power2.inOut',
    }, CONFIG.CAMERA.FLYTHROUGH_DUR - 0.4);
  }

  return tl;
}

// ─────────────────────────────────────────────────────────────
// REVEAL CALLBACK — Hand-off to State 3
// ─────────────────────────────────────────────────────────────

/**
 * Called by the transition timeline's onComplete.
 * Dispatches a custom DOM event so the State 3 module can
 * mount the gallery and audio player independently.
 *
 * State 3 listens for: document.addEventListener('birthday:reveal', handler)
 */
function onRevealReady() {
  // Reset camera position for the gallery scene
  // (State 3 will animate this further)
  camera.position.set(0, 0, 12);
  camera.fov = 60;
  camera.updateProjectionMatrix();

  // Reset fog for reveal scene
  scene.fog.density = 0.012;

  // Remove all remaining orbs from memory
  orbMeshes.forEach(m => {
    if (m.parent) {
      orbGroup.remove(m);
      m.geometry.dispose();
      m.material.dispose();
    }
  });
  orbMeshes.length = 0;

  // Fire custom event — State 3 handler picks up from here
  document.dispatchEvent(new CustomEvent('birthday:reveal', {
    detail: { scene, camera, renderer },
  }));
}

// ─────────────────────────────────────────────────────────────
// ANIMATION LOOP — Unified RAF with delta timing
// ─────────────────────────────────────────────────────────────

const clock     = new THREE.Clock();
let   frameTime = 0;

// Ambient camera drift — subtle parallax feel during game
const cameraDrift = { x: 0, y: 0 };

window.addEventListener('deviceorientation', (e) => {
  if (currentState !== State.GAME) return;
  cameraDrift.x = (e.gamma || 0) * 0.008;   // left/right tilt
  cameraDrift.y = (e.beta  || 0) * 0.004;   // forward/back tilt
}, { passive: true });

window.addEventListener('mousemove', (e) => {
  if (currentState !== State.GAME) return;
  cameraDrift.x = ((e.clientX / window.innerWidth)  - 0.5) * 0.6;
  cameraDrift.y = ((e.clientY / window.innerHeight) - 0.5) * -0.4;
}, { passive: true });

function tick() {
  requestAnimationFrame(tick);

  const delta = clock.getDelta();
  frameTime   = clock.elapsedTime;

  // ── Star shader time uniform
  starMat.uniforms.uTime.value = frameTime;

  if (currentState === State.GAME) {
    // ── Orb floating animation
    orbMeshes.forEach((mesh, i) => {
      if (!mesh.userData.alive) return;
      const ud = mesh.userData;
      mesh.position.y = ud.baseY +
        Math.sin(frameTime * ud.floatSpd + ud.floatOff) * ud.floatAmp;

      mesh.rotation.x += ud.rotSpd.x;
      mesh.rotation.y += ud.rotSpd.y;
      mesh.rotation.z += ud.rotSpd.z;

      // Drift slowly
      mesh.position.x += orbVelocities[i].x;
      mesh.position.z += orbVelocities[i].z;

      // Soft boundary bounce
      if (Math.abs(mesh.position.x) > 9.5) orbVelocities[i].x *= -1;
    });

    // ── Gentle camera parallax (lerped for smoothness)
    camera.position.x += (cameraDrift.x - camera.position.x) * 0.04;
    camera.position.y += (cameraDrift.y - camera.position.y) * 0.04;
    camera.lookAt(0, 0, 0);

    // ── Light drift — slow breathing, premium feel
    keyLight.position.x  =  8 + Math.sin(frameTime * 0.5) * 3;
    keyLight.position.y  = 10 + Math.cos(frameTime * 0.4) * 2;
    fillLight.position.x = -10 + Math.cos(frameTime * 0.3) * 2;
    // Subtle color shift within the pink family — rose ↔ blush
    const shift = (Math.sin(frameTime * 0.25) + 1) * 0.5;
    fillLight.color.setRGB(1.0, 0.55 + shift * 0.15, 0.75 + shift * 0.1);

    // ── Update particle bursts
    updateBursts(delta);
  }

  if (currentState === State.TRANSITION) {
    // Bursts may still be alive during transition
    updateBursts(delta);
    // Slow star rotation for warp feel
    starField.rotation.z += delta * 0.08;
  }

  renderer.render(scene, camera);
}

// ─────────────────────────────────────────────────────────────
// RESIZE HANDLER
// ─────────────────────────────────────────────────────────────

function onResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
}

window.addEventListener('resize', onResize);

// ─────────────────────────────────────────────────────────────
// BOOT
// ─────────────────────────────────────────────────────────────

tick();

// Expose for State 3 module integration
export { scene, camera, renderer, State, currentState };
