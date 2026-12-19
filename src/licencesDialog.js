// The consolidated third-party notices are bundled as raw text so this works
// under Electron's file:// loading without a network or filesystem request.
import notices from './thirdPartyNotices.txt?raw';

export function createLicencesDialog() {
  const modal = document.getElementById('licences-modal');
  const closeBtn = document.getElementById('licences-close');
  const doneBtn = document.getElementById('licences-done');
  const noticeText = document.getElementById('licences-text');
  if (noticeText) noticeText.textContent = notices;
  let opener = null;

  function open(trigger = document.activeElement) {
    if (!modal) return;
    opener = trigger instanceof HTMLElement ? trigger : document.getElementById('settings-btn');
    modal.classList.add('show');
    closeBtn?.focus();
  }

  function close() {
    if (!modal || !modal.classList.contains('show')) return;
    modal.classList.remove('show');
    if (opener && opener.isConnected) opener.focus();
    else document.getElementById('settings-btn')?.focus();
    opener = null;
  }

  closeBtn?.addEventListener('click', close);
  doneBtn?.addEventListener('click', close);
  modal?.addEventListener('click', (event) => {
    if (event.target === modal) close();
  });
  modal?.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') close();
    event.stopPropagation();
  });

  return { open, close };
}
