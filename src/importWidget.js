// The toolbar import widget: a hidden file input behind the Import button.
// The button's label rides the async import so slow files show feedback.
export function createImportWidget({ onImport }) {
  const importBtn = document.getElementById('import');
  const importInput = document.getElementById('import-file');
  importBtn?.addEventListener('click', () => importInput.click());
  importInput?.addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const label = importBtn ? importBtn.textContent : '';
    if (importBtn) {
      importBtn.disabled = true;
      importBtn.textContent = 'Importing...';
    }
    try {
      await onImport(file);
    } finally {
      if (importBtn) {
        importBtn.disabled = false;
        importBtn.textContent = label;
      }
    }
  });
}
