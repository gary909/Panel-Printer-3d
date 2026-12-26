import * as THREE from 'three';
import { SHAPE_DEFS } from './shapes.js';
import { booleanOperation, combineGroupToMesh, evaluateGeometries } from './booleans.js';

// Editor-level boolean flows: the toolbar combine / subtract / intersect
// action, the automatic hole subtraction during placement, and the
// parametric recipe that keeps a boolean result editable. The geometry maths
// itself lives in booleans.js. The setSelected seam below is a closure over
// interaction (created later); it is only invoked on user action, after
// initialization.
export function createBooleanTools({
  scene,
  state,
  hasMainPanelFlag,
  lockedSelection,
  objectBox,
  removeShape,
  commitHistory,
  commandBoolean,
  commandAutoSubtract,
  setSelected,
}) {
  // ---- parametric booleans ----------------------------------------------------
  // A boolean result remembers the two shapes it was made from, so their parameters
  // (bevel, size, segments…) stay editable instead of being baked away. Operand
  // transforms are stored relative to the result, so moving or rotating the result
  // carries them along. Anything that cannot be rebuilt from parameters alone
  // (groups, text, earlier booleans) falls back to the old baked 'combined' mesh.

  const BOOLEAN_OPERAND_KEYS = ['a', 'b'];

  // A rebuildable recipe for one operand, or null when its geometry can't be
  // regenerated from a shape type + params.
  function shapeRecipeOf(object, resultWorldInverse) {
    if (!object || !object.isMesh) return null;
    const type = object.userData.shapeType;
    if (type === 'text' || type === 'boolean') return null;
    if (!SHAPE_DEFS[type] || !object.userData.params) return null;
    object.updateMatrixWorld(true);
    const matrix = resultWorldInverse.clone().multiply(object.matrixWorld);
    return { shapeType: type, params: { ...object.userData.params }, matrix: matrix.toArray() };
  }

  function booleanParamsFor(aOrig, bOrig, result, op) {
    result.updateMatrixWorld(true);
    const worldInverse = result.matrixWorld.clone().invert();
    const a = shapeRecipeOf(aOrig, worldInverse);
    const b = shapeRecipeOf(bOrig, worldInverse);
    return a && b ? { op, a, b } : null;
  }

  // Deep copy of a params object, so an undo snapshot keeps its own values rather
  // than a live reference to a nested boolean recipe.
  function cloneParams(params) {
    if (!params) return null;
    if (!params.op) return { ...params };
    const copy = { op: params.op };
    BOOLEAN_OPERAND_KEYS.forEach((key) => {
      const entry = params[key];
      if (!entry) return;
      copy[key] = {
        shapeType: entry.shapeType,
        params: { ...entry.params },
        matrix: entry.matrix ? [...entry.matrix] : [],
      };
    });
    return copy;
  }

  // One operand's geometry, built in the result's local space. Factories may
  // bake CSG passes in the worker (rack panels), so the build is asynchronous.
  async function operandGeometry(entry) {
    const def = SHAPE_DEFS[entry.shapeType];
    if (!def) return null;
    const fresh = await def.factory({ ...entry.params });
    fresh.updateMatrix();
    const matrix = new THREE.Matrix4().fromArray(entry.matrix || []).multiply(fresh.matrix);
    const geometry = fresh.geometry.clone();
    geometry.applyMatrix4(matrix);
    fresh.geometry.dispose();
    fresh.material.dispose();
    return geometry;
  }

  // A geometry with no triangles (an empty intersection, or a subtract whose
  // cutter covers the base) would become an invisible mesh at the origin.
  function hasPositions(geometry) {
    const position = geometry?.attributes?.position;
    return Boolean(position && position.count > 0);
  }

  // Swap in a freshly evaluated geometry. The result's own transform is left alone:
  // operand matrices already carry their placement inside it. The evaluation
  // runs in the CSG worker, so this is asynchronous.
  async function rebuildBoolean(mesh, params) {
    if (!params || !params.op || !params.a || !params.b) return false;
    const geometryA = await operandGeometry(params.a);
    const geometryB = await operandGeometry(params.b);
    if (!geometryA || !geometryB) return false;

    const geometry = await evaluateGeometries(geometryA, geometryB, params.op);
    // New operand params can make the result empty (e.g. an intersection whose
    // operands no longer overlap): keep the previous geometry and params rather
    // than swapping in an invisible mesh.
    if (!hasPositions(geometry)) {
      geometry.dispose();
      return false;
    }

    mesh.geometry.dispose();
    mesh.geometry = geometry;
    mesh.userData.params = cloneParams(params);
    return true;
  }

  // ---- toolbar action -----------------------------------------------------------

  async function onBoolean(op) {
    if (lockedSelection()) return;
    if (state.selected.length !== 2) return;
    const [aOrig, bOrig] = state.selected;
    // Refuse an empty result (non-overlapping intersect, subtract fully covered):
    // the operands stay untouched instead of both vanishing into a 0-triangle
    // "object". Automatic hole subtraction handles its own empty case.
    const result = await runBoolean(aOrig, bOrig, op, { requireNonEmpty: true });
    if (!result) return;
    setSelected([result]);
    commitHistory(commandBoolean(aOrig, bOrig, result));
  }

  // ---- the shared builder --------------------------------------------------------

  // Build one boolean result from two operand objects and swap them out of the
  // scene/state. Returns the result mesh, or null when the operands cannot form
  // a solid (reference image, empty group, empty result). History/selection/save
  // bookkeeping stays with the caller. The evaluation runs in the CSG worker.
  async function runBoolean(aOrig, bOrig, op, { requireNonEmpty = false } = {}) {
    if (!aOrig || !bOrig) return null;
    if (aOrig.userData.referenceImage || bOrig.userData.referenceImage) return null;
    const carriesMainPanel = hasMainPanelFlag(aOrig) || hasMainPanelFlag(bOrig);

    let a = aOrig;
    let b = bOrig;
    if (!a.isMesh) a = await combineGroupToMesh(a);
    if (!b.isMesh) b = await combineGroupToMesh(b);
    if (!a || !b) return null;

    const disposeTemp = () => {
      if (a !== aOrig) {
        a.geometry.dispose();
        a.material.dispose();
      }
      if (b !== bOrig) {
        b.geometry.dispose();
        b.material.dispose();
      }
    };

    const result = await booleanOperation(a, b, op);
    if (requireNonEmpty && !hasPositions(result.geometry)) {
      result.geometry.dispose();
      result.material.dispose();
      disposeTemp();
      return null;
    }

    // Keep both operands' recipes while they are still plain editable shapes, so
    // their parameters stay live in the inspector.
    const recipe = booleanParamsFor(aOrig, bOrig, result, op);
    if (recipe) {
      result.userData.shapeType = 'boolean';
      result.userData.params = recipe;
    }
    // The boolean replaces its operands, so the main panel flag carries over.
    if (carriesMainPanel) result.userData.mainPanel = true;

    disposeTemp();
    removeShape(aOrig);
    removeShape(bOrig);
    scene.add(result);
    state.shapes.push(result);
    return result;
  }

  // ---- automatic hole subtraction --------------------------------------------------

  // Auto-subtraction target for a hole: the top-level main panel, when the
  // positioned cutter's world bounds overlap it.
  function autoHoleTarget(cutter) {
    const target = state.shapes.find((object) => hasMainPanelFlag(object));
    if (!target) return null;
    if (target.userData?.locked === true || target.userData?.referenceImage === true) return null;
    cutter.updateMatrixWorld(true);
    const cutterBox = new THREE.Box3().setFromObject(cutter);
    if (cutterBox.isEmpty()) return null;
    const targetBox = objectBox(target);
    if (targetBox.isEmpty() || !targetBox.intersectsBox(cutterBox)) return null;
    return target;
  }

  // Subtract a freshly placed hole cutter from its target and consume both into
  // the cut result. Returns false if the cut could not be made (empty result), so
  // the caller can fall back to placing a normal cutter.
  async function autoSubtractShape(target, cutter) {
    const result = await runBoolean(target, cutter, 'subtract', { requireNonEmpty: true });
    if (!result) return false;
    setSelected([result]);
    commitHistory(commandAutoSubtract(target, result));
    return true;
  }

  return { onBoolean, autoHoleTarget, autoSubtractShape, rebuildBoolean, cloneParams };
}
