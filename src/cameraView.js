import * as THREE from "three";
import { createViewCube } from "./viewcube.js";
import { HOME_CAMERA_POSITION, HOME_TARGET } from "./scene.js";

// Owns the editor camera and every view transition: smooth tweens, zoom/reset,
// perspective ⇄ orthographic switching, view-cube faces and the panel plan view.
// `view` is shared with main.js because the renderer, picking and overlays read
// the active camera every frame.
export function createCameraView({
  initialCamera,
  container,
  controls,
  transformControls,
  setCamera,
  getObjectBox,
  onProjectionChange,
}) {
  const perspectiveCamera = initialCamera;
  const view = {
    camera: initialCamera,
    perspectiveCamera,
    orthoCamera: null,
    isOrtho: false,
  };
  const homeView = { position: HOME_CAMERA_POSITION.clone(), target: HOME_TARGET.clone() };
  let homeApplied = false;
  let viewTween = null;

  function flyTo(pos, tgt, ms = 380, zoom = null, done = null) {
    viewTween = {
      p0: view.camera.position.clone(),
      t0: controls.target.clone(),
      p1: pos.clone(),
      t1: tgt.clone(),
      s: performance.now(),
      ms,
      z0: view.camera.zoom,
      z1: zoom === null ? view.camera.zoom : zoom,
      done,
    };
  }

  function updateViewTween(now) {
    if (!viewTween) return;
    const v = viewTween;
    const k = Math.min(1, (now - v.s) / v.ms);
    const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    view.camera.position.lerpVectors(v.p0, v.p1, e);
    controls.target.lerpVectors(v.t0, v.t1, e);
    if (v.z0 !== v.z1) {
      view.camera.zoom = v.z0 + (v.z1 - v.z0) * e;
      view.camera.updateProjectionMatrix();
    }
    if (k >= 1) {
      viewTween = null;
      if (v.done) v.done();
    }
  }

  controls.addEventListener("start", () => { viewTween = null; });

  // Zoom in / out buttons (top of the toolbar). factor < 1 moves the camera closer.
  function zoomView(factor) {
    if (view.camera.isOrthographicCamera) {
      const z = Math.max(0.05, Math.min(50, view.camera.zoom / factor));
      flyTo(view.camera.position, controls.target, 200, z);
      return;
    }
    const offset = view.camera.position.clone().sub(controls.target);
    const dist = offset.length() * factor;
    offset.setLength(Math.max(controls.minDistance, Math.min(controls.maxDistance, dist)));
    flyTo(controls.target.clone().add(offset), controls.target, 200);
  }

  document.getElementById('zoom-in').addEventListener('click', () => zoomView(0.85));
  document.getElementById('zoom-out').addEventListener('click', () => zoomView(1 / 0.85));

  function computeHomeView(s) {
    const max = Math.max(s.gridWidth, s.gridLength);
    const fov = THREE.MathUtils.degToRad(perspectiveCamera.fov);
    const distance = (max * 0.5 / Math.tan(fov / 2)) * 1.1;
    const dir = HOME_CAMERA_POSITION.clone().sub(HOME_TARGET).normalize();
    homeView.target.set(0, max * 0.02, 0);
    homeView.position.copy(homeView.target).addScaledVector(dir, distance);
  }

  function resetView() {
    if (view.camera.isOrthographicCamera) {
      const d = homeView.position.distanceTo(homeView.target);
      const desired = 2 * Math.tan(THREE.MathUtils.degToRad(perspectiveCamera.fov) / 2) * d;
      const z = (view.orthoCamera.top - view.orthoCamera.bottom) / desired;
      flyTo(homeView.position, homeView.target, 380, z);
    } else {
      flyTo(homeView.position, homeView.target);
    }
  }

  document.getElementById('home-view').addEventListener('click', resetView);

  const projBtn = document.getElementById("projection-view");

  function setActiveCamera(cam) {
    view.camera = cam;
    controls.object = cam;
    transformControls.camera = cam;
    setCamera?.(cam);
    cam.updateProjectionMatrix();
    controls.update();
  }

  function updateProjectionButton() {
    if (!projBtn) return;
    projBtn.textContent = view.isOrtho ? "2D" : "3D";
    projBtn.dataset.tip = view.isOrtho ? "Switch to perspective view" : "Switch to flat (orthographic) view";
    projBtn.classList.toggle("active", view.isOrtho);
    onProjectionChange?.();
  }

  function resetToHomePerspective() {
    viewTween = null;
    if (view.isOrtho) {
      view.isOrtho = false;
      setActiveCamera(perspectiveCamera);
    }
    perspectiveCamera.zoom = 1;
    perspectiveCamera.position.copy(homeView.position);
    controls.target.copy(homeView.target);
    perspectiveCamera.updateProjectionMatrix();
    controls.update();
    updateProjectionButton();
  }


  function toggleProjection() {
    viewTween = null;
    const target = controls.target.clone();
    const dir = view.camera.position.clone().sub(target);
    const dist = dir.length() || 1;
    dir.normalize();
    const aspect = container.clientWidth / container.clientHeight;
    if (!view.isOrtho) {
      const h = 2 * Math.tan(THREE.MathUtils.degToRad(perspectiveCamera.fov) / 2) * dist;
      view.orthoCamera = new THREE.OrthographicCamera((-h * aspect) / 2, (h * aspect) / 2, h / 2, -h / 2, perspectiveCamera.near, perspectiveCamera.far);
      view.orthoCamera.position.copy(target).addScaledVector(dir, dist);
      view.orthoCamera.zoom = 1;
      view.isOrtho = true;
      setActiveCamera(view.orthoCamera);
    } else {
      const hEff = (view.orthoCamera.top - view.orthoCamera.bottom) / view.orthoCamera.zoom;
      const d = (hEff / 2) / Math.tan(THREE.MathUtils.degToRad(perspectiveCamera.fov) / 2);
      perspectiveCamera.position.copy(target).addScaledVector(dir, d);
      view.isOrtho = false;
      setActiveCamera(perspectiveCamera);
    }
    controls.update();
    updateProjectionButton();
  }

  projBtn?.addEventListener("click", toggleProjection);

  function viewFromAxis(axis) {
    viewTween = null;
    const target = controls.target.clone();
    const dist = view.camera.position.distanceTo(target) || 10;
    if (!view.isOrtho) {
      const h = 2 * Math.tan(THREE.MathUtils.degToRad(perspectiveCamera.fov) / 2) * dist;
      const aspect = container.clientWidth / container.clientHeight;
      view.orthoCamera = new THREE.OrthographicCamera((-h * aspect) / 2, (h * aspect) / 2, h / 2, -h / 2, perspectiveCamera.near, perspectiveCamera.far);
      view.orthoCamera.zoom = 1;
      view.isOrtho = true;
      setActiveCamera(view.orthoCamera);
      updateProjectionButton();
    }
    const dir = new THREE.Vector3(axis[0], axis[1], axis[2]).normalize();
    const pos = target.clone().addScaledVector(dir, dist);
    flyTo(pos, target, 320, view.camera.zoom);
  }

  // Default panel view: flat top-down orthographic. The tiny +Z tilt matches the
  // nav cube's TOP face; OrbitControls cannot sit exactly on the pole.
  const PLAN_VIEW_DIR = new THREE.Vector3(0, 1, 0.02).normalize();
  const PLAN_VIEW_MS = 550;
  const PLAN_VIEW_PAD = 1.35;

  function planViewPose(box) {
    const centre = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const aspect = Math.max(0.01, container.clientWidth / container.clientHeight || 1);
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(perspectiveCamera.fov) / 2);
    const needH = Math.max(size.z * PLAN_VIEW_PAD, (size.x * PLAN_VIEW_PAD) / aspect);
    const distance = Math.max(needH / (2 * tanHalf), controls.minDistance);
    const target = centre.clone();
    const position = target.clone().addScaledVector(PLAN_VIEW_DIR, distance);
    return { target, position, needH };
  }

  // Hands the finished tilt over to the orthographic camera, matching the
  // perspective framing so the shift is invisible at top-down.
  function finishPlanView(pose) {
    const distance = Math.max(1e-3, view.camera.position.distanceTo(controls.target));
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(perspectiveCamera.fov) / 2);
    const height = Math.max(1e-3, 2 * tanHalf * distance);
    const aspect = Math.max(0.01, container.clientWidth / container.clientHeight || 1);
    view.orthoCamera = new THREE.OrthographicCamera((-height * aspect) / 2, (height * aspect) / 2, height / 2, -height / 2, perspectiveCamera.near, perspectiveCamera.far);
    view.orthoCamera.position.copy(view.camera.position);
    view.orthoCamera.zoom = Math.min(50, Math.max(0.05, height / pose.needH));
    view.isOrtho = true;
    setActiveCamera(view.orthoCamera);
    updateProjectionButton();
  }

  function enterPanelPlanView(panel) {
    if (!panel) return;
    const box = getObjectBox(panel);
    if (box.isEmpty()) return;
    const pose = planViewPose(box);
    viewTween = null;
    if (view.isOrtho) {
      const height = Math.max(1e-3, view.orthoCamera.top - view.orthoCamera.bottom);
      const zoom = Math.min(50, Math.max(0.05, height / pose.needH));
      flyTo(pose.position, pose.target, PLAN_VIEW_MS, zoom);
      return;
    }
    flyTo(pose.position, pose.target, PLAN_VIEW_MS, null, () => finishPlanView(pose));
  }

  const viewCube = createViewCube({
    mount: document.getElementById("viewcube"),
    getCamera: () => view.camera,
    controls,
    cancelTween: () => { viewTween = null; },
    onFaceView: viewFromAxis,
  });

  // Camera clipping and orbit limits scale with the work area; the first call
  // also puts the fresh editor into its calculated home pose.
  function applySettings(s) {
    const maxGrid = Math.max(s.gridWidth, s.gridLength);
    perspectiveCamera.far = Math.min(2000, Math.max(300, maxGrid * 8));
    perspectiveCamera.updateProjectionMatrix();
    if (view.orthoCamera) {
      view.orthoCamera.far = perspectiveCamera.far;
      view.orthoCamera.updateProjectionMatrix();
    }
    controls.minDistance = Math.max(1, maxGrid * 0.01);
    controls.maxDistance = Math.max(80, Math.hypot(s.gridWidth, s.gridLength) * 1.4);

    computeHomeView(s);
    if (homeApplied === false) {
      homeApplied = true;
      view.camera.position.copy(homeView.position);
      controls.target.copy(homeView.target);
      view.camera.lookAt(homeView.target);
      controls.update();
    }
  }

  return {
    view,
    viewCube,
    applySettings,
    updateViewTween,
    flyTo,
    zoomView,
    resetView,
    resetToHomePerspective,
    toggleProjection,
    enterPanelPlanView,
  };
}
