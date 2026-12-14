// The "Save as" dialog only collects a name for a copy of the current panel.
// The editor owns the actual copy/save work through the injected onSave callback.
export function createSaveAsDialog({ onSave }) {
  const modal = document.getElementById('save-as-modal');
  const input = document.getElementById('save-as-name');
  const confirmBtn = document.getElementById('save-as-confirm');
  const cancelBtn = document.getElementById('save-as-cancel');
  const trigger = document.getElementById('save-as');

  function syncConfirm() {
    confirmBtn.disabled = input.value.trim() === '';
  }

  function open(defaultName) {
    input.value = defaultName || '';
    syncConfirm();
    modal.classList.add('show');
    // Select the suggestion so typing replaces it straight away.
    input.focus();
    input.select();
  }

  function close() {
    modal.classList.remove('show');
    trigger?.focus();
  }

  function submit() {
    const name = input.value.trim().replace(/\s+/g, ' ');
    if (!name) return;
    close();
    onSave(name);
  }

  confirmBtn.addEventListener('click', submit);
  cancelBtn.addEventListener('click', close);
  input.addEventListener('input', syncConfirm);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      submit();
    }
  });
  modal.addEventListener('click', (event) => {
    if (event.target === modal) close();
  });
  // Runs after Escape reaches the focused control, then keeps scene shortcuts
  // (deselect, tool keys…) from firing behind the dialog.
  modal.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') close();
    event.stopPropagation();
  });

  return { open, close };
}
