import { ADD_TABS, ADD_ICONS } from './addCatalog.js';

// The "Add" panel widget: three category tabs above the list; only the
// selected category renders its items (catalogue in addCatalog.js). Owns its
// open/close animation state. The active-item highlight is toggled
// externally by the app's setPlacingButton, and re-derived from
// getAddActiveId whenever the list renders.
export function createAddPanel({ settings, onAdd, onToggleAutoSubtractHoles, onToggleAutoSubtractShapes, getAddActiveId }) {
  const shapesToggle = document.getElementById('shapes-toggle');
  const addPanel = document.getElementById('add-panel');
  const addTabs = document.getElementById('add-tabs');
  const addOptions = document.getElementById('add-options');
  const autoSubtractInput = document.getElementById('auto-subtract-holes');
  const autoSubtractHolesOption = document.getElementById('auto-subtract-holes-option');
  const autoSubtractShapesInput = document.getElementById('auto-subtract-shapes');
  const autoSubtractShapesOption = document.getElementById('auto-subtract-shapes-option');
  const addList = document.getElementById('add-list');
  let activeAddTab = ADD_TABS[0].id;
  addList?.addEventListener('animationend', (event) => {
    if (event.animationName === 'add-list-in') addList.classList.remove('switching');
  });
  if (autoSubtractInput) {
    autoSubtractInput.checked = settings.autoSubtractHoles !== false;
    autoSubtractInput.addEventListener('change', () => {
      onToggleAutoSubtractHoles?.(autoSubtractInput.checked);
    });
  }
  // Shapes default to placing solids; subtracting them from the main panel is
  // opt-in, unlike holes.
  if (autoSubtractShapesInput) {
    autoSubtractShapesInput.checked = settings.autoSubtractShapes === true;
    autoSubtractShapesInput.addEventListener('change', () => {
      onToggleAutoSubtractShapes?.(autoSubtractShapesInput.checked);
    });
  }

  function renderAddItem(item) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'shape';
    btn.dataset.addId = item.id;
    btn.dataset.tip = item.tip || `Add ${item.label.toLowerCase()}`;
    const isActive = typeof getAddActiveId === 'function' && getAddActiveId() === item.id;
    if (isActive) {
      btn.classList.add('active');
      btn.setAttribute('aria-pressed', 'true');
    }
    btn.innerHTML =
      `<svg class="shape-icon" viewBox="0 0 24 24" aria-hidden="true">${ADD_ICONS[item.icon] || ''}</svg>` +
      '<span class="shape-label"></span>';
    btn.querySelector('.shape-label').textContent = item.label;
    btn.addEventListener('click', () => onAdd(item.id));
    return btn;
  }

  function renderAddPanel({ animate = false } = {}) {
    if (!addTabs || !addList) return;
    const tab = ADD_TABS.find((entry) => entry.id === activeAddTab) || ADD_TABS[0];
    addTabs.querySelectorAll('button').forEach((btn) => {
      const selected = btn.dataset.tab === tab.id;
      btn.classList.toggle('active', selected);
      btn.setAttribute('aria-selected', String(selected));
    });
    // Each tab with an auto-subtract option shows only its own option strip.
    if (addOptions) addOptions.hidden = tab.id !== 'holes' && tab.id !== 'shapes';
    if (autoSubtractHolesOption) autoSubtractHolesOption.hidden = tab.id !== 'holes';
    if (autoSubtractShapesOption) autoSubtractShapesOption.hidden = tab.id !== 'shapes';
    addList.setAttribute('aria-labelledby', `add-tab-${tab.id}`);
    const nodes = [];
    let currentGroup = null;
    tab.items.forEach((item) => {
      const itemGroup = item.group || null;
      if (itemGroup !== currentGroup) {
        currentGroup = itemGroup;
        if (itemGroup) {
          const heading = document.createElement('div');
          heading.className = 'add-group-title';
          heading.textContent = itemGroup;
          nodes.push(heading);
        }
      }
      nodes.push(renderAddItem(item));
    });
    addList.replaceChildren(...nodes);
    if (animate) {
      // Replay the subtle enter animation on every tab switch.
      addList.classList.remove('switching');
      void addList.offsetWidth;
      addList.classList.add('switching');
    } else {
      // Opening the panel animates the panel itself, never a stale list switch.
      addList.classList.remove('switching');
    }
  }

  if (addTabs) {
    ADD_TABS.forEach((tab) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `add-tab-${tab.id}`;
      btn.dataset.tab = tab.id;
      btn.setAttribute('role', 'tab');
      btn.textContent = tab.label;
      btn.addEventListener('click', () => {
        if (activeAddTab === tab.id) return;
        activeAddTab = tab.id;
        renderAddPanel({ animate: true });
      });
      addTabs.appendChild(btn);
    });
  }
  renderAddPanel();

  let addPanelOpen = false;
  let addPanelCloseTimer = null;
  function finishAddPanelClose() {
    if (addPanelOpen || !addPanel.classList.contains('closing')) return;
    clearTimeout(addPanelCloseTimer);
    addPanelCloseTimer = null;
    addPanel.classList.remove('closing');
    addPanel.hidden = true;
  }

  if (shapesToggle && addPanel) {
    addPanel.addEventListener('animationend', (event) => {
      if (event.target === addPanel && (event.animationName === 'add-panel-out' || event.animationName === 'add-panel-fade-out')) finishAddPanelClose();
    });
    shapesToggle.addEventListener('click', () => {
      const willOpen = !addPanelOpen;
      addPanelOpen = willOpen;
      shapesToggle.setAttribute('aria-expanded', String(willOpen));
      if (willOpen) {
        clearTimeout(addPanelCloseTimer);
        addPanelCloseTimer = null;
        addPanel.classList.remove('closing');
        addPanel.hidden = false;
        renderAddPanel();
        addPanel.classList.remove('appearing');
        void addPanel.offsetWidth;
        addPanel.classList.add('appearing');
      } else {
        addPanel.classList.remove('appearing');
        addList?.classList.remove('switching');
        addPanel.classList.add('closing');
        clearTimeout(addPanelCloseTimer);
        addPanelCloseTimer = setTimeout(finishAddPanelClose, 560);
      }
    });
  }
}
