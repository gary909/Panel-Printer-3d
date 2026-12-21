// A single floating tooltip, shown after a 1s hover delay. Any element with a
// `data-tip` attribute gets one; an optional `data-key` renders a shortcut chip.
export function initTooltips() {
  const tip = document.getElementById('tooltip');
  if (!tip) return { showAll() {}, hideAll() {} };

  // Convert existing native `title` tooltips into data-tip (+ parsed shortcut).
  document.querySelectorAll('[title]').forEach((el) => {
    const title = el.getAttribute('title');
    el.removeAttribute('title');
    const match = title.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
    const isShortcut =
      match &&
      (/⌘|ctrl|cmd|shift|alt|option|del|esc/i.test(match[2]) ||
        /^[a-z]$/i.test(match[2].trim()) ||
        /^f\d+$/i.test(match[2].trim()));
    if (match && isShortcut) {
      el.dataset.tip = match[1].trim();
      el.dataset.key = match[2].trim();
    } else {
      el.dataset.tip = title;
    }
  });

  // Auto-describe repetitive button groups.
  document.querySelectorAll('#toolbar .shape').forEach((el) => {
    if (!el.dataset.tip) el.dataset.tip = 'Add ' + el.textContent.trim().toLowerCase();
  });
  document.querySelectorAll('#align [data-align]').forEach((el) => {
    if (el.dataset.tip) return;
    const [axis, mode] = el.dataset.align.split(',');
    el.dataset.tip = `Align ${axis.toUpperCase()} ${mode}`;
  });

  let timer = null;
  let current = null;
  let allShown = false; // "show every tip at once" mode, driven by the ? button

  const hide = () => {
    clearTimeout(timer);
    tip.classList.remove('show');
  };

  const show = (el) => {
    tip.textContent = el.dataset.tip || '';
    if (el.dataset.key) {
      const kbd = document.createElement('span');
      kbd.className = 'kbd';
      kbd.textContent = el.dataset.key;
      tip.appendChild(kbd);
    }

    const r = el.getBoundingClientRect();
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    const margin = 8;
    const gap = 6;
    const cx = r.left + r.width / 2;
    const left = Math.min(Math.max(cx, w / 2 + margin), window.innerWidth - w / 2 - margin);

    let top = r.top - gap;
    let transform = 'translate(-50%, -100%)';
    if (r.top - gap - h < margin) {
      top = r.bottom + gap;
      transform = 'translate(-50%, 0)';
    }

    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
    tip.style.transform = transform;
    tip.classList.add('show');
  };

  const activate = (el) => {
    if (allShown) return; // every tip is already on screen
    current = el;
    clearTimeout(timer);
    tip.classList.remove('show');
    timer = setTimeout(() => show(el), 1000);
  };

  // ---- "show every tip" mode ------------------------------------------------
  // The ? button pins concise tips for the workspace controls that benefit
  // from explanation, laid out by region instead of labeling every element.
  const tipLayer = document.getElementById('tip-layer');

  const rectsOverlap = (a, b) =>
    a.left < b.left + b.w && a.left + a.w > b.left && a.top < b.top + b.h && a.top + a.h > b.top;

  // Show Controls pins a curated set of workspace tips. Obvious top-bar
  // actions, corner buttons, disabled controls, and shape-grid buttons stay
  // obstacles only, so they never claim lanes or add visual noise.
  function buildAllTips() {
    if (!tipLayer || !allShown) return;
    tipLayer.textContent = "";
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 8;
    const gap = 6;
    const leaderGap = 16;
    const controls = [];
    const taken = [];
    const rectFor = (el) => {
      const r = el.getBoundingClientRect();
      const onScreen =
        r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw;
      return onScreen ? r : null;
    };
    document.querySelectorAll("[data-tip]").forEach((el) => {
      if (!el.dataset.tip) return;
      const r = rectFor(el);
      if (!r) return;
      taken.push({ left: r.left, top: r.top, w: r.width, h: r.height });
      if (el.matches("#toolbar .shape")) return;
      const region = el.closest("#zoom-controls") ? "zoom"
        : el.closest("#toolbar") ? "toolbar"
        : el.closest("#inspector") ? "inspector"
        : el.closest("#viewcube") ? "viewcube" : null;
      if (!region) return;
      if (el.id === "lock-toggle" || el.matches("#inspector [data-mode]")) return;
      if (el.disabled || el.getAttribute("aria-disabled") === "true") return;
      controls.push({ el, r, region });
    });
    const toolRow = document.querySelector("#inspector .tool-row");
    if (toolRow) {
      const r = rectFor(toolRow);
      const parts = Array.from(toolRow.querySelectorAll("[data-mode]")).map((b) => ({
        text: b.dataset.tip,
        key: b.dataset.key,
      }));
      if (r && parts.length) controls.push({ el: toolRow, r, region: "inspector", parts });
    }
    const regionRank = { toolbar: 0, zoom: 1, viewcube: 2, inspector: 3 };
    controls.sort((a, b) =>
      regionRank[a.region] - regionRank[b.region] || a.r.top - b.r.top || a.r.left - b.r.left
    );
    const notices = document.getElementById("bottom-notices");
    if (notices && !notices.hidden) {
      const nr = notices.getBoundingClientRect();
      if (nr.width > 1 && nr.height > 1) {
        taken.push({ left: nr.left, top: nr.top, w: nr.width, h: nr.height });
      }
    }
    const clamp = (box) => {
      box.left = Math.min(Math.max(box.left, margin), Math.max(margin, vw - box.w - margin));
      box.top = Math.min(Math.max(box.top, margin), Math.max(margin, vh - box.h - margin));
      return box;
    };
    const fits = (box) => !taken.some((t) => rectsOverlap(box, t));
    const svgNS = "http://www.w3.org/2000/svg";
    const leaders = document.createElementNS(svgNS, "svg");
    leaders.setAttribute("class", "tip-leaders");
    leaders.setAttribute("aria-hidden", "true");
    leaders.innerHTML = `<defs><marker id="tip-arrow" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M1 1.5 6.5 4 1 6.5Z"/></marker></defs>`;
    tipLayer.appendChild(leaders);

    const drawLeader = (spot, target, side) => {
      const line = document.createElementNS(svgNS, "line");
      line.setAttribute("x1", side === "up" ? spot.left + spot.w / 2 : spot.left + spot.w - 2);
      line.setAttribute("y1", spot.top + spot.h / 2);
      line.setAttribute("x2", side === "up" ? target.left + target.width / 2 : target.left - 3);
      line.setAttribute("y2", side === "up" ? target.bottom + 2 : target.top + target.height / 2);
      line.setAttribute("class", "tip-leader");
      line.setAttribute("marker-end", "url(#tip-arrow)");
      leaders.appendChild(line);
    };

    const addChip = (el, parts = null) => {
      const chip = document.createElement("span");
      chip.className = "tip-chip";
      if (parts) {
        parts.forEach((part, index) => {
          if (index) chip.append(" · ");
          chip.append(part.text);
          if (part.key) {
            const kbd = document.createElement("span");
            kbd.className = "kbd";
            kbd.textContent = part.key;
            chip.appendChild(kbd);
          }
        });
      } else {
        chip.textContent = el.dataset.tipBrief || el.dataset.tip;
      }
      if (el.dataset.key) {
        const kbd = document.createElement("span");
        kbd.className = "kbd";
        kbd.textContent = el.dataset.key;
        chip.appendChild(kbd);
      }
      tipLayer.appendChild(chip);
      return { chip, w: chip.offsetWidth, h: chip.offsetHeight };
    };
    const zoomControls = controls.filter((c) => c.region === "zoom");
    if (zoomControls.length) {
      const row = document.getElementById("zoom-controls");
      const zr = row ? row.getBoundingClientRect() : zoomControls[0].r;
      zoomControls.forEach(({ el, r }) => {
        const { chip, w, h } = addChip(el);
        const x = r.left + r.width / 2 - w / 2;
        let spot = null;
        for (let lane = 0; lane < 8 && !spot; lane += 1) {
          const candidate = clamp({ left: x, top: zr.bottom + leaderGap + lane * 34, w, h });
          if (fits(candidate)) spot = candidate;
        }
        if (!spot) {
          chip.remove();
          return;
        }
        chip.style.left = `${Math.round(spot.left)}px`;
        chip.style.top = `${Math.round(spot.top)}px`;
        taken.push(spot);
        drawLeader(spot, r, "up");
      });
    }
    controls.filter((c) => c.region === "toolbar").forEach(({ el, r }) => {
      const { chip, w, h } = addChip(el);
      const x = r.left + r.width / 2 - w / 2;
      let spot = null;
      for (let i = 0; i < 4 && !spot; i += 1) {
        const candidate = clamp({ left: x, top: r.bottom + leaderGap + i * 30, w, h });
        if (fits(candidate)) spot = candidate;
      }
      if (!spot) {
        chip.remove();
        return;
      }
      chip.style.left = `${Math.round(spot.left)}px`;
      chip.style.top = `${Math.round(spot.top)}px`;
      taken.push(spot);
      drawLeader(spot, r, "up");
    });
    controls.filter((c) => c.region === "viewcube").forEach(({ el, r }) => {
      const { chip, w, h } = addChip(el);
      const spot = clamp({ left: r.left - leaderGap - w, top: r.top + r.height / 2 - h / 2, w, h });
      chip.style.left = `${Math.round(spot.left)}px`;
      chip.style.top = `${Math.round(spot.top)}px`;
      taken.push(spot);
      drawLeader(spot, r, "right");
    });
    const inspectorControls = controls.filter((c) => c.region === "inspector");
    if (inspectorControls.length) {
      const panel = inspectorControls[0].el.closest("#panel");
      const panelLeft = panel ? panel.getBoundingClientRect().left : vw - margin;
      const cube = document.getElementById("viewcube");
      const cr = cube ? rectFor(cube) : null;
      const minTop = cr ? cr.bottom + leaderGap : margin;
      const placed = [];
      inspectorControls.forEach(({ el, r, parts }) => {
        const { chip, w, h } = addChip(el, parts);
        const right = panelLeft - leaderGap;
        let top = clamp({ left: right - w, top: r.top + r.height / 2 - h / 2, w, h }).top;
        top = Math.max(top, minTop);
        const prev = placed[placed.length - 1];
        if (prev && top < prev.top + prev.h + gap) top = prev.top + prev.h + gap;
        placed.push({ left: right - w, top, w, h, chip, r });
      });
      const last = placed[placed.length - 1];
      const overflow = last ? last.top + last.h + margin - vh : 0;
      if (overflow > 0) {
        const shift = Math.min(overflow, Math.max(0, placed[0].top - margin));
        placed.forEach((spot) => { spot.top -= shift; });
      }
      placed.forEach((spot) => {
        spot.chip.style.left = `${Math.round(spot.left)}px`;
        spot.chip.style.top = `${Math.round(spot.top)}px`;
        taken.push({ left: spot.left, top: spot.top, w: spot.w, h: spot.h });
        drawLeader(spot, spot.r, "right");
      });
    }
  }

  function showAllTips() {
    if (!tipLayer) return;
    allShown = true;
    current = null;
    hide();
    tipLayer.classList.add('show');
    buildAllTips();
  }

  function hideAllTips() {
    allShown = false;
    if (!tipLayer) return;
    // Keep the chips in place so they can fade out; buildAllTips clears them next time.
    tipLayer.classList.remove('show');
  }

  window.addEventListener('resize', () => {
    if (allShown) buildAllTips();
  });

  // The inspector and the shape list come and go with the selection, so re-place
  // the chips after anything is clicked while tips are showing.
  document.addEventListener('click', () => {
    if (allShown) requestAnimationFrame(buildAllTips);
  }, true);

  document.addEventListener('pointerover', (e) => {
    const el = e.target.closest('[data-tip]');
    if (el && el !== current) activate(el);
  });

  document.addEventListener('pointerout', (e) => {
    const el = e.target.closest('[data-tip]');
    if (!el || el !== current) return;
    if (e.relatedTarget && el.contains(e.relatedTarget)) return;
    current = null;
    hide();
  });

  document.addEventListener('pointerdown', () => {
    current = null;
    hide();
  }, true);

  window.addEventListener('scroll', () => {
    current = null;
    hide();
  }, true);

  return { showAll: showAllTips, hideAll: hideAllTips };
}
