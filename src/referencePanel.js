// The reference-image widget: the upload button and the aspect / opacity /
// on-top / facing controls shown when a reference image is selected. sync()
// mirrors the app's refresh() into the widget's own DOM, hiding the shape-only
// rows while a placement draft or a reference image owns the inspector.
export function createReferencePanel({ onReferenceImage, onReferenceParam, refresh }) {
  const referenceControls = document.getElementById("reference-controls");
  const referenceImageBlock = document.getElementById("reference-image");
  const referenceUpload = document.getElementById("reference-upload");
  const referenceFile = document.getElementById("reference-file");
  const referenceHint = document.getElementById("reference-hint");
  const referenceAspect = document.getElementById("reference-aspect");
  const referenceOpacity = document.getElementById("reference-opacity");
  const referenceOpacityValue = document.getElementById("reference-opacity-value");
  const referenceOnTop = document.getElementById("reference-ontop");
  const referenceFacing = document.getElementById("reference-facing");
  const shapeOnlyRows = Array.from(document.querySelectorAll(".js-shape-only"));

  referenceUpload?.addEventListener("click", () => referenceFile.click());
  referenceFile?.addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file === undefined) return;
    const label = referenceUpload.textContent;
    referenceUpload.disabled = true;
    referenceUpload.textContent = "Loading...";
    referenceHint.classList.remove("error");
    referenceHint.textContent = "Reading image...";
    try {
      await onReferenceImage(file);
      referenceHint.textContent = "Image loaded - choose another to replace it";
      refresh();
    } catch (error) {
      referenceHint.textContent = error && error.message ? error.message : "Could not load that image.";
      referenceHint.classList.add("error");
    } finally {
      referenceUpload.disabled = false;
      referenceUpload.textContent = label;
    }
  });

  referenceAspect?.addEventListener("change", () => onReferenceParam({ aspect: referenceAspect.checked }, true));
  referenceOpacity?.addEventListener("input", () => {
    const value = Number(referenceOpacity.value);
    referenceOpacityValue.textContent = Math.round(value * 100) + "%";
    onReferenceParam({ opacity: value }, false);
  });
  referenceOpacity?.addEventListener("change", () => onReferenceParam({}, true));
  referenceOnTop?.addEventListener("change", () => onReferenceParam({ onTop: referenceOnTop.checked }, true));
  referenceFacing?.addEventListener("change", () => {
    onReferenceParam({ facing: referenceFacing.value }, true);
    refresh();
  });

  function sync({ hasDraft, primary }) {
    if (hasDraft) {
      if (referenceControls) referenceControls.hidden = true;
      if (referenceImageBlock) referenceImageBlock.hidden = true;
      shapeOnlyRows.forEach((row) => { row.hidden = true; });
      return;
    }
    const reference = Boolean(primary && primary.userData.referenceImage === true);
    if (referenceControls) referenceControls.hidden = reference === false;
    if (referenceImageBlock) referenceImageBlock.hidden = reference === false;
    shapeOnlyRows.forEach((row) => { row.hidden = reference; });
    if (reference) {
      const params = primary.userData.params || {};
      referenceAspect.checked = params.aspect !== false;
      const opacity = params.opacity ?? 0.85;
      referenceOpacity.value = String(opacity);
      referenceOpacityValue.textContent = Math.round(opacity * 100) + "%";
      referenceOnTop.checked = params.onTop === true;
      referenceFacing.value = params.facing || "top";
      referenceHint.textContent = params.image ? "Image loaded - choose another to replace it" : "PNG or JPG, up to 5 MB";
      referenceHint.classList.remove("error");
    }
  }

  return { sync };
}
