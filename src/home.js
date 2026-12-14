import { listProjects } from './projects.js';

function editedLabel(timestamp) {
  if (!timestamp) return 'Never edited';
  const minutes = Math.round((Date.now() - timestamp) / 60000);
  if (minutes < 1) return 'Edited just now';
  if (minutes < 60) return `Edited ${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `Edited ${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `Edited ${days} d ago`;
  return `Edited ${new Date(timestamp).toLocaleDateString()}`;
}

function countLabel(count) {
  const n = Number(count) || 0;
  return `${n} object${n === 1 ? '' : 's'}`;
}

const THUMB_SVG =
  '<svg viewBox="0 0 48 32" aria-hidden="true">' +
  '<rect x="3" y="5" width="42" height="22" rx="3"/>' +
  '<circle cx="11" cy="11" r="2"/><circle cx="37" cy="11" r="2"/>' +
  '<circle cx="11" cy="21" r="2"/><circle cx="37" cy="21" r="2"/>' +
  '</svg>';

// The project launcher: a grid of saved panels plus the big "Create new Panel"
// tile. Purely presentational — the editor is wired up through the callbacks.
export function createHome({ onOpen, onCreate, onDelete }) {
  const root = document.getElementById('home');
  const grid = document.getElementById('home-grid');
  const empty = document.getElementById('home-empty');
  const createTile = document.getElementById('home-create');

  function makeCard(project) {
    const card = document.createElement('article');
    card.className = 'project-card';

    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'project-open';
    open.innerHTML =
      `<span class="project-thumb">${THUMB_SVG}</span>` +
      '<span class="project-name"></span>' +
      '<span class="project-meta"></span>';
    open.querySelector('.project-name').textContent = project.name || 'Untitled panel';
    open.querySelector('.project-meta').textContent =
      `${countLabel(project.shapeCount)} · ${editedLabel(project.updatedAt)}`;
    open.addEventListener('click', () => onOpen(project.id));

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'project-delete';
    remove.title = 'Delete panel';
    remove.setAttribute('aria-label', `Delete ${project.name || 'panel'}`);
    remove.textContent = '×';
    remove.addEventListener('click', (event) => {
      event.stopPropagation();
      const name = project.name || 'this panel';
      if (window.confirm(`Delete “${name}”? This cannot be undone.`)) onDelete(project.id);
    });

    card.appendChild(open);
    card.appendChild(remove);
    return card;
  }

  function render() {
    const projects = listProjects();
    grid.querySelectorAll('.project-card').forEach((card) => card.remove());
    projects.forEach((project) => grid.appendChild(makeCard(project)));
    empty.hidden = projects.length > 0;
    // With nothing saved, centre and enlarge the "Create new Panel" tile.
    root.classList.toggle('no-projects', projects.length === 0);
  }

  function show() {
    render();
    root.hidden = false;
    document.body.classList.add('home-open');
  }

  function hide() {
    root.hidden = true;
    document.body.classList.remove('home-open');
  }

  createTile.addEventListener('click', () => onCreate());

  return { show, hide, refresh: render };
}