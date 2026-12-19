// The "Add text" dialog collects the label before the editor creates and places
// the text mesh. It replaces window.prompt(), which Electron does not support.
export function createTextDialog({ onSubmit }) {
  const modal = document.getElementById('text-add-modal');
  const input = document.getElementById('text-add-input');
  const flatInput = document.getElementById('text-add-flat');
  const confirmBtn = document.getElementById('text-add-confirm');
  const cancelBtn = document.getElementById('text-add-cancel');
  let submitting = false;
  let returnFocus = null;

  function syncConfirm() {
    confirmBtn.disabled = submitting || input.value.trim() === '';
  }

  function open(defaultText) {
    if (!modal) return;
    submitting = false;
    cancelBtn.disabled = false;
    if (flatInput) {
      flatInput.disabled = false;
      flatInput.checked = true;
    }
    input.value = defaultText || '';
    syncConfirm();
    returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    modal.classList.add('show');
    // Select the suggestion so typing replaces it straight away.
    input.focus();
    input.select();
  }

  function hide() {
    modal.classList.remove('show');
    const target = returnFocus;
    returnFocus = null;
    if (target && target.isConnected) target.focus();
  }

  function close() {
    if (submitting) return;
    hide();
  }

  async function submit() {
    if (submitting) return;
    const text = input.value.trim();
    if (!text) return;
    submitting = true;
    confirmBtn.disabled = true;
    cancelBtn.disabled = true;
    if (flatInput) flatInput.disabled = true;
    hide();
    const orientation = flatInput && !flatInput.checked ? 'upright' : 'flat';
    try {
      await onSubmit(text, { orientation });
    } catch (error) {
      console.error(error);
    } finally {
      submitting = false;
      cancelBtn.disabled = false;
      if (flatInput) flatInput.disabled = false;
      syncConfirm();
    }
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
