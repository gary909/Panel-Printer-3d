import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { LIGHTING_PRESETS, normalizeLightingSettings } from './lighting.js';

// Default ("home") view the camera resets to.
export const HOME_CAMERA_POSITION = new THREE.Vector3(9, 8, 13);
export const HOME_TARGET = new THREE.Vector3(0, 0.6, 0);

export function createRenderer(container) {
  // The stencil buffer masks the fresh-shape outline hull so only the ring
  // around the silhouette is drawn.
  const renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  // Light clear colour from the first frame; applySettings() replaces it.
  renderer.setClearColor(0xf6f7f9, 1);
  renderer.shadowMap.enabled = true;
  // three r187 removed PCFSoftShadowMap and falls back to PCFShadowMap itself;
  // ask for it directly so the renderer stops logging the deprecation warning.
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  container.appendChild(renderer.domElement);
  return renderer;
}

export function createScene() {
  const scene = new THREE.Scene();
  // Start on the loading-splash base; the saved work-area colour is applied
  // before the launcher fades away.
  scene.background = new THREE.Color(0xf6f7f9);
  scene.fog = new THREE.Fog(0xf6f7f9, 40, 140);
  return scene;
}

export function createCamera(container) {
  const camera = new THREE.PerspectiveCamera(
    50,
    container.clientWidth / container.clientHeight,
    0.5,
    2000
  );
  camera.position.copy(HOME_CAMERA_POSITION);
  camera.lookAt(HOME_TARGET);
  return camera;
}

export function createLights(scene) {
  const hemi = new THREE.HemisphereLight(0xffffff, 0x8a97a5, 1.0);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(12, 22, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 80;
  sun.shadow.camera.left = -40;
  sun.shadow.camera.right = 40;
  sun.shadow.camera.top = 40;
  sun.shadow.camera.bottom = -40;
  sun.shadow.bias = -0.0004;
  scene.add(sun);

  return { hemi, sun };
}

export function createGround(scene) {
  // Invisible plane that catches shadows.
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(400, 400),
    new THREE.ShadowMaterial({ opacity: 0.25 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  // A shadow catcher must not write depth or it can fight the grid above it,
  // and it has to draw after the grid so shadows visibly darken the grid lines
  // (on a black workplane the overlay only shows where something is already drawn).
  ground.material.depthWrite = false;
  ground.material.fog = false;
  ground.renderOrder = 2;
  scene.add(ground);

  // The work grid lines are rebuilt by grid.js whenever the units or the
  // work-area size change, so they keep exact real-world spacings.
  const gridGroup = new THREE.Group();
  scene.add(gridGroup);

  return { ground, gridGroup };
}

// Studio-style image-based lighting so standard materials get nice reflections.
export function applyEnvironment(renderer, scene) {
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
  } catch (error) {
    // Environment generation can fail on some GPUs; fall back to the plain lights
    // so shapes still render.
    console.warn('Environment lighting unavailable:', error);
  }
}


let studioScale = 0;

// Size the sun and its shadow camera from the work area so a 20 cm bed is fully
// lit without wasting shadow resolution on a small grid. The key-light angle is
// applied every time so direction changes work even when the grid size is unchanged.
function applyStudioScale(lights, width, length, directionDeg = 40) {
  const max = Math.max(width || 40, length || 40);
  const sun = lights.sun;
  const angle = THREE.MathUtils.degToRad(directionDeg);
  const radius = Math.hypot(max * 0.3, max * 0.25);
  sun.position.set(Math.cos(angle) * radius, max * 0.55, Math.sin(angle) * radius);
  if (Math.abs(studioScale - max) < 0.01) return;
  studioScale = max;
  const reach = Math.max(20, max * 0.7);
  sun.shadow.camera.left = -reach;
  sun.shadow.camera.right = reach;
  sun.shadow.camera.top = reach;
  sun.shadow.camera.bottom = -reach;
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = max * 3;
  sun.shadow.camera.updateProjectionMatrix();
  const size = max > 120 ? 4096 : 2048;
  // three's shadow.bias is in normalised depth-map units (not millimetres), so it
  // stays a small constant; the normal bias is in world units and tracks the texel size.
  const texel = (2 * reach) / size;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = texel * 1.5;
  if (sun.shadow.mapSize.x !== size) {
    sun.shadow.mapSize.set(size, size);
    if (sun.shadow.map) {
      sun.shadow.map.dispose();
      sun.shadow.map = null;
    }
  }
}
export function createControls(camera, domElement) {
  const controls = new OrbitControls(camera, domElement);
  controls.target.copy(HOME_TARGET);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 2;
  controls.maxDistance = 80;
  controls.maxPolarAngle = Math.PI / 2 - 0.03; // stay above the ground
  // Left mouse is reserved for selecting / dragging shapes.
  controls.mouseButtons = {
    LEFT: null,
    MIDDLE: THREE.MOUSE.PAN,
    RIGHT: THREE.MOUSE.ROTATE,
  };
  return controls;
}

export function createTransformControls(camera, domElement) {
  const transform = new TransformControls(camera, domElement);
  transform.setMode('translate');
  transform.setSize(0.9);
  transform.setTranslationSnap(1);
  transform.setRotationSnap(null); // free rotation by default; Shift snaps to 15deg
  transform.setScaleSnap(0.1);
  return transform;
}

export function handleResize(renderer, getCamera, container) {
  function onResize() {
    const w = container.clientWidth;
    const h = container.clientHeight;
    const cam = getCamera();
    if (cam.isOrthographicCamera) {
      const halfH = (cam.top - cam.bottom) / 2;
      cam.left = -halfH * (w / h);
      cam.right = halfH * (w / h);
    } else {
      cam.aspect = w / h;
    }
    cam.updateProjectionMatrix();
    renderer.setSize(w, h);
  }
  window.addEventListener('resize', onResize);
  return onResize;
}

// Apply the chosen lighting preset, brightness multiplier, key-light direction
// and background-aware shadow contrast.
export function applyLighting(lights, scene, ground, settings = {}) {
  const lighting = normalizeLightingSettings(settings);
  const preset = LIGHTING_PRESETS[lighting.lightingPreset] || LIGHTING_PRESETS.studio;
  const brightness = lighting.lightingBrightness;
  lights.hemi.intensity = preset.hemi * brightness;
  lights.sun.intensity = preset.sun * brightness;
  scene.environmentIntensity = preset.environment * brightness;
  applyShadowTint(ground, settings.background, preset.shadow);
  applyStudioScale(lights, settings.gridWidth, settings.gridLength, lighting.lightDirection);
}

// On a black workplane a black shadow is invisible, so dark backgrounds get a
// slightly lifted cool tint that still reads as a shadow, while light
// backgrounds keep the classic darkened shadow. `strength` scales the opacity
// from the active lighting preset.
function applyShadowTint(ground, background, strength = 1) {
  if (!ground || !ground.material) return;
  const bg = new THREE.Color(background || "#000000");
  const luma = 0.2126 * bg.r + 0.7152 * bg.g + 0.0722 * bg.b;
  const scale = Math.max(0, Number(strength) || 0);
  if (luma < 0.2) {
    ground.material.color.set(0x2f3b4a);
    ground.material.opacity = Math.min(0.9, 0.6 * scale);
  } else {
    ground.material.color.set(0x000000);
    ground.material.opacity = Math.min(0.75, 0.25 * scale);
  }
}
