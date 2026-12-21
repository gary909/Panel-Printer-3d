import { listProjects } from './projects.js';
import { getProjectThumbnail } from './thumbnails.js';
import { PANEL_TEMPLATES, formatPanelSize } from './panelPresets.js';
import { rackEarSlots } from './rackEarLayout.js';

// Keep in step with the #home transition duration in style.css.
const PAGE_FADE_MS = 280;
const ENTRANCE_BUDGET_MS = 860;
const ENTRANCE_REDUCED_BUDGET_MS = 610;
const THUMB_SPIN_MS = 6000;
const THUMB_SPIN_REDUCED_MS = 2800;
const THUMB_SETTLE_MS = 220;
const THUMB_SPIN_FRAMES = [
  { transform: "rotateX(0deg) rotateY(0deg)" },
  { transform: "rotateX(7deg) rotateY(90deg)" },
  { transform: "rotateX(0deg) rotateY(180deg)" },
  { transform: "rotateX(-7deg) rotateY(270deg)" },
  { transform: "rotateX(0deg) rotateY(360deg)" },
];
const THUMB_REDUCED_FRAMES = [
  { transform: "rotateX(1deg) rotateY(-14deg)" },
  { transform: "rotateX(-1deg) rotateY(14deg)" },
];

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

const TEMPLATE_VIEW_W = 128;
const TEMPLATE_VIEW_H = 48;
const TEMPLATE_MAX_W = 112;
const TEMPLATE_MAX_H = 40;

// Proportion-accurate top-down silhouette of a blank template panel, fitted
// inside the thumbnail viewBox. Wide rack units read as thin bars, taller units
// fill more height, and generic panels show their own aspect ratio.
function templatePreview(template, index = 0) {
  const w = Math.max(1, Number(template.w) || 1);
  const d = Math.max(1, Number(template.d) || 1);
  const scale = Math.min(TEMPLATE_MAX_W / w, TEMPLATE_MAX_H / d);
  const pw = w * scale;
  const ph = d * scale;
  const x = (TEMPLATE_VIEW_W - pw) / 2;
  const y = (TEMPLATE_VIEW_H - ph) / 2;
  const rx = Math.max(1.2, Math.min(4, Math.min(pw, ph) * 0.14));

  let defs = '';
  let maskAttr = '';
  let cutoutMarks = '';
  if (template.rack) {
    const slots = rackEarSlots({ w, d });
    if (slots.length) {
      const maskId = `template-ear-cutouts-${index}`;
      const cutouts = slots.map((slot) => {
        const cx = x + (slot.x + w / 2) * scale;
        const cy = y + (slot.z + d / 2) * scale;
        // Keep the tiny 1U slot readable in the thumbnail while scaling both
        // sides together so its horizontal obround shape stays proportional.
        const rawW = slot.w * scale;
        const rawH = slot.d * scale;
        const boost = Math.max(1, 2.6 / Math.max(rawW, rawH));
        const rw = rawW * boost;
        const rh = rawH * boost;
        return {
          x: (cx - rw / 2).toFixed(2),
          y: (cy - rh / 2).toFixed(2),
          width: rw.toFixed(2),
          height: rh.toFixed(2),
          rx: (Math.min(rw, rh) / 2).toFixed(2),
        };
      });
      const attrs = (r) => `x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" rx="${r.rx}"`;
      const maskHoles = cutouts.map((r) => `<rect ${attrs(r)} fill="#000"/>`).join('');
      defs =
        `<defs><mask id="${maskId}" maskUnits="userSpaceOnUse" x="0" y="0" ` +
        `width="${TEMPLATE_VIEW_W}" height="${TEMPLATE_VIEW_H}">` +
        `<rect x="${(x - 2).toFixed(2)}" y="${(y - 2).toFixed(2)}" ` +
        `width="${(pw + 4).toFixed(2)}" height="${(ph + 4).toFixed(2)}" fill="#fff"/>` +
        `${maskHoles}</mask></defs>`;
      maskAttr = ` mask="url(#${maskId})"`;
      cutoutMarks = cutouts.map((r) => `<rect class="template-cutout" ${attrs(r)}/>`).join('');
    }
  }

  return (
    `<svg viewBox="0 0 ${TEMPLATE_VIEW_W} ${TEMPLATE_VIEW_H}" aria-hidden="true" focusable="false">` +
    defs +
    `<rect class="template-panel" x="${x.toFixed(2)}" y="${y.toFixed(2)}" ` +
    `width="${pw.toFixed(2)}" height="${ph.toFixed(2)}" rx="${rx.toFixed(2)}"${maskAttr}/>` +
    cutoutMarks +
    '</svg>'
  );
}

// The project launcher: a create shortcut, a scrollable template strip, and the
// saved panels. Purely presentational — the editor is wired up through callbacks.
export function createHome({ settings, onOpen, onCreate, onDelete, onTemplate, onExport }) {
  const root = document.getElementById('home');
  const grid = document.getElementById('home-grid');
  const empty = document.getElementById('home-empty');
  const createTile = document.getElementById('home-create');
  const strip = document.getElementById('template-strip');
  const prevBtn = document.getElementById('templates-prev');
  const nextBtn = document.getElementById('templates-next');
  let hideTimer = null;
  // Staggered compositor-only launcher entrance, replayed whenever Home opens.
  let entranceAnimations = [];
  const thumbSpins = new Map();

  function cancelHomeEntrance() {
    entranceAnimations.forEach((animation) => animation.cancel());
    entranceAnimations = [];
  }

  function thumbTarget(card) {
    return card.querySelector(".template-thumb svg, .project-thumb .project-preview, .project-thumb > svg");
  }

  function cancelThumbSpin(card) {
    const state = thumbSpins.get(card);
    if (!state) return;
    if (state.animation) state.animation.cancel();
    if (state.settle) state.settle.cancel();
    thumbSpins.delete(card);
  }

  function cancelAllThumbSpins() {
    for (const state of thumbSpins.values()) {
      if (state.animation) state.animation.cancel();
      if (state.settle) state.settle.cancel();
    }
    thumbSpins.clear();
  }

  function startThumbSpin(card) {
    const target = thumbTarget(card);
    if (!target || typeof target.animate !== "function") return;
    cancelThumbSpin(card);
    const reduce = typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const animation = target.animate(
      reduce ? THUMB_REDUCED_FRAMES : THUMB_SPIN_FRAMES,
      reduce
        ? { duration: THUMB_SPIN_REDUCED_MS, iterations: Infinity, direction: "alternate", easing: "ease-in-out" }
        : { duration: THUMB_SPIN_MS, iterations: Infinity, easing: "linear" }
    );
    thumbSpins.set(card, { target, animation, settle: null });
  }

  function stopThumbSpin(card) {
    const state = thumbSpins.get(card);
    if (!state || !state.animation) return;
    const current = getComputedStyle(state.target).transform;
    state.animation.cancel();
    if (!current || current === "none") {
      thumbSpins.delete(card);
      return;
    }
    const settle = state.target.animate(
      [{ transform: current }, { transform: "rotateX(0deg) rotateY(0deg)" }],
      { duration: THUMB_SETTLE_MS, easing: "cubic-bezier(0.2, 0.75, 0.25, 1)" }
    );
    state.animation = null;
    state.settle = settle;
    settle.addEventListener("finish", () => {
      if (thumbSpins.get(card) !== state) return;
      settle.cancel();
      thumbSpins.delete(card);
    }, { once: true });
  }

  function wireThumbSpin(card) {
    card.addEventListener("pointerenter", (event) => {
      if (event.pointerType === "touch") return;
      startThumbSpin(card);
    });
    card.addEventListener("pointerleave", (event) => {
      if (event.pointerType === "touch") return;
      stopThumbSpin(card);
    });
  }

  function animateHomeItem(el, { delay = 0, duration = 220, offset = 10 } = {}) {
    if (!el || typeof el.animate !== "function") return;
    const frames = [
      { opacity: 0, transform: `translateY(${offset}px)` },
      { opacity: 1, transform: "none" },
    ];
    const animation = el.animate(frames, {
      delay,
      duration,
      easing: "cubic-bezier(0.2, 0.75, 0.25, 1)",
      fill: "backwards",
    });
    entranceAnimations.push(animation);
  }


  function animateHomeStagger(items, { start = 0, duration = 220, maxStep = 30, endAt = 860, reduce = false } = {}) {
    if (!items.length) return;
    const span = Math.max(0, endAt - start - duration);
    const step = items.length > 1 ? Math.min(maxStep, span / (items.length - 1)) : 0;
    items.forEach((item, index) => {
      animateHomeItem(item, { delay: start + index * step, duration, offset: reduce ? 6 : 10, reduce });
    });
  }

  function playHomeEntrance(entranceDelayMs = 0) {
    cancelHomeEntrance();
    if (root.hidden || !root.classList.contains("home-visible")) return;
    const reduce = typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const budget = reduce ? ENTRANCE_REDUCED_BUDGET_MS : ENTRANCE_BUDGET_MS;
    const baseDelay = Math.max(0, Number(entranceDelayMs) || 0);
    const q = (selector) => Array.from(root.querySelectorAll(selector));
    q(".home-section-head").forEach((head, index) => {
      animateHomeItem(head, {
        delay: baseDelay + (reduce ? 30 + index * 70 : 60 + index * 170),
        duration: reduce ? 130 : 180,
        offset: reduce ? 6 : 9,
        reduce,
      });
    });
    animateHomeStagger(q(".template-card"), {
      start: baseDelay + (reduce ? 60 : 100),
      duration: reduce ? 180 : 220,
      maxStep: reduce ? 20 : 28,
      endAt: baseDelay + (reduce ? 450 : 560),
      reduce,
    });
    animateHomeStagger(q(".project-card"), {
      start: baseDelay + (reduce ? 170 : 260),
      duration: reduce ? 180 : 240,
      maxStep: reduce ? 22 : 30,
      endAt: baseDelay + (reduce ? ENTRANCE_REDUCED_BUDGET_MS : budget),
      reduce,
    });
    if (empty && !empty.hidden) {
      animateHomeItem(empty, {
        delay: baseDelay + (reduce ? 160 : 300),
        duration: reduce ? 160 : 200,
        offset: reduce ? 6 : 8,
        reduce,
      });
    }
  }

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

    // Replace the placeholder with the real 2D top-down preview once rendered;
    // empty/unreadable projects keep the placeholder. The warm gradient stays
    // behind both because the preview is transparent outside the shapes.
    const thumb = open.querySelector('.project-thumb');
    getProjectThumbnail(project)
      .then((url) => {
        if (!url || !card.isConnected) return;
        const img = new Image();
        img.className = 'project-preview';
        img.alt = '';
        img.decoding = 'async';
        img.onload = () => {
          if (card.isConnected) {
            thumb.replaceChildren(img);
            if (card.matches(":hover")) startThumbSpin(card);
          }
        };
        img.src = url;
      })
      .catch(() => {});

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'project-delete';
    remove.title = 'Delete panel';
    remove.setAttribute('aria-label', `Delete ${project.name || 'panel'}`);
    // A drawn cross centers exactly in the circle; the "×" glyph depended on
    // the font's baseline and read low.
    remove.innerHTML =
      '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6"/></svg>';
    remove.addEventListener('click', (event) => {
      event.stopPropagation();
      const name = project.name || 'this panel';
      if (window.confirm(`Delete “${name}”? This cannot be undone.`)) onDelete(project.id);
    });

    const exportBtn = document.createElement('button');
    exportBtn.type = 'button';
    exportBtn.className = 'project-export';
    exportBtn.title = 'Export panel';
    exportBtn.setAttribute('aria-label', `Export ${project.name || 'panel'}`);
    exportBtn.innerHTML =
      `<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 7.5V9A1.5 1.5 0 0 0 4 10.5h4A1.5 1.5 0 0 0 9.5 9V7.5"/><path d="M6 7.5V2M3.75 4.25 6 2l2.25 2.25"/></svg>`;
    exportBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      // Keyboard activation keeps focus restoration for accessibility; pointer
      // clicks should not leave the card in :focus-within after the dialog closes.
      onExport?.(project.id, exportBtn, { restoreFocus: event.detail === 0 });
    });

    card.appendChild(open);
    card.appendChild(exportBtn);
    card.appendChild(remove);
    wireThumbSpin(card);
    return card;
  }

  function makeTemplate(template, index) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'template-card';
    card.title = `Create a ${template.name} panel`;
    card.innerHTML =
      `<span class="template-thumb">${templatePreview(template, index)}</span>` +
      '<span class="template-group"></span>' +
      '<span class="template-name"></span>' +
      '<span class="template-size"></span>';
    card.querySelector('.template-group').textContent = template.group;
    card.querySelector('.template-name').textContent = template.name;
    card.querySelector('.template-size').textContent = formatPanelSize(template, settings);
    card.addEventListener('click', () => onTemplate(template));
    wireThumbSpin(card);
    return card;
  }

  function renderTemplates() {
    strip.replaceChildren(...PANEL_TEMPLATES.map((template, index) => makeTemplate(template, index)));
    syncTemplateSizes();
  }

  // Template sizes follow the current units, so refresh them whenever the
  // launcher is shown (settings may have changed in the editor).
  function syncTemplateSizes() {
    const cards = strip.querySelectorAll('.template-card');
    PANEL_TEMPLATES.forEach((template, index) => {
      const size = cards[index]?.querySelector('.template-size');
      if (size) size.textContent = formatPanelSize(template, settings);
    });
  }

  function render() {
    const projects = listProjects();
    grid.querySelectorAll('.project-card').forEach((card) => card.remove());
    projects.forEach((project) => grid.appendChild(makeCard(project)));
    empty.hidden = projects.length > 0;
  }

  function updateArrows() {
    const max = Math.max(0, strip.scrollWidth - strip.clientWidth);
    // Scroll-snap can settle a couple of pixels in from either edge.
    prevBtn.disabled = strip.scrollLeft <= 4;
    nextBtn.disabled = strip.scrollLeft >= max - 4;
  }

  function scrollTemplates(direction) {
    const amount = Math.max(160, Math.round(strip.clientWidth * 0.8));
    strip.scrollBy({ left: direction * amount, behavior: 'smooth' });
  }

  function pageFadeMs() {
    const reduce =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    return reduce ? 0 : PAGE_FADE_MS;
  }

  function show({ entranceDelayMs = 0 } = {}) {
    clearTimeout(hideTimer);
    hideTimer = null;
    render();
    syncTemplateSizes();
    root.hidden = false;
    document.body.classList.add('home-open');
    // Flush the hidden -> displayed state so adding the class fades in rather
    // than appearing instantly.
    void root.offsetWidth;
    root.classList.add('home-visible');
    playHomeEntrance(entranceDelayMs);
    updateArrows();
    requestAnimationFrame(updateArrows);
  }

  function hide() {
    if (root.hidden) return;
    clearTimeout(hideTimer);
    root.classList.remove('home-visible');
    document.body.classList.remove('home-open');
    hideTimer = setTimeout(() => {
      hideTimer = null;
      cancelHomeEntrance();
      cancelAllThumbSpins();
      root.hidden = true;
    }, pageFadeMs());
  }

  createTile.addEventListener('click', () => onCreate());
  prevBtn.addEventListener('click', () => scrollTemplates(-1));
  nextBtn.addEventListener('click', () => scrollTemplates(1));
  strip.addEventListener('scroll', updateArrows, { passive: true });
  window.addEventListener('resize', updateArrows);

  renderTemplates();

  return { show, hide, refresh: render };
}