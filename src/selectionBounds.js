import * as THREE from "three";

// The render loop only needs to re-project the selection's world bounds each
// frame; it does not need to traverse every selected mesh every frame. This tiny
// cache keeps one Box3 and recomputes it only after an explicit invalidation.
export function createSelectionBounds({ getSelection = () => [] } = {}) {
  const box = new THREE.Box3();
  let dirty = true;

  return {
    invalidate() {
      dirty = true;
    },

    get() {
      if (dirty) {
        box.makeEmpty();
        getSelection().forEach((object) => {
          object.updateWorldMatrix(true, false);
          box.expandByObject(object);
        });
        dirty = false;
      }
      return box;
    },
  };
}
