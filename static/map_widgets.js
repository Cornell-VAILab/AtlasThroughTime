/* map_widgets.js: interactive map widgets of the project page (project_page/index.html).
 *
 * Adapted from the submitted supplement's viewer (internal/app/layers.js, bench.js, city.js and
 * stories.js): the same affine warps, view modes, timelapse cross-fades and story markers, rewritten
 * as instance-based widgets so that several can live on one page and be themed with CSS variables
 * (map_widgets.css). Data comes from viewer_data/*.js (written by the scripts in project_page/scripts/); image paths in
 * the data are relative to opts.assetBase (the page passes 'media/').
 *
 * Widgets: compare (interactive comparisons), timelapse, story, groupedBars (bar chart with an optional y-axis break and
 * gain labels), methodPanels (method figure and video), similarity (feature similarity before and after fine-tuning),
 * datasetViewer (the dataset span plot with sample-map cards), testSplitRow (one input map and its three test-split
 * references in one row), mapCredits (the table of historical-map sources).
 *
 * Project-page round (2026-12-07): text that sat under a figure (notes, hints, credits) is gone or moved above it; the
 * similarity stars are outlines and the selected one is filled and larger; the dataset viewer shows only the continents'
 * rows; groupedBars labels the gain between two series; the story's "Historical context" has no place markers.
 * Round of 2026-12-09 (proj_page_arxiv_v2.md): compare has large split tabs, a map dropdown with Prev / Next and the
 * inputs next to the ground truth; timelapse and story open with a dropdown of "City, Country · years"; the story's markers
 * follow the order of the text and its sources sit at the end of the page (storySources); source lines and archive links
 * left the widgets (Map Credits lists every map); groupedBars can be still (interactive: false); the dataset viewer
 * draws the other countries' row again.
 *
 * window.MapWidgets = {compare, timelapse, story, storySources, groupedBars, methodPanels, similarity, datasetViewer, testSplitRow, mapCredits}
 */
(function () {
  'use strict';

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const smooth = v => { const t = clamp(v, 0, 1); return t * t * (3 - 2 * t); };
  // 2026-12-22: the page's root font size grows from 16 px (phones) to 20 px (wide screens) in project_page.css; the
  // charts that draw their own text in px scale their text and layout by the same factor (1 where it cannot be read)
  function textScale() {
    try {
      const f = parseFloat(window.getComputedStyle(document.documentElement).fontSize);
      return f > 0 ? clamp(f / 16, 1, 1.5) : 1;
    } catch (e) { return 1; }
  }
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let counter = 0;
  const uid = prefix => 'mw-' + prefix + '-' + (++counter);

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }
  function button(label, onClick, cls) {
    const b = el('button', cls, label);
    b.type = 'button';
    if (onClick) b.addEventListener('click', onClick);
    return b;
  }
  function heading(level, cls, text) { return el('h' + clamp(level || 3, 2, 6), cls, text); }
  function segmented(label, items, onPick) {
    const group = el('div', 'mw-seg');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', label);
    for (const [value, text] of items) {
      const b = button(text, () => onPick(value));
      b.dataset.value = value;
      b.setAttribute('aria-pressed', 'false');
      group.append(b);
    }
    group.set = value => { for (const b of group.children) b.setAttribute('aria-pressed', String(b.dataset.value === value)); };
    return group;
  }
  function field(label, control) {
    const wrap = el('label', 'mw-field');
    wrap.append(el('span', 'mw-field-name', label), control);
    return wrap;
  }
  function whenNear(node, fn, margin) {
    if (!('IntersectionObserver' in window)) { fn(); return; }
    const io = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) { io.disconnect(); fn(); }
    }, { rootMargin: margin || '700px 0px' });
    io.observe(node);
  }
  function archiveName(key) { return key && key.startsWith('wikimaps:') ? 'Wikimaps Warper' : 'MapWarper'; }
  function creditId(key) { return 'map-credit-' + key.replace(':', '-'); }
  // The credit shown right next to the image of a map that needs attribution (CC BY; window.MAP_CREDITS.attribution,
  // written by scripts/export_map_credits.py), or ''.
  function attribution(key) { const A = (window.MAP_CREDITS || {}).attribution || {}; return (key && A[key]) || ''; }
  function withAttribution(key) { const a = attribution(key); return a ? ' (' + a + ')' : ''; }
  // The archive page of a map record (MapWarper, or Wikimaps Warper, whose pages link the Wikimedia Commons file).
  function archiveUrl(key) {
    const [repo, id] = String(key || '').split(':');
    return !id ? null : repo === 'wikimaps' ? 'https://warper.wmflabs.org/maps/' + id : 'https://mapwarper.net/maps/' + id;
  }
  function archiveLink(key, text) {
    const url = archiveUrl(key);
    if (!url) return document.createTextNode(text);
    const a = el('a', 'mw-archive-link', text);
    a.href = url; a.target = '_blank'; a.rel = 'noopener';
    return a;
  }

  /* ---------------------------------------------------------------- shared map window */

  // One view state shared by all panels of a widget, so that zoom, swipe divider and lens move together.
  function viewGroup(mode) {
    const g = { mode:mode || 'overlay', x:.5, y:.5, z:1, px:.5, py:.5,
                amount:.5, radius:.2, fitX:1, fitY:1, cells:[], listeners:[] };
    let pending = false;
    g.update = () => {
      pending = false;
      for (const c of g.cells) c.paint();
      for (const f of g.listeners) f();
    };
    // Coalesce trackpad and pointer events, without dropping their deltas.
    g.draw = () => {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => { if (pending) g.update(); });
    };
    g.center = (x, y) => {
      const dx = Math.min(.5, .5 / (g.fitX * g.z)), dy = Math.min(.5, .5 / (g.fitY * g.z));
      g.x = clamp(x, dx, 1 - dx);
      g.y = clamp(y, dy, 1 - dy);
    };
    g.fit = (frameAspect, imageAspect) => {
      g.fitX = Math.min(1, imageAspect / frameAspect);
      g.fitY = Math.min(1, frameAspect / imageAspect);
      g.center(g.x, g.y);
    };
    g.zoom = (next, x = .5, y = .5) => {
      const old = g.z;
      g.z = next <= 1.000001 ? 1 : clamp(next, 1, 8);
      const d = 1 / old - 1 / g.z;
      g.center(g.x + (x - .5) * d, g.y + (y - .5) * d);
      g.draw();
    };
    g.pan = (dx, dy) => { g.center(g.x + dx / g.z, g.y + dy / g.z); g.draw(); };
    g.reset = () => { g.x = g.y = .5; g.z = 1; g.update(); };
    g.setAmount = v => {
      if (g.mode === 'lens') g.radius = clamp(v, .06, .48); else g.amount = clamp(v, 0, 1);
      g.update();
    };
    return g;
  }

  function paintView(box, g) {
    box.style.setProperty('--mag', g.z);
    box.style.setProperty('--tx', 100 * (.5 - g.x * g.z) + '%');
    box.style.setProperty('--ty', 100 * (.5 - g.y * g.z) + '%');
    box.classList.toggle('is-zoomed', g.z > 1);
    box.style.touchAction = g.z > 1 ? 'none' : 'pan-y';
  }

  // Coordinates are fractions of the fitted image. Over letterboxing, zoom about
  // the closest edge. In Swipe, a zoomed view can be panned away from the handle.
  function navigateMap(box, g, modeOf = () => 'single') {
    box.classList.add('mw-navigable');
    box.tabIndex = 0;
    let down = null;
    const point = e => {
      const b = box.getBoundingClientRect();
      return { x: .5 + ((e.clientX - b.left) / b.width - .5) / g.fitX,
               y: .5 + ((e.clientY - b.top) / b.height - .5) / g.fitY, width:b.width };
    };
    function lens(p) {
      g.px = clamp(p.x, 0, 1); g.py = clamp(p.y, 0, 1); g.draw();
    }
    function onDivider(p) { return Math.abs(p.x - g.amount) * p.width <= 16; }
    box.addEventListener('wheel', e => {
      if (!e.deltaY) return;
      // Let scrolling continue through the article at the limits.
      if (!e.ctrlKey && !e.metaKey && ((g.z === 1 && e.deltaY > 0) || (g.z === 8 && e.deltaY < 0))) return;
      e.preventDefault();
      if (down) return;
      const p = point(e);
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? box.clientHeight : 1;
      g.zoom(g.z * Math.exp(-clamp(e.deltaY * unit, -240, 240) * .0025), clamp(p.x, 0, 1), clamp(p.y, 0, 1));
      if (modeOf() === 'lens') lens(p);
    }, { passive:false });
    box.addEventListener('pointerdown', e => {
      if (e.button > 0 || e.isPrimary === false || down) return;
      const p = point(e), mode = modeOf();
      const divider = mode === 'swipe' && !e.shiftKey && (g.z === 1 || onDivider(p));
      if (!divider && g.z === 1 && mode !== 'lens') return;
      down = { id:e.pointerId, p, x:g.x, y:g.y, divider };
      if (box.setPointerCapture) box.setPointerCapture(e.pointerId);
      box.classList.toggle('is-panning', !divider && g.z > 1);
      if (divider) g.setAmount(p.x);
      if (mode === 'lens') lens(p);
    });
    box.addEventListener('pointermove', e => {
      if (down && e.pointerId !== down.id) return;
      const mode = modeOf();
      if (!down && mode === 'single') return;
      const p = point(e);
      if (mode === 'swipe') box.classList.toggle('over-divider', onDivider(p));
      if (mode === 'lens' && (down || e.pointerType === 'mouse')) lens(p);
      if (!down) return;
      if (down.divider) { g.setAmount(p.x); return; }
      g.center(down.x + (down.p.x - p.x) / g.z, down.y + (down.p.y - p.y) / g.z);
      g.draw();
    });
    function release(e) {
      if (!down || down.id !== e.pointerId) return;
      down = null;
      box.classList.remove('is-panning');
    }
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) box.addEventListener(name, release);
    box.addEventListener('dblclick', e => {
      e.preventDefault();
      const p = point(e);
      if (g.z > 1) g.reset();
      else g.zoom(2.25, clamp(p.x, 0, 1), clamp(p.y, 0, 1));
    });
    box.addEventListener('keydown', e => {
      const k = e.key, mode = modeOf();
      if (k === '+' || k === '=') { e.preventDefault(); g.zoom(g.z * 1.4); }
      else if (k === '-' || k === '_') { e.preventDefault(); g.zoom(g.z / 1.4); }
      else if (k === '0') { e.preventDefault(); g.reset(); }
      else if (mode === 'swipe' && !e.shiftKey && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(k)) {
        e.preventDefault();
        g.setAmount(k === 'Home' ? 0 : k === 'End' ? 1 : g.amount + (k === 'ArrowLeft' ? -.025 : .025));
      } else if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(k)) {
        const dx = (k === 'ArrowRight' ? 1 : k === 'ArrowLeft' ? -1 : 0) * .04;
        const dy = (k === 'ArrowDown' ? 1 : k === 'ArrowUp' ? -1 : 0) * .04;
        if (mode === 'lens' && !e.shiftKey) {
          e.preventDefault(); lens({ x:g.px + dx, y:g.py + dy });
        } else if (g.z > 1) { e.preventDefault(); g.pan(dx, dy); }
      }
    });
  }

  function raster(warp, width, height) {
    if (!warp) {
      const im = el('img');
      im.alt = ''; im.draggable = false; im.decoding = 'async';
      return im;
    }
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'mw-warped');
    svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
    svg.setAttribute('aria-hidden', 'true');
    const im = document.createElementNS(ns, 'image');
    const [[a, c, e], [b, d, f]] = warp.matrix;   // source pixel -> reference pixel
    im.setAttribute('width', warp.width);
    im.setAttribute('height', warp.height);
    im.setAttribute('preserveAspectRatio', 'none');
    im.setAttribute('transform', 'matrix(' + [a, b, c, d, e, f].join(' ') + ')');
    svg.append(im);
    return svg;
  }
  function setSource(node, path) {
    const isSvg = node.localName === 'svg';
    const im = isSvg ? node.firstElementChild : node, attr = isSvg ? 'href' : 'src';
    if (path) { if (im.getAttribute(attr) !== path) im.setAttribute(attr, path); }
    else if (im.hasAttribute(attr)) im.removeAttribute(attr);
  }

  // spec: {a, b, warpA, warpB, width, height, label, mode}; a = bottom image, b = top image (optional).
  function makeMap(spec, g, hintId) {
    const mat = el('div', 'mw-mat'), box = el('div', 'mw-window');
    mat.append(box);
    box.tabIndex = 0;
    box.setAttribute('role', 'group');
    box.setAttribute('aria-roledescription', 'interactive map');
    box.setAttribute('aria-label', spec.label || 'Map');
    if (hintId) box.setAttribute('aria-describedby', hintId);
    box.style.setProperty('--ratio', spec.width / spec.height);
    const first = raster(spec.warpA, spec.width, spec.height);
    const top = el('div', 'mw-layer');
    const second = raster(spec.warpB, spec.width, spec.height);
    const divider = el('span', 'mw-divider'), ring = el('span', 'mw-lens');
    top.append(second);
    box.append(first, top, divider, ring);
    let mode = 'single';

    function paint() {
      mode = spec.mode || g.mode;
      setSource(first, spec.a);
      setSource(second, spec.b);
      box.dataset.mode = mode;
      paintView(box, g);
      const x = 100 * g.px + '%', y = 100 * g.py + '%';
      const r = Math.min(box.clientWidth, box.clientHeight) * g.radius;
      top.hidden = !spec.b;
      top.style.opacity = mode === 'overlay' ? g.amount : 1;
      top.style.clipPath = mode === 'swipe' ? 'inset(0 0 0 ' + 100 * g.amount + '%)'
        : mode === 'lens' ? 'circle(' + r + 'px at ' + x + ' ' + y + ')' : 'none';
      divider.hidden = mode !== 'swipe' || !spec.b;
      divider.style.left = 100 * g.amount + '%';
      ring.hidden = mode !== 'lens' || !spec.b;
      if (!ring.hidden) { ring.style.left = x; ring.style.top = y; ring.style.width = ring.style.height = 2 * r + 'px'; }
    }

    navigateMap(box, g, () => spec.b ? mode : 'single');
    return { mat, box, spec, paint };
  }

  function zoomControls(g, secondary) {
    const wrap = el('div', 'mw-zoom');
    wrap.setAttribute('role', 'group');
    wrap.setAttribute('aria-label', 'Map zoom');
    const out = button('−', () => g.zoom(g.z / 1.4)); out.setAttribute('aria-label', 'Zoom out');
    const value = el('output', 'mw-zoom-value', '1×');
    const inn = button('+', () => g.zoom(g.z * 1.4)); inn.setAttribute('aria-label', 'Zoom in');
    const reset = button('Reset', () => { g.reset(); if (secondary) secondary.reset(); });
    reset.setAttribute('aria-label', 'Reset zoom');
    reset.title = 'Reset zoom';
    wrap.append(out, value, inn, reset);
    g.listeners.push(() => {
      value.textContent = Number(g.z.toFixed(2)) + '×';
      inn.disabled = g.z >= 8; out.disabled = g.z <= 1;
    });
    return wrap;
  }

  /* ---------------------------------------------------------------- benchmark comparisons */

  const TASK_NAMES = { anchor: 'Standard', styles: 'Cross-Style', historical: 'Cross-Era' };
  const MODE_NAMES = { overlay: 'Overlay', swipe: 'Swipe', lens: 'Lens' };
  // read by screen readers only (2026-12-09: no hint text on screen)
  const MODE_HINTS = {
    overlay: 'Drag the slider to fade the aligned input map in and out.',
    swipe: 'Drag the divider or press ← →. When zoomed in, drag elsewhere to pan.',
    lens: 'Point at a panel to see the aligned input map inside the lens.'
  };
  const ZOOM_HINT = ' Scroll to zoom. Drag when zoomed in. Double-click or press 0 to reset. Use + and − to zoom.';

  function placeLabel(c) {
    const place = ['Saigon', 'Ho Chi Minh City (Saigon)'].includes(c.place) ? 'Ho Chi Minh City' : c.place;
    // 2026-12-09: placeDetail tells two maps of one city apart ("Istanbul (Beyoğlu), Turkey")
    return place + (c.placeDetail ? ' (' + c.placeDetail + ')' : '') + ', ' + c.country;
  }

  // Interactive comparisons (opts.data = window.MAP_BENCHMARK, scripts/export_comparison_examples.py).
  // The two inputs and ground truth share the top row. Only registered maps
  // share the same camera. The raw input has an independent coordinate system.
  function compare(root, opts) {
    const o = Object.assign({
      assetBase: '', tasks: ['anchor', 'styles', 'historical'], modes: ['overlay', 'swipe', 'lens'],
      mode: 'overlay', methods: [['p1', 'MapAligner (ours)'], ['dinov3', 'DINOv3'], ['loftr', 'LoFTR']],
      task: null, caseId: null
    }, opts);
    const data = (o.data || []).filter(c => o.tasks.includes(c.task));
    if (!data.length) { root.textContent = 'The comparison data could not be loaded.'; return null; }
    const A = p => (p ? o.assetBase + p : p);
    const raw = viewGroup('single');
    const g = viewGroup(o.modes.includes(o.mode) ? o.mode : o.modes[0]);
    const hintId = uid('hint');
    root.classList.add('mw', 'mw-compare');

    const key = c => (c.task === 'historical' ? c.id : c.sourceKey);
    const groups = {};
    for (const t of o.tasks) {
      const seen = new Set(), list = [];
      for (const c of data.filter(c => c.task === t)) {
        if (seen.has(key(c))) continue;
        seen.add(key(c));
        let label = placeLabel(c);
        if (t === 'historical' && (c.sourceYear || c.targetYear)) label += ' (' + (c.sourceYear || 'undated') + ' → ' + (c.targetYear || 'undated') + ')';
        list.push({ id: key(c), label, continent: c.continent, c });
      }
      // two maps of one place: tell them apart by the input map's year, else by a number
      const counts = {};
      for (const item of list) counts[item.label] = (counts[item.label] || 0) + 1;
      for (const item of list) if (counts[item.label] > 1 && item.c.sourceYear && t !== 'historical') item.label += ' (' + item.c.sourceYear + ')';
      const counts2 = {}, seenLabel = {};
      for (const item of list) counts2[item.label] = (counts2[item.label] || 0) + 1;
      for (const item of list) if (counts2[item.label] > 1) { seenLabel[item.label] = (seenLabel[item.label] || 0) + 1; item.label += ' · ' + seenLabel[item.label]; }
      // 2026-12-10: one flat list in alphabetical order, no continent groups
      list.sort((a, b) => a.label.localeCompare(b.label, 'en'));
      groups[t] = list;
    }

    let current = data.find(c => c.id === o.caseId) || data.find(c => c.task === (o.task || o.tasks[0])) || data[0];
    let styleId = current.styleId || (data.find(c => c.task === 'styles') || {}).styleId;

    // the split tabs
    const tabs = el('div', 'mw-split-tabs');
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', 'Test split');
    const panel = el('div', 'mw-split-panel');
    panel.id = uid('split');
    panel.setAttribute('role', 'tabpanel');
    const tabButtons = o.tasks.map(t => {
      const b = button(TASK_NAMES[t], () => changeTask(t), 'mw-split-tab');
      b.dataset.value = t; b.id = uid('tab');
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-controls', panel.id);
      return b;
    });
    tabs.append(...tabButtons);
    tabs.addEventListener('keydown', e => {
      const i = o.tasks.indexOf(current.task), n = o.tasks.length;
      const j = { ArrowRight: (i + 1) % n, ArrowLeft: (i - 1 + n) % n, Home: 0, End: n - 1 }[e.key];
      if (j === undefined) return;
      e.preventDefault(); changeTask(o.tasks[j]); tabButtons[j].focus();
    });

    // the viewer: map dropdown (and style) with the pager in the upper right corner
    const top = el('div', 'mw-compare-top');
    const picker = el('select', 'mw-place-select');
    picker.setAttribute('aria-label', 'Map');
    const styleSelect = el('select');
    const styleField = field('Style', styleSelect);
    const pager = el('div', 'mw-pager');
    const prev = button('‹ Prev', () => page(-1)); prev.setAttribute('aria-label', 'Previous map');
    const pos = el('span', 'mw-pos'); pos.setAttribute('aria-live', 'polite');
    const next = button('Next ›', () => page(1)); next.setAttribute('aria-label', 'Next map');
    pager.append(prev, pos, next);
    top.append(picker, styleField, pager);

    const row2 = el('div', 'mw-toolbar mw-compare-view');
    const modes = segmented('View', o.modes.map(m => [m, MODE_NAMES[m]]), m => { if (m !== g.mode) { g.mode = m; render(true); } });
    const amount = el('input'); amount.type = 'range'; amount.min = 0; amount.max = 100; amount.value = 50;
    const amountName = el('span', 'mw-field-name');
    const amountValue = el('output', 'mw-amount-value');
    const amountWrap = el('label', 'mw-field mw-amount');
    amountWrap.append(amountName, amount, amountValue);
    amount.addEventListener('input', () => g.setAmount(amount.value / 100));
    row2.append(modes, amountWrap, zoomControls(g, raw));
    const instructions = el('p', 'mw-map-tip');
    const hint = el('p', 'mw-sr'); hint.id = hintId;
    const plates = el('div', 'mw-plates mw-compare-grid');
    // 2026-12-10 comments: no "Modern maps © OpenStreetMap contributors" line under the plates; Credits, at the end of
    // the page, carries it with the style credits
    panel.append(top, row2, instructions, hint, plates);
    root.replaceChildren(tabs, panel);

    function reflectAmount() {
      const lens = g.mode === 'lens';
      const pct = Math.round(100 * (lens ? g.radius : g.amount));
      amount.min = lens ? 6 : 0; amount.max = lens ? 48 : 100; amount.value = pct;
      amountValue.textContent = pct + '%';
      amount.setAttribute('aria-valuetext', pct + ' percent');
      amountName.textContent = lens ? 'Lens size' : g.mode === 'swipe' ? 'Divider' : 'Input opacity';
    }
    g.listeners.push(reflectAmount);

    function counterpart(t, from) {
      const same = groups[t].find(e => e.c.sourceKey === from.sourceKey) ||
        groups[t].find(e => placeLabel(e.c) === placeLabel(from));
      return find(t, (same || groups[t][0]).id);
    }
    function changeTask(t) {
      if (t !== current.task) choose(counterpart(t, current));
    }
    function find(t, id) {
      const cands = data.filter(c => c.task === t);
      if (t === 'styles') return cands.find(c => key(c) === id && c.styleId === styleId) || cands.find(c => key(c) === id) || cands[0];
      return cands.find(c => key(c) === id) || cands[0];
    }
    function page(delta) {
      const list = groups[current.task], i = list.findIndex(e => e.id === key(current));
      choose(find(current.task, list[(i + delta + list.length) % list.length].id));
    }
    function choose(c, keepCamera) {
      if (!c) return;
      if (current.sourceKey !== c.sourceKey) { raw.x = raw.y = .5; raw.z = 1; }
      current = c;
      if (c.task === 'styles') styleId = c.styleId;
      if (!keepCamera) { g.x = g.y = .5; g.z = 1; }
      render(false);
    }
    picker.addEventListener('change', () => choose(find(current.task, picker.value)));
    styleSelect.addEventListener('change', () => { styleId = styleSelect.value; choose(find('styles', current.sourceKey), true); });

    function metrics(m) {
      const box = el('p', 'mw-metrics');
      const p = el('span'); p.append('PCK@2% ', el('b', '', m.pck2.toFixed(1) + '%'));
      p.title = m.hits + ' of ' + m.total + ' test points within 2% of the reference diagonal';
      const e = el('span'); e.append('Median error ', el('b', '', Number.isFinite(m.medianErrorPct) ? m.medianErrorPct.toFixed(2) + '%' : '—'));
      box.append(p, e);
      return box;
    }
    function plate(name, spec, extra) {
      const fig = el('figure', 'mw-plate' + (extra && extra.ours ? ' mw-ours' : ''));
      const ph = el('div', 'mw-plate-head');
      ph.append(el('span', 'mw-plate-name', name));
      fig.append(ph);
      const cell = makeMap(spec, g, hintId);
      g.cells.push(cell);
      fig.append(cell.mat);
      if (extra && extra.failure) cell.mat.append(el('span', 'mw-failure', extra.failure));
      if (extra && extra.metrics) fig.append(extra.metrics);
      plates.append(fig);
    }
    // Left to right: original input, reference, ground truth.
    function inputs(c, era, styled) {
      const fig = el('figure', 'mw-plate mw-inputs');
      const ph = el('div', 'mw-plate-head');
      ph.append(el('span', 'mw-plate-name', 'Inputs'));
      fig.append(ph);
      const thumb = (src, w, h, tag, alt) => {
        const box = el('div', 'mw-input-thumb');
        box.style.setProperty('--ratio', c.width / c.height);
        const im = el('img'); im.src = A(src); im.alt = alt; im.decoding = 'async'; im.draggable = false;
        if (w && h) { im.width = w; im.height = h; }
        const frame = el('div', 'mw-input-view');
        frame.setAttribute('role', 'group');
        frame.setAttribute('aria-label', alt + ZOOM_HINT);
        const camera = src === c.source ? raw : g;
        if (camera === raw) camera.fit(c.width / c.height, w / h);
        frame.append(im);
        box.append(el('span', 'mw-input-tag', tag), frame);
        navigateMap(frame, camera);
        camera.cells.push({ paint() {
          paintView(frame, camera);
          // object-fit centres the input scan in the reference-sized viewport.
          im.style.transform = 'translate(' + (50 * (1 - camera.z) + (0.5-camera.x)*100*camera.z*camera.fitX) +
            '%, ' + (50 * (1 - camera.z) + (0.5-camera.y)*100*camera.z*camera.fitY) + '%) scale(' + camera.z + ')';
        } });
        return box;
      };
      const year = y => (y ? ' · ' + y : '');
      fig.append(thumb(c.source, c.sourceWidth, c.sourceHeight, 'Input map' + year(c.sourceYear), 'Input map: ' + c.sourceLabel),
                 thumb(c.target, c.width, c.height, era ? 'Reference' + year(c.targetYear) : styled ? 'Modern · ' + c.style : 'Modern map',
                       'Reference: ' + (era ? c.targetLabel : styled ? 'modern map, ' + c.style + ' style' : 'modern map')));
      const credit = [attribution(c.sourceKey), era ? attribution(c.targetKey) : ''].filter(Boolean).join('; ');
      if (credit) fig.append(el('figcaption', 'mw-input-credit', credit));     // CC BY: next to the image
      plates.append(fig);
    }

    function render(modeOnly) {
      const c = current, era = c.task === 'historical', styled = c.task === 'styles';
      const list = groups[c.task], idx = list.findIndex(e => e.id === key(c));
      for (const b of tabButtons) {
        const on = b.dataset.value === c.task;
        b.setAttribute('aria-selected', String(on));
        b.tabIndex = on ? 0 : -1;
        if (on) panel.setAttribute('aria-labelledby', b.id);
      }
      modes.set(g.mode);
      root.dataset.task = c.task;
      root.dataset.style = styled ? c.styleId : '';
      if (!modeOnly) {
        picker.replaceChildren();
        picker.append(...list.map(e => new Option(e.label, e.id)));
        picker.value = key(c);
        pos.textContent = (idx + 1) + ' / ' + list.length;
        styleField.hidden = !styled;
        if (styled) {
          const opts2 = data.filter(x => x.task === 'styles' && x.sourceKey === c.sourceKey);
          styleSelect.replaceChildren(...opts2.map(x => new Option(x.style, x.styleId)));
          styleSelect.value = c.styleId;
        }
      }
      hint.textContent = MODE_HINTS[g.mode] + ZOOM_HINT;
      instructions.textContent = g.mode === 'swipe'
        ? 'Scroll to zoom. Drag the divider to compare, or drag elsewhere to pan.'
        : 'Scroll to zoom. Drag to pan. The reference and all four alignments move together.';
      g.cells = [];
      raw.cells = [];
      plates.replaceChildren();
      inputs(c, era, styled);
      const base = { width: c.width, height: c.height };
      const gt = Object.assign({}, base, { a: A(c.target), b: A(c.source), warpB: { width: c.sourceWidth, height: c.sourceHeight, matrix: c.groundTruth }, label: 'Ground truth alignment of ' + c.sourceLabel });
      plate('Ground truth', gt, {});
      for (const [id, name] of o.methods) {
        const m = c.methods[id];
        if (!m) continue;
        const ours = id === 'p1';
        if (m.matrix) {
          plate(name, Object.assign({}, base, { a: A(c.target), b: A(c.source), warpB: { width: c.sourceWidth, height: c.sourceHeight, matrix: m.matrix }, label: name + ' alignment of ' + c.sourceLabel }), { metrics: metrics(m.metrics), ours });
        } else {
          plate(name, Object.assign({}, base, { a: A(c.target), mode: 'single', label: name + ': no alignment, reference only' }),
            { metrics: metrics(m.metrics), ours, failure: 'No alignment' });
        }
      }
      g.update(); raw.update();
    }
    render(false);
    window.addEventListener('resize', () => g.update());
    return { group: g, choose(id) {
      const c = data.find(item => item.id === id);
      if (c) choose(c);
    } };
  }

  /* ---------------------------------------------------------------- map timelapses */

  function timelapse(root, opts) {
    const o = Object.assign({
      assetBase: '', city: null, cityIds: null, picker: true, autoplay: true, loop: true, strip: true,
      speed: true, zoom: false, caption: false, credits: false, heading: true, headingLevel: 3,
      // 2026-12-22: 1x plays at the old 1.5x (was hold 750 ms, blend 1350 ms); the speed menu scales these
      holdMs: 500, blendMs: 900, modern: true
    }, opts);
    const all = o.cities || [];
    const cities = o.cityIds ? o.cityIds.map(id => all.find(c => c.id === id)).filter(Boolean) : all;
    if (!cities.length) { root.textContent = 'The timelapse data could not be loaded.'; return null; }
    const A = p => (p ? o.assetBase + p : p);
    let city = cities.find(c => c.id === o.city) || cities[0];
    let frames = [], layers = [], position = 0, playing = false, raf = 0, token = 0, loaded = false, userPaused = false, visible = false;
    const changeListeners = [];
    const g = viewGroup('single');
    const hintId = uid('hint');
    root.classList.add('mw', 'mw-timelapse');

    // 2026-12-09: one dropdown of "City, Country · first year–last year" is the head (no title, no "City" field)
    const head = el('div', 'mw-tl-head');
    const cityLabel = c => {
      const ys = c.maps.slice().sort((a, b) => a.year - b.year);
      return c.name + ', ' + c.country + (ys.length ? ' · ' + labelOf(ys[0]) + '–' + labelOf(ys[ys.length - 1]) : '');
    };
    const citySelect = el('select', 'mw-place-select');
    citySelect.setAttribute('aria-label', 'City');
    for (const c of cities) citySelect.append(new Option(cityLabel(c), c.id));
    const title = heading(o.headingLevel, 'mw-case-title');
    head.append(o.picker && cities.length > 1 ? citySelect : title);
    citySelect.addEventListener('change', () => setCity(citySelect.value, true));

    const stack = el('div', 'mw-date-stack');
    const badge = el('div', 'mw-year-badge'); badge.setAttribute('aria-hidden', 'true');
    const cell = makeMap({ width: 16, height: 9, mode: 'single', label: 'Map timelapse' }, g, hintId);
    cell.box.replaceChildren(stack, badge);
    cell.box.classList.add('mw-tl-window');
    g.cells.push({ paint: () => paintView(cell.box, g) });

    const controls = el('div', 'mw-toolbar mw-tl-controls');
    const playBtn = button('Play', () => { if (playing) { userPaused = true; stop(); } else { userPaused = false; play(); } }, 'mw-play');
    const slider = el('input'); slider.type = 'range'; slider.min = 0; slider.step = 0.001; slider.value = 0;
    slider.setAttribute('aria-label', 'Map date');
    slider.className = 'mw-tl-slider';
    slider.addEventListener('pointerdown', () => { userPaused = true; stop(); });
    slider.addEventListener('input', () => { userPaused = true; stop(); paint(slider.valueAsNumber); });
    slider.addEventListener('keydown', e => {
      const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
      if (step || e.key === 'Home' || e.key === 'End') {
        e.preventDefault(); userPaused = true;
        seek(step ? clamp(Math.round(position) + step, 0, frames.length - 1) : e.key === 'Home' ? 0 : frames.length - 1);
      }
    });
    const speed = el('select');
    for (const [v, t] of [['.5', '½×'], ['1', '1×'], ['2', '2×']]) speed.append(new Option(t, v));
    speed.value = '1';
    controls.append(playBtn, slider);
    if (o.speed) controls.append(field('Speed', speed));
    if (o.zoom) controls.append(zoomControls(g));

    const strip = el('div', 'mw-date-strip');
    strip.setAttribute('role', 'group');
    strip.setAttribute('aria-label', 'Jump to a map date');
    // the map on screen: shown above the map only with o.caption (2026-12-09: off; its source is listed at the end of
    // the page), else read by screen readers only
    const caption = el('p', o.caption ? 'mw-tl-caption' : 'mw-sr');
    caption.setAttribute('aria-live', 'polite');
    const hint = el('p', 'mw-hint mw-sr'); hint.id = hintId;
    hint.textContent = 'Each date shows the same area after MapAligner aligned that map to the modern reference. Use the slider or the date buttons to move through time.' + ZOOM_HINT;
    const credits = el('p', 'mw-credits');
    // 2026-12-07: the caption of the map on screen (with its archive link) sits above the map, and the list of every
    // sheet's record (o.credits) is off by default: nothing is written under the strip.
    const parts = [];
    if (o.heading) parts.push(head);
    parts.push(caption);
    parts.push(cell.mat, controls);
    if (o.strip) parts.push(strip);
    parts.push(hint);   // 2026-12-10 comments: no credit line under the strip (Credits, at the end of the page)
    if (o.credits) parts.push(credits);
    root.replaceChildren(...parts);

    function labelOf(f) { return f.modern ? 'Today' : String(f.dateLabel || f.year); }
    function buildFrames() {
      const maps = city.maps.slice().sort((a, b) => a.year - b.year);
      frames = maps.map(m => Object.assign({}, m));
      if (o.modern) frames.push(Object.assign({}, city.anchor, { modern: true, title: 'Modern reference (OpenStreetMap)' }));
    }
    function loadFull(i) {
      const L = layers[i];
      if (!L || L.full || !loaded) return;
      L.full = true;
      const im = new Image();
      im.decoding = 'async';
      im.src = A(frames[i].image);
      const swap = () => { L.img.src = im.src; };
      if (im.decode) im.decode().then(swap).catch(() => { L.full = false; });
      else im.onload = swap;
    }
    function loadPreviews(force) {
      if (loaded && !force) return;
      loaded = true;
      for (const [i, L] of layers.entries()) {
        L.img.src = A(frames[i].preview || frames[i].image);
      }
      paint(position);
    }
    function setCity(id, user) {
      stop();
      city = cities.find(c => c.id === id) || cities[0];
      citySelect.value = city.id;
      buildFrames();
      cell.box.style.setProperty('--ratio', city.width / city.height);
      cell.box.setAttribute('aria-label', 'Map timelapse of ' + city.name + ', ' + labelOf(frames[0]) + ' to ' + labelOf(frames[frames.length - 1]));
      const dates = frames.filter(f => !f.modern);
      title.textContent = cityLabel(city);
      layers = frames.map((f, i) => {
        const layer = el('div', 'mw-date-layer');
        const img = el('img'); img.alt = ''; img.draggable = false; img.decoding = 'async';
        layer.append(img);
        return { layer, img, full: false, i };
      });
      stack.replaceChildren(...layers.map(L => L.layer));
      slider.max = frames.length - 1;
      strip.replaceChildren(...frames.map((f, i) => {
        const b = button(labelOf(f), () => { userPaused = true; seek(i); });
        b.title = f.title || '';
        return b;
      }));
      credits.textContent = 'Modern reference © OpenStreetMap contributors. Map sheets from ' +
        Array.from(new Set(dates.map(f => f.archive || archiveName(f.sourceKey)))).join(' and ') +
        ' (' + dates.map(f => labelOf(f) + ': ' + (f.sourceKey || '')).join('; ') + ').';
      g.x = g.y = .5; g.z = 1; g.update();
      position = 0;
      shownIndex = -1;      // 2026-12-09: else the badge, strip and caption kept the previous city's first date
      if (loaded) loadPreviews(true); else paint(0);
      if (user) userPaused = false;
      if (visible && shouldAutoplay()) play();
    }
    let shownIndex = -1;
    function paint(p) {
      if (!frames.length) return;
      position = clamp(p, 0, frames.length - 1);
      const lo = Math.floor(position), hi = Math.min(lo + 1, frames.length - 1), mix = position - lo;
      for (const L of layers) {
        const op = L.i === lo ? 1 : (L.i === hi && hi !== lo ? mix : 0);
        const s = op === 0 ? '0' : String(Math.round(op * 1000) / 1000);
        if (L.layer.style.opacity !== s) L.layer.style.opacity = s;
      }
      loadFull(lo); loadFull(hi);
      if (playing) loadFull(Math.min(hi + 1, frames.length - 1));
      if (Math.abs(slider.valueAsNumber - position) > 1e-4) slider.value = position;
      slider.style.setProperty('--progress', (frames.length > 1 ? 100 * position / (frames.length - 1) : 0) + '%');
      const between = mix > .02 && mix < .98;
      const shown = Math.round(position);
      slider.setAttribute('aria-valuetext', between ? labelOf(frames[lo]) + ' to ' + labelOf(frames[hi]) : labelOf(frames[shown]));
      if (shown !== shownIndex) {
        shownIndex = shown;
        const f = frames[shown];
        badge.textContent = labelOf(f);
        badge.classList.toggle('mw-modern', !!f.modern);
        [...strip.children].forEach((b, i) => b.setAttribute('aria-pressed', String(i === shown)));
        const b = strip.children[shown];
        if (b && strip.scrollWidth > strip.clientWidth) {
          const r = strip.getBoundingClientRect(), br = b.getBoundingClientRect();
          if (br.left < r.left) strip.scrollLeft += br.left - r.left - 8;
          else if (br.right > r.right) strip.scrollLeft += br.right - r.right + 8;
        }
        if (f.modern) caption.textContent = 'Today · modern map';
        else if (o.caption) caption.replaceChildren(labelOf(f) + ' · “' + f.title + '” · ',
          archiveLink(f.sourceKey, (f.archive || archiveName(f.sourceKey)) + ' ' + (f.sourceKey || '').split(':')[1]), withAttribution(f.sourceKey));
        else caption.textContent = labelOf(f) + ': ' + f.title;
        for (const fn of changeListeners) fn(shown, f);
      }
    }
    function setPlayUI() {
      playBtn.textContent = playing ? 'Pause' : 'Play';
      playBtn.setAttribute('aria-label', (playing ? 'Pause' : 'Play') + ' the map timelapse');
      playBtn.dataset.running = String(playing);
    }
    function stop() {
      token++; cancelAnimationFrame(raf); raf = 0; playing = false; setPlayUI();
    }
    function seek(target) {
      stop();
      const id = token;
      target = clamp(target, 0, frames.length - 1);
      const start = position, span = target - start;
      if (reducedMotion.matches || Math.abs(span) < .002) { paint(target); return; }
      const duration = Math.min(600, 220 + 70 * Math.abs(span)), t0 = performance.now();
      const tick = now => {
        if (id !== token) return;
        const t = clamp((now - t0) / duration, 0, 1);
        paint(start + span * smooth(t));
        if (t < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }
    function play() {
      if (!loaded) loadPreviews();
      stop();
      playing = true; setPlayUI();
      const id = token, lastIndex = frames.length - 1;
      if (position >= lastIndex) paint(0);
      let last = performance.now(), from = position, to = Math.floor(position) + 1, elapsed = 0;
      const tick = now => {
        if (id !== token) return;
        elapsed += Math.min(100, now - last) * Number(speed.value || 1);
        last = now;
        if (to > lastIndex) {
          if (elapsed >= o.holdMs * 2.4) { paint(0); from = 0; to = 1; elapsed = 0; }
        } else {
          const hold = Number.isInteger(from) ? o.holdMs : 0;
          const t = clamp((elapsed - hold) / (o.blendMs * (to - from)), 0, 1);
          paint(from + (to - from) * smooth(t));
          if (t >= 1) {
            from = to; to += 1; elapsed = 0;
            if (to > lastIndex && !o.loop) { stop(); return; }
          }
        }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }
    function shouldAutoplay() { return o.autoplay && !userPaused && !reducedMotion.matches; }

    buildFrames();
    setCity(city.id, false);
    whenNear(root, loadPreviews);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(entries => {
        for (const e of entries) {
          visible = e.isIntersecting;
          if (visible && shouldAutoplay() && !playing) play();
          else if (!visible && playing) stop();
        }
      }, { threshold: .35 }).observe(cell.box);
    }
    document.addEventListener('visibilitychange', () => { if (document.hidden && playing) stop(); });
    return {
      setPosition: p => { userPaused = true; if (playing) stop(); if (!loaded) loadPreviews(); paint(p); },
      seek: i => { userPaused = true; seek(i); },
      play: () => { userPaused = false; play(); },
      pause: () => { userPaused = true; stop(); },
      setCity: id => setCity(id, true),
      onChange: fn => changeListeners.push(fn),
      get frames() { return frames; },
      get city() { return city; },
      get position() { return position; }
    };
  }

  /* ---------------------------------------------------------------- map storytelling */

  const DATE_RE = /(\b(?:(?:\d{1,2} )?(?:January|February|March|April|May|June|July|August|September|October|November|December) )?(?:1\d{3}|20\d{2})\b)/g;

  // 2026-12-09: the markers are numbered in the order the places first appear in "What the aligned maps show" (the
  // second paragraph), so that its numbers read 1, 2, 3, ...; places it does not name follow in their data order.
  // Returns a copy of the story with every version's sites, the place links of both paragraphs and featuredSite renumbered.
  function storyInTextOrder(s) {
    const n = s.versions[0].sites.length, order = [];
    for (const m of s.paragraphs[1].matchAll(/\(#site-(\d+)\)/g)) { const i = Number(m[1]) - 1; if (i < n && !order.includes(i)) order.push(i); }
    for (let i = 0; i < n; i++) if (!order.includes(i)) order.push(i);
    const newIndex = []; order.forEach((old, k) => { newIndex[old] = k; });
    const relink = t => t.replace(/\(#site-(\d+)\)/g, (all, d) => (Number(d) - 1 < n ? '(#site-' + (newIndex[Number(d) - 1] + 1) + ')' : all));
    return Object.assign({}, s, {
      paragraphs: s.paragraphs.map(relink),
      featuredSite: newIndex[s.featuredSite || 0] === undefined ? 0 : newIndex[s.featuredSite || 0],
      versions: s.versions.map(v => (v.sites.length === n ? Object.assign({}, v, { sites: order.map(i => v.sites[i]) }) : v)),
      siteOrder: order
    });
  }
  // The story's year span and place, as the dropdown shows it: "Milan, Italy · 1890–1893"
  function storyLabel(s) { return s.city + ', ' + s.country + ' · ' + s.years; }

  // The text sources of every story, as one list per story at the end of the page (2026-12-09: the sources are no
  // longer under the story text); the [n] links of a story's text point here.
  function storySources(root, opts) {
    const o = Object.assign({ idPrefix: 'story-source', headingLevel: 4 }, opts);
    root.classList.add('mw', 'mw-story-sources-all');
    root.replaceChildren(...(o.stories || []).map(s => {
      const box = el('div', 'mw-story-sources-block');
      box.append(heading(o.headingLevel, 'mw-story-sources-title', storyLabel(s) + ': ' + s.title));
      const ol = el('ol', 'mw-story-sources');
      ol.append(...s.sources.map(([pub, t, url], i) => {
        const li = el('li'); li.id = o.idPrefix + '-' + s.id + '-' + (i + 1); li.tabIndex = -1;
        const a = el('a', '', t); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
        li.append(el('span', 'mw-publisher', pub + ' · '), a);
        return li;
      }));
      box.append(ol);
      return box;
    }));
    return root;
  }

  function story(root, opts) {
    const o = Object.assign({ assetBase: '', story: null, storyIds: null, picker: true, headingLevel: 3, sources: true,
                              sourcesIdPrefix: null, hint: true }, opts);
    const all = (o.stories || []).map(storyInTextOrder);
    const stories = o.storyIds ? o.storyIds.map(id => all.find(s => s.id === id)).filter(Boolean) : all;
    if (!stories.length) { root.textContent = 'The story data could not be loaded.'; return null; }
    const A = p => (p ? o.assetBase + p : p);
    let s = stories.find(x => x.id === o.story) || stories[0];
    let version = s.versions[0], selected = s.featuredSite || 0, maps = [];
    const prefix = uid('story');
    root.classList.add('mw', 'mw-story');

    // 2026-12-09: a dropdown of "City, Country · years" on top, the story's title under it (no kicker, no "Story" field)
    const head = el('div', 'mw-story-head');
    const select = el('select', 'mw-place-select');
    select.setAttribute('aria-label', 'Story');
    for (const x of stories) select.append(new Option(storyLabel(x), x.id));
    const kicker = el('p', 'mw-kicker');
    const title = heading(o.headingLevel, 'mw-case-title mw-story-title');
    if (o.picker && stories.length > 1) head.append(select); else head.append(kicker);
    select.addEventListener('change', () => { s = stories.find(x => x.id === select.value); version = s.versions[0]; selected = s.featuredSite || 0; render(); });

    const text = el('div', 'mw-story-text');
    const timeline = el('ol', 'mw-story-timeline');
    timeline.setAttribute('aria-label', 'Map dates and events in chronological order');
    const plates = el('div', 'mw-story-plates');
    const status = el('p', 'mw-sr'); status.setAttribute('role', 'status');
    // 2026-12-10: the timeline comes first, as the anchor of the story; pointing at a date lights up its sentence
    // (and, for a map's date, that map and the first place its sentence names). Later the same day (comments PDF):
    // pointing at a sentence or a map lights up its date and map, or its date and sentences, too. With o.hint false
    // the page says how in the panel's lead instead.
    const hint = el('p', 'mw-hint', 'Point at a date, a sentence or a map to light up what belongs together, or click a place to find it in the text and on the maps.');
    const sources = el('ol', 'mw-story-sources');
    const sourcesWrap = el('div', 'mw-story-sources-wrap');
    sourcesWrap.append(el('span', 'mw-story-sources-name', 'Sources'), sources);
    // 2026-12-09: with o.sourcesIdPrefix the sources are listed at the end of the page (storySources) and the [n] links
    // point there; otherwise they follow the text (2026-12-07)
    const ownSources = o.sources && !o.sourcesIdPrefix;
    root.replaceChildren(head, title, timeline);
    if (o.hint) root.append(hint);
    root.append(text);
    if (ownSources) root.append(sourcesWrap);
    root.append(plates, status);   // 2026-12-10 comments: no OpenStreetMap line under the maps (Credits, at the end)
    const sourceId = n => (o.sourcesIdPrefix ? o.sourcesIdPrefix + '-' + s.id + '-' + n : prefix + '-source-' + n);

    // places = false: the place links of the text are plain text (the "Historical context" paragraph names no marker).
    // 2026-12-10: every sentence is a span.mw-sentence with the years it names (data-years) and whether it is about
    // the modern map (data-modern), so that a timeline date can light it up; bold never spans two sentences.
    function paragraph(source, places) {
      const p = el('p');
      let first = true;
      for (const sentence of source.split(/(?<=[.!?](?:\[\^\d+\])*)\s+(?=[A-Z“"])/)) {
        const span = el('span', 'mw-sentence');
        span.dataset.years = (sentence.match(/\b(?:1\d{3}|20\d{2})\b/g) || []).join(' ');
        if (/\bmodern map\b|\btoday\b/i.test(sentence)) span.dataset.modern = 'true';
        inline(sentence, places, span);
        if (!first) p.append(' ');
        p.append(span);
        first = false;
      }
      return p;
    }
    function inline(source, places, host) {
      const p = host;
      for (const [i, part] of source.split('**').entries()) {
        const parent = i % 2 ? el('strong') : p;
        if (parent !== p) p.append(parent);
        const tokens = /\[([^\]]+)\]\(#site-(\d+)\)|\*([^*]+)\*|\[\^(\d+)\]/g;
        const appendText = value => value.split(DATE_RE).forEach((piece, n) => parent.append(n % 2 ? el('strong', 'mw-date', piece) : document.createTextNode(piece)));
        let offset = 0;
        for (const m of part.matchAll(tokens)) {
          appendText(part.slice(offset, m.index));
          if (m[4]) {
            const n = Number(m[4]), src = s.sources[n - 1] || ['', ''];
            const a = el('a', 'mw-cite', '[' + n + ']');
            a.href = '#' + sourceId(n);
            a.setAttribute('aria-label', 'Source ' + n + ': ' + src[0] + ', ' + src[1]);
            parent.append(' ', a);
          } else if (m[3]) parent.append(el('em', '', m[3]));
          else if (places === false) appendText(m[1]);
          else {
            const index = Number(m[2]) - 1;
            const b = button(m[1], () => pick(index), 'mw-place');
            b.dataset.site = index;
            b.dataset.number = index + 1;
            parent.append(b);
          }
          offset = m.index + m[0].length;
        }
        appendText(part.slice(offset));
      }
    }

    function labelPosition(points, index, w, h, width, height) {
      const [px, py] = points[index], gap = 18, pad = 4;
      function offsets(axis, size, extent, focus) {
        const choices = [pad, extent - size - pad, focus - size / 2];
        for (const pt of points) choices.push(pt[axis] + gap, pt[axis] - gap - size);
        return new Set(choices.map(v => Math.max(pad, Math.min(extent - size - pad, v))));
      }
      let best = { x: pad, y: pad, ex: px, ey: py }, lowest = Infinity;
      for (const x of offsets(0, w, width, px)) for (const y of offsets(1, h, height, py)) {
        const ex = Math.min(x + w, Math.max(px, x)), ey = Math.min(y + h, Math.max(py, y));
        const overlaps = points.filter(([a, b]) => a >= x - 15 && a <= x + w + 15 && b >= y - 15 && b <= y + h + 15).length;
        const cost = overlaps * 10000 + Math.abs(Math.hypot(ex - px, ey - py) - gap * 1.4) + .015 * Math.hypot(x + w / 2 - px, y + h / 2 - py);
        if (cost < lowest) { lowest = cost; best = { x, y, ex, ey }; }
      }
      return best;
    }

    // 2026-12-10: the plate head is the year alone ("Today" for the modern map): no "Map before ..." / "Modern
    // reference" and no caption under it; the boxes on the maps carry the text
    function storyMap(role, index) {
      const map = version[role], sites = version.sites;
      const fig = el('figure', 'mw-story-plate');
      fig.dataset.role = role;
      const ph = el('div', 'mw-story-plate-head');
      ph.append(el('b', '', map.year ? String(map.year) : 'Today'));
      // 2026-12-09: no archive record in the head (every map is listed under Map Credits); a CC BY map keeps its credit
      const keyMatch = /(mapwarper|wikimaps)[-_](\d+)/.exec(map.image || '');
      const credit = map.year && keyMatch ? attribution(keyMatch[1] + ':' + keyMatch[2]) : '';
      const frame = el('div', 'mw-story-frame');
      const img = el('img');
      img.src = A(map.image);
      img.alt = s.city + ', ' + (map.year ? 'map of ' + map.year : 'modern reference map');
      img.draggable = false; img.decoding = 'async'; img.loading = 'lazy';
      const overlay = el('div', 'mw-story-markers');
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('viewBox', '0 0 1000 1000');
      svg.setAttribute('preserveAspectRatio', 'none');
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('class', 'mw-story-lines');
      overlay.append(svg);
      const line = (cls) => { const l = document.createElementNS(ns, 'line'); l.setAttribute('class', cls); l.setAttribute('vector-effect', 'non-scaling-stroke'); svg.append(l); return l; };
      const stems = sites.map(() => line('mw-leader'));
      const dots = sites.map((site, i) => {
        const name = (site.labelByRole && site.labelByRole[role]) || site.name;
        const d = button(String(i + 1), () => pick(i), 'mw-site');
        d.setAttribute('aria-label', (map.year || 'Modern map') + ', marker ' + (i + 1) + ': ' + name);
        d.title = name;
        d.style.left = 100 * site.point[0] + '%';
        d.style.top = 100 * site.point[1] + '%';
        overlay.append(d);
        return d;
      });
      const leaders = [line('mw-outline'), line('mw-leader')];
      const callout = el('span', 'mw-callout');
      callout.setAttribute('aria-hidden', 'true');
      const cName = el('b'), cNote = el('span');
      callout.append(cName, cNote);
      overlay.append(callout);
      frame.append(img, overlay);
      fig.append(ph, frame);
      if (credit) fig.append(el('p', 'mw-input-credit', credit));
      plates.append(fig);

      function position() {
        const width = frame.clientWidth, height = frame.clientHeight;
        if (!width || !height) return;
        const points = [];
        for (const [i, site] of sites.entries()) {
          const x = width * site.point[0], y = height * site.point[1];
          let bx = x, by = y;
          for (const [px, py] of points) {
            const dist = Math.hypot(bx - px, by - py), clearance = (dots[i].offsetWidth || 24) + 3;
            if (dist < clearance && dist > 0) { bx = px + (bx - px) * clearance / dist; by = py + (by - py) * clearance / dist; }
          }
          points.push([bx, by]);
          dots[i].style.left = bx + 'px'; dots[i].style.top = by + 'px';
          stems[i].style.display = bx === x && by === y ? 'none' : '';
          stems[i].setAttribute('x1', 1000 * x / width); stems[i].setAttribute('y1', 1000 * y / height);
          stems[i].setAttribute('x2', 1000 * bx / width); stems[i].setAttribute('y2', 1000 * by / height);
        }
        const r = labelPosition(points, selected, callout.offsetWidth, callout.offsetHeight, width, height);
        callout.style.left = r.x + 'px'; callout.style.top = r.y + 'px';
        for (const l of leaders) {
          l.setAttribute('x1', 1000 * points[selected][0] / width); l.setAttribute('y1', 1000 * points[selected][1] / height);
          l.setAttribute('x2', 1000 * r.ex / width); l.setAttribute('y2', 1000 * r.ey / height);
        }
      }
      function select() {
        const site = sites[selected];
        cName.textContent = (site.labelByRole && site.labelByRole[role]) || site.label || site.name;
        cNote.textContent = site.notes[index];
        dots.forEach((d, i) => { if (i === selected) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current'); });
        position();
      }
      return { fig, frame, position, select };
    }

    // a click on a place or a marker: the reader's choice, kept when a lit date lets go
    function pick(i) { held = null; select_(i); }
    function select_(i) {
      selected = i;
      for (const b of text.querySelectorAll('.mw-place')) {
        if (Number(b.dataset.site) === selected) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
      }
      for (const m of maps) m.select();
      status.textContent = 'Labelled ' + version.sites[i].name + ' on all three maps.';
    }

    // What is lit belongs together: timeline dates, sentences and maps. From a date (st): its sentences, and for a
    // map's date that map and the first place its sentences name (shown on all three maps as a click would; the
    // reader's own choice comes back when the date lets go). 2026-12-10 comments: from a sentence, that sentence with
    // its dates and their maps; from a map, its date and sentences (neither moves the selected place).
    let lit = null, pinned = null, held = null, stops = [];
    const ROLES = ['before', 'after', 'modern'];
    function light(key, group) {
      if (lit && lit.key === key) return;
      unlight();
      const g = group || { stops: [key], sentences: key.sentences, roles: key.role ? [key.role] : [], place: !!key.role };
      lit = Object.assign({ key }, g);
      g.stops.forEach(st => st.btn.classList.add('mw-on'));
      g.sentences.forEach(x => x.classList.add('mw-lit'));
      g.roles.forEach(r => { const m = maps[ROLES.indexOf(r)]; if (m) m.fig.classList.add('mw-lit'); });
      if (g.place) {
        const place = g.sentences.map(x => x.querySelector('.mw-place')).find(Boolean);
        if (place) { if (held === null) held = selected; select_(Number(place.dataset.site)); }
      }
      if (!group) status.textContent = (key.year || 'Today') + ': ' + (key.sentences.map(x => x.textContent).join(' ') || key.text);
    }
    function unlight() {
      if (!lit) return;
      lit.stops.forEach(st => st.btn.classList.remove('mw-on'));
      root.querySelectorAll('.mw-lit').forEach(x => x.classList.remove('mw-lit'));
      lit = null;
    }
    function letGo(key) {
      if (!lit || lit.key !== key || pinned === key) return;
      unlight();
      if (pinned) { light(pinned); return; }
      if (held !== null) { const h = held; held = null; select_(h); }
    }
    function sentenceGroup(x) {
      const own = stops.filter(st => st.sentences.includes(x));
      return { stops: own, sentences: [x], roles: own.filter(st => st.role).map(st => st.role), place: false };
    }
    function mapGroup(role) {
      const own = stops.filter(st => st.role === role);
      return { stops: own, sentences: own.flatMap(st => st.sentences), roles: [role], place: false };
    }

    const resize = 'ResizeObserver' in window ? new ResizeObserver(() => maps.forEach(m => m.position())) : null;
    function render() {
      if (resize) resize.disconnect();
      select.value = s.id;
      kicker.textContent = storyLabel(s);
      title.textContent = s.title;
      lit = pinned = null; held = null;
      const contextP = paragraph(s.paragraphs[0], false), mapsP = paragraph(s.paragraphs[1], true);
      text.replaceChildren(
        heading(o.headingLevel + 1, 'mw-small-head', 'Historical Context'), contextP,
        heading(o.headingLevel + 1, 'mw-small-head', 'What the Aligned Maps Show'), mapsP);
      stops = [{ year: version.before.year, text: 'Map', role: 'before' }, ...s.events.map(([y, t]) => ({ year: y, text: t })),
                     { year: version.after.year, text: 'Map', role: 'after' }]
        .sort((a, b) => a.year - b.year || (a.role ? -1 : 1));
      stops.push({ year: null, text: 'Today’s map', role: 'modern' });
      const sentencesOf = st => [...(st.role ? mapsP : contextP).querySelectorAll('.mw-sentence')]
        .filter(x => (st.year ? x.dataset.years.split(' ').includes(String(st.year)) : x.dataset.modern === 'true'));
      timeline.replaceChildren(...stops.map(st => {
        const li = el('li', st.role ? 'mw-stop mw-stop-map' + (st.role === 'modern' ? ' mw-stop-today' : '') : 'mw-stop');
        const b = el('button', 'mw-stop-btn');
        b.type = 'button';
        b.setAttribute('aria-pressed', 'false');
        b.append(el('b', '', st.year ? String(st.year) : 'Today'), el('span', '', st.text));
        st.btn = b; st.sentences = sentencesOf(st);
        b.addEventListener('mouseenter', () => light(st));
        b.addEventListener('focus', () => light(st));
        b.addEventListener('mouseleave', () => letGo(st));
        b.addEventListener('blur', () => letGo(st));
        b.addEventListener('click', () => { pinned = pinned === st ? null : st; stops.forEach(x => x.btn.setAttribute('aria-pressed', String(x === pinned))); if (pinned) light(st); else letGo(st); });
        li.append(b);
        return li;
      }));
      plates.replaceChildren();
      maps = ROLES.map((role, i) => storyMap(role, i));
      for (const x of text.querySelectorAll('.mw-sentence')) {
        x.addEventListener('mouseenter', () => light(x, sentenceGroup(x)));
        x.addEventListener('mouseleave', () => letGo(x));
      }
      for (const m of maps) {
        m.fig.addEventListener('mouseenter', () => light(m.fig, mapGroup(m.fig.dataset.role)));
        m.fig.addEventListener('mouseleave', () => letGo(m.fig));
      }
      if (resize) maps.forEach(m => resize.observe(m.frame));
      if (ownSources) sources.replaceChildren(...s.sources.map(([pub, t, url], i) => {
        const li = el('li'); li.id = prefix + '-source-' + (i + 1); li.tabIndex = -1;
        const a = el('a', '', t); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
        li.append(el('span', 'mw-publisher', pub + ' · '), a);
        return li;
      }));
      select_(selected);
      requestAnimationFrame(() => maps.forEach(m => m.position()));
    }
    render();
    return { setStory: id => { s = stories.find(x => x.id === id) || s; version = s.versions[0]; selected = s.featuredSite || 0; render(); },
             get story() { return s; } };
  }

  /* ---------------------------------------------------------------- grouped columns */

  // A grouped column chart in SVG, laid out at the element's own width so that its text keeps its CSS size:
  // groups [{name, note}], series [{name, short, color}], values[s][g]. One y axis from 0 (o.yMax, ticks
  // o.yTicks), a value on every column cap (the best of each group in bold), a legend above, a tooltip on hover
  // and on keyboard focus (arrow keys move between columns), and the same numbers as a table below.
  // Visual fixes round: o.axisBreak = {low: [0, a], high: [b, max], lowTicks, highTicks, lowFrac} breaks the y axis
  // between a and b: the low range is compressed into lowFrac of the height, the high range gets the rest, and a
  // horizontal cut (two parallel smooth wavy lines with a gap) crosses the axis and every column at the break. A note
  // under the chart says where the axis is broken (o.breakNote, or a default; o.breakNote = false: no note).
  // 2026-12-07: o.gains = true (two series) draws, in each group, a dashed line at the first series' value and an arrow
  // up to the second's, labelled with the gain (+6.9); o.tableMode = 'hidden' keeps the table for screen readers only,
  // so that nothing is written under the chart.
  // 2026-12-17: a group's note (a grey second line under its name) is optional; without any, the bottom margin shrinks.
  // 2026-12-09: o.interactive = false draws a still chart: no hover highlight, no tooltip and no keyboard stepping
  // (the values are written on the columns anyway; the table stays for screen readers).
  // 2026-12-22: o.fitWidth = true shrinks the chart to its box when the box is narrower than o.minWidth (a phone), as a
  // half-screen window shows it, instead of scrolling it sideways.
  function groupedBars(root, opts) {
    const o = Object.assign({ yMax: 100, yTicks: [0, 20, 40, 60, 80, 100], yLabel: '', decimals: 1, label: 'Chart',
                              tableCaption: '', tableNote: '', minWidth: 600, axisBreak: null, breakNote: '', gains: false,
                              tableMode: 'details', barWidth: null, interactive: true, fitWidth: false }, opts);
    const AB = o.axisBreak ? Object.assign({ lowFrac: 0.17, gap: 16 }, o.axisBreak) : null;
    if (AB) {
      const lo = Math.min(...o.values.flat());
      if (lo < AB.high[0]) throw new Error('groupedBars: a value (' + lo + ') lies below the axis break');
    }
    const G = o.groups, S = o.series, V = o.values;
    const fmt = v => v.toFixed(o.decimals);
    const best = G.map((_, gi) => Math.max(...S.map((_, si) => V[si][gi])));
    root.classList.add('mw', 'mw-gbars');

    const legend = el('ul', 'mw-gbars-legend');
    S.forEach(s => {
      const li = el('li'), sw = el('span', 'mw-gbars-swatch');
      sw.style.background = s.color;
      sw.setAttribute('aria-hidden', 'true');
      li.append(sw, el('span', '', s.name));
      legend.append(li);
    });
    const scroller = el('div', 'mw-gbars-scroll');
    const stage = el('div', 'mw-gbars-stage');
    const svg = svgEl('svg', o.interactive ? { class: 'mw-gbars-svg', role: 'img', tabindex: '0', focusable: 'true' }
                                           : { class: 'mw-gbars-svg', role: 'img' });
    svg.setAttribute('aria-label', o.label + (o.interactive ? '. Use the arrow keys to read the columns one by one; the same numbers are in a table after the chart.'
                                                            : '. The same numbers are in a table after the chart.'));
    const tip = el('div', 'mw-gbars-tip');
    tip.setAttribute('aria-hidden', 'true');
    const status = el('p', 'mw-sr');
    status.setAttribute('aria-live', 'polite');
    stage.append(svg, tip);
    scroller.append(stage);

    // table view
    const hiddenTable = o.tableMode === 'hidden';
    const details = el(hiddenTable ? 'div' : 'details', hiddenTable ? 'mw-gbars-table mw-sr' : 'mw-gbars-table');
    if (!hiddenTable) details.append(el('summary', '', 'Show the numbers as a table'));
    const table = el('table');
    if (o.tableCaption) table.append(el('caption', '', o.tableCaption));
    const thead = el('thead'), hr = el('tr');
    const th0 = el('th', '', o.rowHeader || 'Training pairs'); th0.scope = 'col';
    hr.append(th0);
    for (const g of G) { const th = el('th', '', g.name); th.scope = 'col'; hr.append(th); }
    thead.append(hr);
    const tbody = el('tbody');
    S.forEach((s, si) => {
      const tr = el('tr'), th = el('th', '', s.name); th.scope = 'row';
      tr.append(th);
      G.forEach((group, gi) => {
        const td = el('td');
        const value = fmt(V[si][gi]) + (group.stdDev ? ' ± ' + fmt(group.stdDev[si]) : '');
        if (V[si][gi] === best[gi]) td.append(el('b', '', value)); else td.textContent = value;
        tr.append(td);
      });
      tbody.append(tr);
    });
    table.append(thead, tbody);
    details.append(table);
    if (o.tableNote) details.append(el('p', 'mw-gbars-note', o.tableNote));
    const breakNote = AB && o.breakNote !== false ? el('p', 'mw-gbars-break-note', o.breakNote || ('The y axis is broken between ' + AB.low[1] + ' and ' + AB.high[0] +
      ': 0–' + AB.low[1] + ' is compressed below the cut, so that ' + AB.high[0] + '–' + AB.high[1] + ' takes most of the height.')) : null;
    const note = o.legendNote ? [el('p', 'mw-gbars-legend-note', o.legendNote)] : [];
    root.replaceChildren(legend, ...note, scroller, status, ...(breakNote ? [breakNote] : []), details);

    let cols = [], active = -1, lastW = '', ts = 1;
    function render() {
      // 2026-12-22: laid out at the width divided by the text scale and drawn scaled up by it, so the chart's text,
      // margins and bars all grow with the page's text (the tooltip's position is scaled the same way)
      const box = scroller.clientWidth || 820;
      ts = textScale();
      const width = Math.max(o.minWidth, Math.round(box / ts));
      // 2026-12-22: shrink to the box rather than scroll; a shrunk chart is laid out compactly (o.barWidth[2], a narrower
      // left margin, room for the whole gain label right of each pair), since its text is drawn smaller
      const compact = o.fitWidth && width * ts > box;
      if (compact) ts = box / width;
      if (width + '|' + ts === lastW) return;
      lastW = width + '|' + ts;
      const narrow = width < 700;
      const H = narrow ? 360 : 400, m = { l: compact ? 60 : 72, r: 10, t: 34, b: G.some(g => g.note) ? 66 : 44 };   // no room for notes without any
      const pw = width - m.l - m.r, ph = H - m.t - m.b;
      const slot = pw / G.length, bw = o.barWidth ? (compact && o.barWidth[2] ? o.barWidth[2] : narrow ? o.barWidth[1] : o.barWidth[0]) : narrow ? 16 : 24;
      const gap = o.gains ? (compact ? 5 : narrow ? 6 : 10) : clamp((slot * (narrow ? 0.88 : 0.78) - S.length * bw) / (S.length - 1), 3, 16);
      const inner = S.length * bw + (S.length - 1) * gap;
      const gainRoom = o.gains ? (compact ? 48 : narrow ? 34 : 44) : 0;     // the gain arrow and its label, right of the pair
      // y scale: one linear range, or two around the break (high range on top, the cut, the compressed low range)
      let y = v => m.t + ph * (1 - v / o.yMax), yCut = null;
      if (AB) {
        const lh = (ph - AB.gap) * AB.lowFrac, hh = ph - AB.gap - lh;
        const [l0, l1] = AB.low, [h0, h1] = AB.high;
        yCut = m.t + hh + AB.gap / 2;
        y = v => v >= h0 ? m.t + hh * (1 - (v - h0) / (h1 - h0))
          : v <= l1 ? m.t + ph - lh * (v - l0) / (l1 - l0)
            : m.t + hh + AB.gap * (h0 - v) / (h0 - l1);
      }
      const ticks = AB ? [...AB.lowTicks, ...AB.highTicks] : o.yTicks;
      svg.setAttribute('viewBox', '0 0 ' + width + ' ' + H);
      svg.setAttribute('width', Math.round(width * ts)); svg.setAttribute('height', Math.round(H * ts));
      svg.classList.toggle('is-narrow', narrow);
      svg.classList.toggle('is-compact', compact);
      svg.replaceChildren();
      const grid = svgEl('g', { class: 'mw-gbars-grid' });
      for (const t of ticks) {
        grid.append(svgEl('line', { x1: m.l, x2: width - m.r, y1: y(t), y2: y(t) }));
        const tx = svgEl('text', { x: m.l - 10, y: y(t), class: 'mw-gbars-tick', 'text-anchor': 'end', 'dominant-baseline': 'middle' });
        tx.textContent = String(t);
        grid.append(tx);
      }
      const yl = svgEl('text', { class: 'mw-gbars-axis', 'text-anchor': 'middle', transform: 'translate(20 ' + (m.t + ph / 2) + ') rotate(-90)' });
      yl.textContent = o.yLabel;
      grid.append(yl);
      svg.append(grid);
      cols = [];
      G.forEach((g, gi) => {
        const x0 = m.l + slot * gi + (slot - inner - gainRoom) / 2;
        const name = svgEl('text', { x: m.l + slot * (gi + 0.5), y: H - m.b + 26, class: 'mw-gbars-group', 'text-anchor': 'middle' });
        name.textContent = g.name;
        svg.append(name);
        if (g.note) {
          const note = svgEl('text', { x: m.l + slot * (gi + 0.5), y: H - m.b + 48, class: 'mw-gbars-groupnote', 'text-anchor': 'middle' });
          note.textContent = g.note;
          svg.append(note);
        }
        S.forEach((s, si) => {
          const v = V[si][gi], x = x0 + si * (bw + gap), top = y(v), base = y(0), r = Math.min(4, (base - top) / 2);
          const path = svgEl('path', { class: 'mw-gbars-col', d: 'M' + x + ' ' + base + 'V' + (top + r) + 'Q' + x + ' ' + top + ' ' + (x + r) + ' ' + top +
            'H' + (x + bw - r) + 'Q' + (x + bw) + ' ' + top + ' ' + (x + bw) + ' ' + (top + r) + 'V' + base + 'Z' });
          path.style.fill = s.color;
          const peak = g.stdDev ? y(v + g.stdDev[si]) : top;
          const val = svgEl('text', { x: x + bw / 2, y: peak - 7, class: 'mw-gbars-value' + (v === best[gi] ? ' is-best' : ''), 'text-anchor': 'middle' });
          val.textContent = fmt(v);
          const hit = svgEl('rect', { class: 'mw-gbars-hit', x: x - gap / 2, y: m.t - 24, width: bw + gap, height: base - m.t + 24 });
          const k = cols.length;
          if (o.interactive) {
            hit.addEventListener('pointerenter', () => show(k, false));
            hit.addEventListener('pointerleave', () => { if (document.activeElement !== svg) hide(); });
            svg.append(path, val, hit);
          } else svg.append(path, val);
          if (g.stdDev) {
            const cx = x + bw / 2, cap = Math.min(6, bw / 4), bottom = y(v - g.stdDev[si]);
            svg.append(svgEl('path', { class: 'mw-gbars-error', d:
              'M' + cx + ' ' + peak + 'V' + bottom +
              'M' + (cx - cap) + ' ' + peak + 'h' + (2 * cap) +
              'M' + (cx - cap) + ' ' + bottom + 'h' + (2 * cap) }));
          }
          cols.push({ path, hit, x: x + bw / 2, top, gi, si, v });
        });
        if (o.gains && S.length === 2) {
          // the gap between the two series: a dashed line at the first value across both columns, an arrow from it up
          // to the second column's top, and the gain written beside the arrow
          const v0 = V[0][gi], v1 = V[1][gi], ya = y(v0), yb = y(v1), xr = x0 + inner, xa = xr + (narrow ? 7 : 9);
          const gain = svgEl('g', { class: 'mw-gbars-gain', 'aria-hidden': 'true' });
          gain.append(svgEl('line', { class: 'mw-gbars-gain-base', x1: x0 + bw, x2: xa + 4, y1: ya, y2: ya }),
                      svgEl('line', { class: 'mw-gbars-gain-arrow', x1: xa, x2: xa, y1: ya, y2: yb + 5 }),
                      svgEl('polygon', { class: 'mw-gbars-gain-head', points: [[xa, yb], [xa - 4.5, yb + 8], [xa + 4.5, yb + 8]].map(q => q.join(',')).join(' ') }));
          const t = svgEl('text', { class: 'mw-gbars-gain-label', x: xa + 6, y: (ya + yb) / 2, 'dominant-baseline': 'middle' });
          t.textContent = (v1 >= v0 ? '+' : '−') + fmt(Math.abs(v1 - v0));
          gain.append(t);
          svg.append(gain);
          cols[cols.length - 1].gainText = t.textContent;
        }
      });
      svg.append(svgEl('line', { class: 'mw-gbars-base', x1: m.l, x2: width - m.r, y1: y(0), y2: y(0) }));
      if (AB) {
        // the y axis line, and the cut across it and every column: a band of the background between two parallel
        // smooth waves (a sine sampled every 1.5 px, so the polylines read as curves)
        svg.append(svgEl('line', { class: 'mw-gbars-yaxis', x1: m.l, x2: m.l, y1: m.t, y2: y(0) }));
        const x0 = m.l - 9, x1 = width - m.r, amp = 2.4, wave = 32, half = 4, dx = 1.5;
        const wavy = dy => {
          const pts = [];
          for (let x = x0; x < x1 + dx; x += dx) {
            const xx = Math.min(x, x1);
            pts.push([+xx.toFixed(2), +(yCut + dy + amp * Math.sin(2 * Math.PI * (xx - x0) / wave)).toFixed(2)]);
          }
          return pts;
        };
        const upper = wavy(-half), lower = wavy(half);
        const band = svgEl('polygon', { class: 'mw-gbars-cut-band', points: upper.concat(lower.slice().reverse()).map(p => p.join(',')).join(' ') });
        const line = pts => svgEl('polyline', { class: 'mw-gbars-cut', points: pts.map(p => p.join(',')).join(' ') });
        const cut = svgEl('g', { class: 'mw-gbars-break', 'aria-hidden': 'true' });
        cut.append(band, line(upper), line(lower));
        svg.append(cut);
        if (o.interactive) for (const c of cols) svg.append(c.hit);      // keep the columns' hover targets on top of the cut
      }
      if (active >= 0) show(active, false);
    }
    function show(k, announce) {
      active = k;
      cols.forEach((c, i) => c.path.classList.toggle('is-active', i === k));
      const c = cols[k];
      tip.replaceChildren(el('strong', '', fmt(c.v) + (c.gainText ? ' (' + c.gainText + ')' : '')), el('span', '', S[c.si].name), el('span', '', G[c.gi].name));
      tip.style.left = c.x * ts + 'px';
      tip.style.top = c.top * ts + 'px';
      tip.classList.add('is-on');
      if (announce) status.textContent = G[c.gi].name + ', ' + S[c.si].name + ': ' + fmt(c.v) + (c.gainText ? ', ' + c.gainText : '');
    }
    function hide() {
      active = -1;
      cols.forEach(c => c.path.classList.remove('is-active'));
      tip.classList.remove('is-on');
    }
    if (o.interactive) svg.addEventListener('focus', () => show(active >= 0 ? active : 0, true));
    if (o.interactive) svg.addEventListener('blur', hide);
    if (o.interactive) svg.addEventListener('keydown', e => {
      const n = cols.length;
      let k = active < 0 ? 0 : active;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') k = (k + 1) % n;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') k = (k - 1 + n) % n;
      else if (e.key === 'Home') k = 0;
      else if (e.key === 'End') k = n - 1;
      else return;
      e.preventDefault();
      show(k, true);
    });
    render();
    if ('ResizeObserver' in window) new ResizeObserver(() => render()).observe(scroller);
    else window.addEventListener('resize', render);
    return { svg, table, render, show, columns: () => cols, breakNote };
  }

  /* ---------------------------------------------------------------- method overview panels */

  const SVG_NS = 'http://www.w3.org/2000/svg';
  function svgEl(tag, attrs) {
    const n = document.createElementNS(SVG_NS, tag);
    for (const k in attrs || {}) n.setAttribute(k, attrs[k]);
    return n;
  }
  // Decorates the page's own markup of the method figure (paper: "Overview of MapAligner") with the data of
  // viewer_data/method_panels.js: [data-method-coarse] gets the predicted and ground-truth boxes of (a), in fractions
  // of the image so that they scale with it. [data-method-video] holds the video of (b) (scripts/render_method_video.py):
  // it gets a play/pause button ([data-video-toggle]) and phase buttons ([data-video-phase] with data-t, the phase's
  // start in seconds) that follow the video and seek to their phase. Under prefers-reduced-motion the video does not
  // play by itself and keeps its poster; it also pauses while it is off screen.
  function methodPanels(root, opts) {
    const o = Object.assign({}, opts);
    const d = o.data;
    const out = {};

    const coarse = d && root.querySelector('[data-method-coarse]');
    if (coarse) {
      coarse.classList.add('mw-marked');
      const svg = svgEl('svg', { class: 'mw-box-marks', viewBox: '0 0 1 1', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
      for (const [k, cls] of [['gt', 'mw-box-gt'], ['pred', 'mw-box-pred']]) {
        const [x0, y0, x1, y1] = d.coarse[k];
        const r = svgEl('rect', { x: x0, y: y0, width: x1 - x0, height: y1 - y0, class: cls, 'vector-effect': 'non-scaling-stroke' });
        if (k === 'pred') { r.style.stroke = d.colors.llm; r.style.fill = d.colors.llm; }
        svg.append(r);
      }
      coarse.append(svg);
      out.coarse = svg;
    }

    const host = root.querySelector('[data-method-video]');
    if (host) out.video = methodVideo(host);
    return out;
  }

  function methodVideo(host) {
    const video = host.querySelector('video');
    if (!video) return null;
    const toggle = host.querySelector('[data-video-toggle]');
    const phases = [...host.querySelectorAll('[data-video-phase]')].map(b => ({ b, t: Number(b.dataset.t) }));
    const motion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
    let userPaused = motion.matches, visible = true;
    host.classList.add('mw-video');

    function sync() {
      const playing = !video.paused;
      if (toggle) {
        toggle.textContent = playing ? 'Pause' : 'Play';
        toggle.setAttribute('aria-label', (playing ? 'Pause' : 'Play') + ' the alignment video');
        toggle.classList.toggle('is-paused', !playing);
      }
    }
    function phase() {
      let k = -1;
      phases.forEach((p, i) => { if (video.currentTime + 0.05 >= p.t) k = i; });
      phases.forEach((p, i) => p.b.setAttribute('aria-current', String(i === k)));
    }
    function play() {
      const r = video.play();
      if (r && r.catch) r.catch(() => sync());
    }
    function update() {
      if (!userPaused && visible) { if (video.paused) play(); } else if (!video.paused) video.pause();
      sync();
    }
    if (motion.matches) { video.autoplay = false; video.removeAttribute('autoplay'); video.pause(); }
    if (toggle) toggle.addEventListener('click', () => { userPaused = !video.paused; update(); });
    for (const p of phases) {
      p.b.addEventListener('click', () => {
        video.currentTime = p.t;
        phase();
        if (video.paused && !motion.matches) { userPaused = false; update(); }
      });
    }
    const onMotion = () => { if (motion.matches) { userPaused = true; update(); } };
    if (motion.addEventListener) motion.addEventListener('change', onMotion);
    else if (motion.addListener) motion.addListener(onMotion);
    for (const ev of ['play', 'pause']) video.addEventListener(ev, sync);
    video.addEventListener('timeupdate', phase);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(entries => {
        visible = entries.some(e => e.isIntersecting);
        update();
      }, { rootMargin: '100px 0px' }).observe(video);
    }
    update();
    phase();
    return { video, toggle, phases: phases.map(p => p.b), update };
  }

  /* ---------------------------------------------------------------- feature similarity before / after fine-tuning */

  function fromBase64(s) {
    const bin = atob(s), out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  // Pillow's bicubic resampling of an 8-bit image (libImaging/Resample.c: a = -0.5, 22-bit fixed-point weights,
  // horizontal pass first, results clipped to 0..255), so that the heat maps match the paper figure's
  // heat_layer() bit for bit.
  const PIL_ONE = 4194304;   // 1 << 22
  function cubic(x) {
    const a = -0.5;
    if (x < 0) x = -x;
    if (x < 1) return ((a + 2) * x - (a + 3)) * x * x + 1;
    if (x < 2) return (((x - 5) * x + 8) * x - 4) * a;
    return 0;
  }
  function pilWeights(inSize, outSize) {
    const scale = inSize / outSize, filterscale = Math.max(scale, 1), support = 2 * filterscale;
    const ksize = Math.ceil(support) * 2 + 1, ss = 1 / filterscale;
    const bounds = new Int32Array(outSize * 2), kk = new Float64Array(outSize * ksize), k = new Float64Array(ksize);
    for (let xx = 0; xx < outSize; xx++) {
      const center = (xx + 0.5) * scale;
      let xmin = Math.trunc(center - support + 0.5);
      if (xmin < 0) xmin = 0;
      let xmax = Math.trunc(center + support + 0.5);
      if (xmax > inSize) xmax = inSize;
      xmax -= xmin;
      let ww = 0;
      for (let x = 0; x < xmax; x++) { const w = cubic((x + xmin - center + 0.5) * ss); k[x] = w; ww += w; }
      for (let x = 0; x < xmax; x++) {
        const v = ww !== 0 ? k[x] / ww : k[x];
        kk[xx * ksize + x] = v < 0 ? Math.trunc(-0.5 + v * PIL_ONE) : Math.trunc(0.5 + v * PIL_ONE);
      }
      bounds[2 * xx] = xmin; bounds[2 * xx + 1] = xmax;
    }
    return { ksize, bounds, kk };
  }
  const clip8 = v => { const q = Math.floor(v / PIL_ONE); return q < 0 ? 0 : q > 255 ? 255 : q; };
  const weightCache = {};
  // u8: n x n levels; returns the RGBA heat layer over box = [x0, y0, x1, y1] of the size x size upsampled view.
  function heatLayer(u8, n, size, box, lut) {
    const key = n + '>' + size;
    const wts = weightCache[key] || (weightCache[key] = pilWeights(n, size));
    const [bx0, by0, bx1, by1] = box, w = bx1 - bx0, h = by1 - by0;
    const tmp = new Uint8Array(n * w);
    for (let y = 0; y < n; y++) {
      for (let xx = bx0; xx < bx1; xx++) {
        const xmin = wts.bounds[2 * xx], xmax = wts.bounds[2 * xx + 1], o = xx * wts.ksize;
        let s = PIL_ONE / 2;
        for (let x = 0; x < xmax; x++) s += u8[y * n + x + xmin] * wts.kk[o + x];
        tmp[y * w + xx - bx0] = clip8(s);
      }
    }
    // vertical pass, one output row at a time (integer sums, so the summation order does not change the result)
    const out = new Uint8ClampedArray(w * h * 4), acc = new Float64Array(w);
    for (let yy = by0; yy < by1; yy++) {
      const ymin = wts.bounds[2 * yy], ymax = wts.bounds[2 * yy + 1], o = yy * wts.ksize, row = 4 * (yy - by0) * w;
      acc.fill(PIL_ONE / 2);
      for (let y = 0; y < ymax; y++) {
        const k = wts.kk[o + y], base = (y + ymin) * w;
        for (let x = 0; x < w; x++) acc[x] += tmp[base + x] * k;
      }
      for (let x = 0, i = row; x < w; x++, i += 4) {
        const u = 4 * clip8(acc[x]);
        out[i] = lut[u]; out[i + 1] = lut[u + 1]; out[i + 2] = lut[u + 2]; out[i + 3] = lut[u + 3];
      }
    }
    return { data: out, width: w, height: h };
  }

  function starPoints(cx, cy, r) {
    const pts = [];
    for (let i = 0; i < 10; i++) {
      const t = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r;
      pts.push((cx + rr * Math.cos(t)).toFixed(2) + ',' + (cy + rr * Math.sin(t)).toFixed(2));
    }
    return pts.join(' ');
  }

  // Interactive version of the paper's "Contrastive fine-tuning" figure: preset query points (stars, all alike) on the input
  // map; hovering selects the nearest, a click or tap keeps it, arrow keys step through them. The two panels show the
  // cosine similarity of the query's feature to every modern-map location, pre-trained and fine-tuned, with the
  // ground-truth match (ring) and the most similar location (square). Data: viewer_data/similarity_queries.js.
  function similarity(root, opts) {
    const o = Object.assign({ assetBase: '', map: 0 }, opts);
    const D = o.data;
    if (!D || !D.maps || !D.maps.length) { root.textContent = 'The similarity data could not be loaded.'; return null; }
    const A = p => o.assetBase + p;
    const lut = fromBase64(D.lut);
    const hintId = uid('hint');
    root.classList.add('mw', 'mw-sim');
    let mi = -1, active = 0, pinned = 0, locked = false, stars = [];
    const cache = new Map();

    const top = el('div', 'mw-toolbar mw-sim-tabs');
    const tabs = segmented('Map', D.maps.map((m, i) => [String(i), m.label]), v => setMap(Number(v)));
    top.append(tabs);
    // 2026-12-21 (fourth round): every frame is square, for every map and all three panels, and the map sits in it
    // letterboxed on the mat (the images run from 0.71 to 1.56 in height / width, so the three panels used to differ
    // in height and the widget's height changed from map to map). The image, heat canvas and marks share an inner
    // stage of the image's own shape (fitStage), centred in the frame.
    const FRAME_HW = 1;                 // frame height / width (the modern maps are crops of a square view)
    function panel(name, cls) {
      const fig = el('figure', 'mw-sim-panel ' + cls);
      const frame = el('div', 'mw-sim-frame'), stage = el('div', 'mw-sim-stage'), img = el('img');
      img.alt = ''; img.draggable = false; img.decoding = 'async';
      stage.append(img);
      frame.append(stage);
      fig.append(el('figcaption', 'mw-sim-head', name), frame);
      return { fig, frame, stage, img };
    }
    function fitStage(p, size) {        // as wide as the frame, or narrower so that the image fits its height
      p.stage.style.width = (100 * Math.min(1, FRAME_HW * size[0] / size[1])).toFixed(3) + '%';
    }
    const input = panel('Input map', 'mw-sim-input');
    const pre = panel('Pre-trained', 'mw-sim-pre');
    const ft = panel('Fine-tuned (Ours)', 'mw-sim-ft');
    ft.fig.classList.add('mw-ours');
    input.marks = svgEl('svg', { class: 'mw-sim-marks', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    input.stage.append(input.marks);
    input.frame.tabIndex = 0;
    input.frame.setAttribute('role', 'group');
    input.frame.setAttribute('aria-roledescription', 'query picker');
    input.frame.setAttribute('aria-describedby', hintId);
    for (const p of [pre, ft]) {
      p.canvas = el('canvas', 'mw-sim-heat');
      p.canvas.setAttribute('aria-hidden', 'true');
      p.marks = svgEl('svg', { class: 'mw-sim-marks', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
      p.ring = [svgEl('circle', { class: 'mw-mark-under' }), svgEl('circle', { class: 'mw-mark' })];
      p.square = [svgEl('rect', { class: 'mw-mark-under' }), svgEl('rect', { class: 'mw-mark' })];
      for (const n of [...p.ring, ...p.square]) { n.setAttribute('vector-effect', 'non-scaling-stroke'); p.marks.append(n); }
      p.stage.append(p.canvas, p.marks);
    }
    const panels = el('div', 'mw-sim-panels');
    panels.append(input.fig, pre.fig, ft.fig);

    // Legend: stars, ring, square and the colour bar (from the same colour table as the heat maps).
    const legend = el('ul', 'mw-sim-legend');
    const keySvg = (w, nodes) => { const s = svgEl('svg', { viewBox: '0 0 ' + w + ' 20', width: w, height: 20, 'aria-hidden': 'true' }); s.append(...nodes); return s; };
    // 2026-12-07: query points are star outlines (no fill); the selected one is filled with colour and larger.
    const starKey = [svgEl('polygon', { points: starPoints(10, 10.5, 8.5), class: 'mw-star-under' }), svgEl('polygon', { points: starPoints(10, 10.5, 8.5), class: 'mw-star' })];
    const li1 = el('li'); li1.append(keySvg(20, starKey), el('span', '', 'Query point'));
    const selKey = svgEl('polygon', { points: starPoints(12, 12, 11), class: 'mw-star is-selected-key' });
    const li0 = el('li'); li0.append(keySvg(24, [selKey]), el('span', '', 'Selected query'));
    li0.querySelector('svg').setAttribute('viewBox', '0 0 24 24'); li0.querySelector('svg').setAttribute('height', 24);
    const ringKey = [svgEl('circle', { cx: 10, cy: 10, r: 6.5, class: 'mw-mark-under' }), svgEl('circle', { cx: 10, cy: 10, r: 6.5, class: 'mw-mark' })];
    const li2 = el('li'); li2.append(keySvg(20, ringKey), el('span', '', 'Ground-truth match'));
    const sqKey = [svgEl('rect', { x: 2.5, y: 2.5, width: 15, height: 15, class: 'mw-mark-under' }), svgEl('rect', { x: 2.5, y: 2.5, width: 15, height: 15, class: 'mw-mark' })];
    const li3 = el('li'); li3.append(keySvg(20, sqKey), el('span', '', 'Predicted match: the most similar location'));
    const stops = [];
    for (let t = 0; t <= 10; t++) { const u = 4 * Math.round(25.5 * t); stops.push('rgb(' + lut[u] + ',' + lut[u + 1] + ',' + lut[u + 2] + ') ' + (10 * t) + '%'); }
    const bar = el('span', 'mw-colorbar'); bar.style.background = 'linear-gradient(to right, ' + stops.join(', ') + ')';
    bar.setAttribute('role', 'img'); bar.setAttribute('aria-label', 'Colour scale from blue (0, low similarity) through green and yellow to red (1, high similarity)');
    const li4 = el('li', 'mw-colorbar-key'); li4.append(el('span', '', 'Feature similarity'), el('span', 'mw-colorbar-end', '0'), bar, el('span', 'mw-colorbar-end', '1'));
    legend.append(li1, li0, li2, li3, li4);

    const pager = el('div', 'mw-pager mw-sim-pager');
    const prev = button('‹', () => setMap((mi - 1 + D.maps.length) % D.maps.length)); prev.setAttribute('aria-label', 'Previous map');
    const pos = el('span', 'mw-pos');
    const next = button('›', () => setMap((mi + 1) % D.maps.length)); next.setAttribute('aria-label', 'Next map');
    pager.append(prev, pos, next);
    // 2026-12-07: the page's lead above the widget holds the instruction and the takeaway; here the legend sits above
    // the panels, and nothing is written under them (the hint and the status are for screen readers).
    // 2026-12-22: no credit line above the legend any more (the user's request); the maps are public domain and are
    // listed in Credits at the end of the page.
    const status = el('p', 'mw-sr'); status.setAttribute('aria-live', 'polite');
    const hint = el('p', 'mw-sr', 'Arrow keys select a star. Click, tap or press Enter to pin it. Select it again or press Escape to unpin.');
    hint.id = hintId;
    root.replaceChildren(top, legend, panels, pager, status, hint);

    function heat(model) {
      const k = mi + '/' + active + '/' + model;
      if (cache.has(k)) { const v = cache.get(k); cache.delete(k); cache.set(k, v); return v; }
      const m = D.maps[mi];
      const img = heatLayer(fromBase64(m.queries[active].heat[model]), m.grid, m.view, m.contentBox, lut);
      cache.set(k, img);
      if (cache.size > 8) cache.delete(cache.keys().next().value);
      return img;
    }
    function paintStars() {
      const m = D.maps[mi], [w, h] = m.inputSize, r = 0.034 * Math.max(w, h);
      stars.forEach((s, j) => {
        const q = m.queries[j], on = j === active, pts = starPoints(q.query[0] * w, q.query[1] * h, on ? r * 1.7 : r);
        s.poly.setAttribute('points', pts);
        s.under.setAttribute('points', pts);
        s.group.classList.toggle('is-active', on);
        if (on) s.group.parentNode.append(s.group);   // draw the selected star last, on top
      });
    }
    function show(i) {
      const m = D.maps[mi], q = m.queries[i];
      active = i;
      paintStars();
      const [w, h] = m.modernSize, r = 0.03 * Math.max(w, h), sq = r + 0.011 * Math.max(w, h);
      for (const [p, model] of [[pre, 'pretrained'], [ft, 'finetuned']]) {
        const img = heat(model);
        const ctx = p.canvas.getContext ? p.canvas.getContext('2d') : null;
        if (ctx) {
          const id = ctx.createImageData(img.width, img.height);
          id.data.set(img.data);
          ctx.putImageData(id, 0, 0);
        }
        const [tx, ty] = q.truth, [px, py] = q.predicted[model];
        for (const c of p.ring) { c.setAttribute('cx', tx * w); c.setAttribute('cy', ty * h); c.setAttribute('r', r); }
        for (const s of p.square) { s.setAttribute('x', px * w - sq); s.setAttribute('y', py * h - sq); s.setAttribute('width', 2 * sq); s.setAttribute('height', 2 * sq); }
      }
      status.textContent = 'Query point ' + (i + 1) + ' of ' + m.queries.length + (locked ? ', pinned.' : '.');
      input.frame.classList.toggle('is-pinned', locked);
    }
    function toggleStar(i) {
      locked = !locked || pinned !== i;
      pinned = i;
      show(i);
    }
    function setMap(k) {
      if (k === mi) return;
      mi = k;
      const m = D.maps[mi];
      tabs.set(String(mi));
      pos.textContent = 'Map ' + (mi + 1) + ' of ' + D.maps.length;
      input.img.src = A(m.input); input.img.width = m.inputSize[0]; input.img.height = m.inputSize[1];
      fitStage(input, m.inputSize);
      input.img.alt = 'Input map: ' + m.label;
      input.marks.setAttribute('viewBox', '0 0 ' + m.inputSize[0] + ' ' + m.inputSize[1]);
      input.frame.setAttribute('aria-label', 'Input map, ' + m.label + ', with ' + m.queries.length + ' query points');
      const [cw, ch] = [m.contentBox[2] - m.contentBox[0], m.contentBox[3] - m.contentBox[1]];
      for (const p of [pre, ft]) {
        p.img.src = A(m.modern); p.img.width = m.modernSize[0]; p.img.height = m.modernSize[1];
        fitStage(p, m.modernSize);
        p.canvas.width = cw; p.canvas.height = ch;
        p.marks.setAttribute('viewBox', '0 0 ' + m.modernSize[0] + ' ' + m.modernSize[1]);
      }
      pre.img.alt = 'Modern map with the pre-trained feature similarity of the selected query';
      ft.img.alt = 'Modern map with the fine-tuned feature similarity of the selected query';
      input.marks.replaceChildren();
      stars = m.queries.map(q => {
        const group = svgEl('g', { class: 'mw-star-group' });
        const under = svgEl('polygon', { class: 'mw-star-under', 'vector-effect': 'non-scaling-stroke' });
        const poly = svgEl('polygon', { class: 'mw-star', 'vector-effect': 'non-scaling-stroke' });
        group.append(under, poly);
        input.marks.append(group);
        return { group, under, poly };
      });
      cache.clear();
      locked = false;
      pinned = 0;
      show(0);
    }
    function nearest(e) {
      const b = input.stage.getBoundingClientRect(), m = D.maps[mi];   // the image, not its letterboxed frame
      const x = (e.clientX - b.left) / b.width, y = (e.clientY - b.top) / b.height;
      let best = 0, bd = Infinity;
      m.queries.forEach((q, j) => { const dd = Math.hypot((q.query[0] - x) * b.width, (q.query[1] - y) * b.height); if (dd < bd) { bd = dd; best = j; } });
      return best;
    }
    input.frame.addEventListener('pointermove', e => { if (locked || mi < 0 || e.pointerType !== 'mouse') return; const i = nearest(e); if (i !== active) show(i); });
    input.frame.addEventListener('pointerleave', () => { if (mi >= 0 && active !== pinned) show(pinned); });
    input.frame.addEventListener('click', e => { if (mi >= 0) toggleStar(nearest(e)); });
    input.frame.addEventListener('keydown', e => {
      if (mi < 0) return;
      if (e.key === 'Enter' || e.key === ' ' || (locked && e.key === 'Escape')) {
        e.preventDefault(); toggleStar(active); return;
      }
      const n = D.maps[mi].queries.length;
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (step || e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        pinned = step ? (active + step + n) % n : e.key === 'Home' ? 0 : n - 1;
        show(pinned);
      }
    });
    whenNear(root, () => setMap(clamp(o.map, 0, D.maps.length - 1)));
    return { setMap: k => setMap(k), select: i => { pinned = i; show(i); }, get map() { return mi; }, get query() { return active; } };
  }

  /* ---------------------------------------------------------------- dataset viewer (visual fixes round) */

  // A small seeded random generator (mulberry32), so that a map's vertical jitter is the same on every load and the
  // ring of a highlighted map sits on its own circle.
  function seeded(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function niceLength(x) {          // the largest 1, 2 or 5 x 10^k at most x
    const p = Math.pow(10, Math.floor(Math.log10(x)));
    return [5, 2, 1].map(m => m * p).find(v => v <= x) || p;
  }
  function kmText(km) { return km >= 1 ? (Math.round(km * 10) / 10) + ' km' : Math.round(km * 1000) + ' m'; }

  // Interactive version of the paper's dataset span figure (paper/figures/dataset_span.pdf): every dated map of the
  // full dataset (opts.data = window.MAP_DATASET_VIEWER, scripts/export_dataset_viewer.py) as a circle at its year in
  // its country's row, the circle's area proportional to the map's bounding-box diagonal (capped at kmCap), drawn on a
  // canvas with the figure's colours, light fill and row jitter. Some maps are ringed: hovering, focusing or tapping
  // one shows a card like the paper's samples figure (map image and modern map with matching GCPs, a north arrow on
  // the map image and a scale bar on the modern map, and the metadata). Arrow keys step through the ringed maps.
  function datasetViewer(root, opts) {
    const o = Object.assign({ assetBase: '', initialKey: null, label: 'Dataset span' }, opts);
    const D = o.data;
    // 2026-12-09: every row is drawn again, the other countries' row (no continent, grey) included; the legend lists
    // the continents only (2026-12-07 had left the row out of the plot as well).
    const rows = D.rows, cards = D.cards;
    const shown = rows.reduce((n, r) => n + r.years.length, 0);
    root.classList.add('mw', 'mw-dv');
    const [Y0, Y1] = D.years;
    const TAB = { map: '#3E85C7', modern: '#674FA7', meta: '#E69137' };   // the paper samples figure's tab colours
    const SHORT = { 'United States': 'USA', 'United Kingdom': 'UK', 'Papua New Guinea': 'Papua N. G.', 'French Polynesia': 'Fr. Polynesia',
                    'Solomon Islands': 'Solomon Is.', 'South Africa': 'S. Africa', 'New Zealand': 'N. Zealand', 'Netherlands': 'Netherlands',
                    'Puerto Rico': 'Puerto Rico', 'Mozambique': 'Mozambique' };

    // vertical jitter of every circle, +-0.28 of a row, seeded per row
    const jit = rows.map((r, i) => { const rnd = seeded(1009 * (i + 1)); return r.years.map(() => (rnd() * 2 - 1) * 0.28); });

    // legend: continents (row bars and circle colours), circle sizes, the ring
    const legend = el('ul', 'mw-dv-legend');
    for (const c of D.continents) {
      const li = el('li'); const sw = el('span', 'mw-dv-swatch'); sw.style.background = c.color;
      li.append(sw, el('span', '', c.name)); legend.append(li);
    }
    const sizeLi = el('li', 'mw-dv-sizes');
    const sizeSvg = svgEl('svg', { width: 150, height: 22, viewBox: '0 0 150 22', class: 'mw-dv-size-svg', 'aria-hidden': 'true' });
    sizeLi.append(el('span', '', 'Bounding-box diagonal:'), sizeSvg);
    const ringLi = el('li');
    const ringSvg = svgEl('svg', { width: 22, height: 22, viewBox: '0 0 22 22', class: 'mw-dv-ring-svg', 'aria-hidden': 'true' });
    ringSvg.append(svgEl('circle', { cx: 11, cy: 11, r: 6.5, class: 'mw-dv-ring-under' }), svgEl('circle', { cx: 11, cy: 11, r: 6.5, class: 'mw-dv-ring-line' }));
    ringLi.append(ringSvg, el('span', '', 'Sample map: hover, focus or tap to open its card'));
    legend.append(sizeLi, ringLi);

    // plot: canvas of circles under an SVG of labels, axis and rings
    const plot = el('div', 'mw-dv-plot');
    const canvas = el('canvas', 'mw-dv-canvas');
    canvas.setAttribute('aria-hidden', 'true');
    const svg = svgEl('svg', { class: 'mw-dv-svg', role: 'group',
      'aria-label': o.label + ': ' + shown.toLocaleString('en-US') + ' dated maps by year and country; ' + cards.length + ' sample maps can be opened.' });
    plot.append(canvas, svg);
    const status = el('p', 'mw-sr');
    status.setAttribute('aria-live', 'polite');

    // card
    const card = el('div', 'mw-dv-card');
    const head = el('div', 'mw-dv-card-head');
    const title = el('h4', 'mw-dv-card-title');
    const pos = el('span', 'mw-pos');
    // 2026-12-21 (fourth round): arrow buttons as on the similarity widget's pager (were "‹ Previous" / "Next ›"), so
    // every sample's title fits on the title's line beside them at desktop widths (see reserveHeights)
    const prev = button('‹', () => step(-1), 'mw-dv-prev');
    const next = button('›', () => step(1), 'mw-dv-next');
    prev.setAttribute('aria-label', 'Previous sample map'); next.setAttribute('aria-label', 'Next sample map');
    prev.title = 'Previous sample map'; next.title = 'Next sample map';
    const nav = el('div', 'mw-dv-nav'); nav.append(prev, pos, next);
    head.append(title, nav);
    function panel(kind, label) {
      const fig = el('figure', 'mw-dv-panel mw-dv-' + kind);
      const tab = el('figcaption', 'mw-dv-tab', label); tab.style.background = TAB[kind];
      const frame = el('div', 'mw-dv-frame'); frame.style.borderColor = TAB[kind];
      const s = svgEl('svg', { class: 'mw-dv-img', preserveAspectRatio: 'xMidYMid meet' });
      const img = svgEl('image', { x: 0, y: 0, preserveAspectRatio: 'none' });
      const dots = svgEl('g', { class: 'mw-dv-dots' });
      const extra = svgEl('g', { class: 'mw-dv-extra' });
      s.append(img, dots, extra); frame.append(s); fig.append(tab, frame);
      const camera = viewGroup('single');
      const panel = { fig, frame, svg:s, img, dots, extra, camera, kind };
      frame.setAttribute('role', 'group');
      frame.setAttribute('aria-label', label + ZOOM_HINT);
      navigateMap(frame, camera);
      const controls = zoomControls(camera);
      controls.setAttribute('aria-label', label + ' zoom');
      fig.append(controls);
      camera.cells.push({ paint: () => drawSample(panel) });
      return panel;
    }
    const pMap = panel('map', 'Map image'), pModern = panel('modern', 'Modern map');
    const pair = el('div', 'mw-dv-pair'); pair.append(pMap.fig, pModern.fig);
    const metaBox = el('div', 'mw-dv-meta');
    const metaTab = el('div', 'mw-dv-tab', 'Metadata'); metaTab.style.background = TAB.meta;
    const dl = el('dl'); metaBox.style.borderColor = TAB.meta;
    metaBox.append(metaTab, dl);
    card.append(head, pair, metaBox);

    const body = el('div', 'mw-dv-body');
    body.append(plot, card);
    root.replaceChildren(legend, body, status);

    let sel = Math.max(0, cards.findIndex(c => c.key === o.initialKey)), hover = -1, geo = null, rings = [], top = null;

    function layout() {
      const W = Math.max(280, plot.clientWidth || 600);
      const narrow = W < 560;
      const s = textScale();          // 2026-12-22: labels, rows, label column and axis grow with the page's text
      const rowH = (narrow ? 13 : 16.5) * s, fs = (narrow ? 11.5 : 14) * s;
      const labelW = (narrow ? 86 : 132) * s, top = 8, padX = 6;
      const plotW = W - labelW - 4;
      const rMax = Math.min(0.38 * rowH, 0.012 * plotW);
      const plotH = rows.length * rowH + 2 * top;
      const axisH = (narrow ? 44 : 50) * s;
      const H = plotH + axisH;
      const px = y => labelW + padX + (y - Y0) / (Y1 - Y0) * (plotW - 2 * padX);
      const rowY = i => top + (i + 0.5) * rowH;
      const rad = km => Math.max(0.6, rMax * Math.sqrt(Math.min(km, D.kmCap) / D.kmCap));
      geo = { W, H, rowH, fs, labelW, top, plotW, plotH, px, rowY, rad, narrow };
      return geo;
    }

    function drawCanvas() {
      const g = geo, dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(g.W * dpr); canvas.height = Math.round(g.plotH * dpr);
      canvas.style.width = g.W + 'px'; canvas.style.height = g.plotH + 'px';
      const ctx = canvas.getContext('2d');
      if (!ctx || !ctx.arc) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, g.W, g.plotH);
      ctx.lineWidth = 0.45;
      rows.forEach((r, i) => {
        ctx.fillStyle = r.color; ctx.strokeStyle = r.color;
        for (let k = 0; k < r.years.length; k++) {
          const x = g.px(r.years[k]), y = g.rowY(i) + jit[i][k] * g.rowH, rr = g.rad(r.diags[k]);
          ctx.beginPath(); ctx.arc(x, y, rr, 0, 2 * Math.PI);
          ctx.globalAlpha = 0.12; ctx.fill();
          ctx.globalAlpha = 0.55; ctx.stroke();
        }
      });
      ctx.globalAlpha = 1;
      canvas.drawn = rows.reduce((s, r) => s + r.years.length, 0);
    }

    function drawSvg() {
      const g = geo;
      svg.setAttribute('viewBox', '0 0 ' + g.W + ' ' + g.H);
      svg.setAttribute('width', g.W); svg.setAttribute('height', g.H);
      plot.style.height = g.H + 'px';
      const parts = [];
      // row rules, continent bars, row labels
      rows.forEach((r, i) => {
        const y0 = g.top + i * g.rowH;
        if (i) parts.push(svgEl('line', { class: 'mw-dv-rule', x1: g.labelW, x2: g.labelW + g.plotW, y1: y0, y2: y0 }));
        parts.push(svgEl('rect', { x: g.labelW - 6, y: y0 + 1, width: 3.5, height: g.rowH - 2, fill: r.color }));
        const t = svgEl('text', { class: 'mw-dv-row-label', x: g.labelW - 10, y: g.rowY(i), 'font-size': g.fs });
        t.textContent = g.narrow ? (SHORT[r.label] || r.label) : r.label;
        parts.push(t);
      });
      parts.push(svgEl('rect', { class: 'mw-dv-frame-line', x: g.labelW, y: 0.5, width: g.plotW, height: g.plotH - 1 }));
      // year axis: ticks every 100 years (every 200 on narrow screens), and its title
      for (let v = 1400; v <= 2000; v += g.narrow ? 200 : 100) {
        const x = g.px(v);
        parts.push(svgEl('line', { class: 'mw-dv-tick', x1: x, x2: x, y1: g.plotH, y2: g.plotH + 5 }));
        const t = svgEl('text', { class: 'mw-dv-tick-label', x, y: g.plotH + 8, 'font-size': g.fs });
        t.textContent = String(v); parts.push(t);
      }
      const at = svgEl('text', { class: 'mw-dv-axis-title', x: g.labelW + g.plotW / 2, y: g.H - 4, 'font-size': g.fs + 1 });
      at.textContent = 'Year the map shows'; parts.push(at);
      // rings of the sample maps
      const ringLayer = svgEl('g', { class: 'mw-dv-rings' });
      rings = cards.map((c, i) => {
        const x = g.px(c.year), y = g.rowY(c.row) + jit[c.row][c.index] * g.rowH, r = Math.max(g.rad(c.diagKm) + 2.5, 5.5);
        const grp = svgEl('g', { class: 'mw-dv-ring', role: 'button', tabindex: '-1',
          'aria-label': c.place + ', ' + c.year + ' (' + c.country + '): open its card' });
        grp.append(svgEl('circle', { cx: x, cy: y, r: r + 6, class: 'mw-dv-ring-hit' }),
                   svgEl('circle', { cx: x, cy: y, r, class: 'mw-dv-ring-under' }),
                   svgEl('circle', { cx: x, cy: y, r, class: 'mw-dv-ring-line' }));
        grp.addEventListener('focus', () => { if (sel !== i) select(i, false); });
        grp.addEventListener('keydown', onKey);
        ringLayer.append(grp);
        return { grp, x, y, r };
      });
      parts.push(ringLayer);
      // the selected ring drawn once more on top of all rings (the rings themselves keep their DOM order: moving a ring
      // while it has the focus, or between mousedown and mouseup, would blur it and swallow the click)
      top = { under: svgEl('circle', { class: 'mw-dv-ring-under' }), line: svgEl('circle', { class: 'mw-dv-ring-line' }) };
      const topG = svgEl('g', { class: 'mw-dv-ring mw-dv-ring-top is-selected', 'aria-hidden': 'true' });
      topG.append(top.under, top.line);
      parts.push(topG);
      svg.replaceChildren(...parts);
      // size key: the circles of 1, 10 and 50 km at the plot's scale
      const kparts = []; let kx = 2;
      for (const km of D.sizeKey) {
        const r = g.rad(km);
        kparts.push(svgEl('circle', { cx: kx + r, cy: 11, r, class: 'mw-dv-size-circle' }));
        const t = svgEl('text', { x: kx + 2 * r + 3, y: 11, class: 'mw-dv-size-label' }); t.textContent = km + ' km';
        kparts.push(t); kx += 2 * r + 46;
      }
      sizeSvg.replaceChildren(...kparts);
      mark();
    }

    function mark() {
      rings.forEach((rg, i) => {
        rg.grp.classList.toggle('is-selected', i === sel);
        rg.grp.classList.toggle('is-hover', i === hover && i !== sel);
        rg.grp.setAttribute('tabindex', i === sel ? '0' : '-1');
        rg.grp.setAttribute('aria-pressed', String(i === sel));
      });
      const rs = rings[sel];
      if (top && rs) for (const c of [top.under, top.line]) { c.setAttribute('cx', rs.x); c.setAttribute('cy', rs.y); c.setAttribute('r', rs.r); }
    }

    function nearest(ev, maxD) {
      const b = svg.getBoundingClientRect();
      const sx = geo.W / (b.width || geo.W), sy = geo.H / (b.height || geo.H);
      const x = (ev.clientX - b.left) * sx, y = (ev.clientY - b.top) * sy;
      let best = -1, bd = maxD;
      rings.forEach((rg, i) => { const d = Math.hypot(rg.x - x, rg.y - y) - rg.r; if (d < bd) { bd = d; best = i; } });
      return best;
    }
    svg.addEventListener('pointermove', ev => {
      if (ev.pointerType === 'touch') return;
      const i = nearest(ev, 14);
      svg.classList.toggle('is-pointing', i >= 0);
      if (i !== hover) { hover = i; show(i >= 0 ? i : sel); mark(); }
    });
    svg.addEventListener('pointerleave', () => { if (hover >= 0) { hover = -1; show(sel); mark(); } svg.classList.remove('is-pointing'); });
    svg.addEventListener('click', ev => {
      const i = nearest(ev, ev.pointerType === 'touch' ? 26 : 14);
      if (i >= 0) select(i, 'click');      // the clicked ring takes the focus, so the arrow keys go on from it
    });
    function onKey(ev) {
      const k = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[ev.key];
      if (k) { ev.preventDefault(); step(k, true); }
      else if (ev.key === 'Home' || ev.key === 'End') { ev.preventDefault(); select(ev.key === 'Home' ? 0 : cards.length - 1, true); }
    }
    function step(k, focus) { select((sel + k + cards.length) % cards.length, focus); }
    function select(i, focus) {
      sel = i; hover = -1; show(i); mark();
      if (focus && rings[i] && rings[i].grp.focus) rings[i].grp.focus(focus === 'click' ? { preventScroll: true } : undefined);
      status.textContent = 'Showing ' + cards[i].place + ', ' + cards[i].year + '.';
    }

    function paintPanel(p, img, pts, c) {
      const [w, h] = img.size;
      const changed = p.sample !== c;
      p.points = pts;
      p.sample = c;
      p.svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
      p.img.setAttribute('width', w); p.img.setAttribute('height', h);
      if (changed) {
        p.img.setAttribute('href', o.assetBase + img.src);
        p.dots.replaceChildren(...pts.map((q, k) => svgEl('circle', {
          fill:D.gcpColors[k % D.gcpColors.length], class:'mw-dv-gcp' })));
      }
      const fw = p.frame.clientWidth || 260, fh = p.frame.clientHeight || 240;
      p.unit = Math.max(w / fw, h / fh);
      p.camera.fit(fw / fh, w / h);
      p.drawnZoom = null;
      if (changed) p.camera.reset(); else p.camera.update();
    }

    function drawSample(p) {
      const { kind, unit:u, sample:c, camera } = p;
      if (!c) return;
      const [w,h] = c[kind].size, { x, y, z } = camera;
      const dx = (.5 - x * z) * w, dy = (.5 - y * z) * h;
      paintView(p.frame, camera);
      p.img.setAttribute('transform', 'matrix(' + [z, 0, 0, z, dx, dy].join(' ') + ')');
      p.points.forEach(([px, py], k) => {
        const dot = p.dots.children[k];
        dot.setAttribute('cx', px * w * z + dx);
        dot.setAttribute('cy', py * h * z + dy);
        if (p.drawnZoom === null) {
          dot.setAttribute('r', 6.5 * u);
          dot.setAttribute('stroke-width', 2 * u);
        }
      });
      if (p.drawnZoom === z || (kind === 'map' && p.drawnZoom !== null)) return;
      p.drawnZoom = z;
      const ex = [];
      if (kind === 'map') {
        // north arrow in the upper right corner: c.north is north on the map image (x right, y down)
        const cx = w - 24 * u, cy = 24 * u, [nx, ny] = c.north, L = 13 * u;
        ex.push(svgEl('circle', { cx, cy, r: 19 * u, class: 'mw-dv-badge' }));
        const tip = [cx + nx * L, cy + ny * L], tail = [cx - nx * L, cy - ny * L], px_ = -ny, py_ = nx;
        ex.push(svgEl('line', { x1: tail[0], y1: tail[1], x2: cx + nx * (L - 5 * u), y2: cy + ny * (L - 5 * u), class: 'mw-dv-north', 'stroke-width': 2.2 * u }));
        ex.push(svgEl('polygon', { class: 'mw-dv-north-head', points: [tip, [tip[0] - nx * 8 * u + px_ * 5 * u, tip[1] - ny * 8 * u + py_ * 5 * u],
          [tip[0] - nx * 8 * u - px_ * 5 * u, tip[1] - ny * 8 * u - py_ * 5 * u]].map(q => q.join(',')).join(' ') }));
        const t = svgEl('text', { x: cx - nx * (L + 0.5 * u) - px_ * 8 * u, y: cy - ny * (L + 0.5 * u) - py_ * 8 * u, class: 'mw-dv-north-n', 'font-size': 11 * u });
        t.textContent = 'N'; ex.push(t);
      } else {
        // scale bar in the lower left corner, about a third of the image width
        const km = niceLength(0.32 * c.kmPerWidth / z), len = km / c.kmPerWidth * w * z;
        const x0 = 10 * u, y0 = h - 12 * u, bh = 5 * u;
        ex.push(svgEl('rect', { x: x0 - 5 * u, y: y0 - 19 * u, width: len + 10 * u, height: 26 * u, rx: 3 * u, class: 'mw-dv-badge' }));
        ex.push(svgEl('rect', { x: x0, y: y0 - bh, width: len / 2, height: bh, class: 'mw-dv-bar-dark' }));
        ex.push(svgEl('rect', { x: x0 + len / 2, y: y0 - bh, width: len / 2, height: bh, class: 'mw-dv-bar-light', 'stroke-width': u }));
        const t = svgEl('text', { x: x0 + len / 2, y: y0 - bh - 3 * u, class: 'mw-dv-bar-label', 'font-size': 11 * u });
        t.textContent = kmText(km); ex.push(t);
        p.svg.dataset.scaleKm = String(km);
      }
      p.extra.replaceChildren(...ex);
    }

    // The card's text for sample i (title, position, metadata), without touching the images.
    function fillText(i) {
      const c = cards[i];
      title.textContent = c.place + ', ' + c.year;
      pos.textContent = 'Map ' + (i + 1) + ' of ' + cards.length;
      // 2026-12-10: short fields first, two by two (Place / Year, Country / Continent, ...), and the one that wraps
      // (Repository) last over the full width, so a two-line value no longer opens an empty line in the other column
      const fields = [['Place', c.place], ['Year', String(c.year)], ['Country', c.country], ['Continent', c.continent],
        ['Map Type', c.mapType], ['Map Extent', c.extentKm[0].toFixed(1) + ' × ' + c.extentKm[1].toFixed(1) + ' km'],
        ['Rotation to North', c.rotation + '°'], ['GCPs', c.gcpCount + ' (' + c.gcps.length + ' drawn)'],
        ['Repository', c.repository + ', record ' + c.record]];
      if (attribution(c.key)) fields.push(['Image Credit', attribution(c.key)]);   // CC BY: next to the image (full width, last)
      // one group per field (dt and dd in a div), in a grid of as many columns as fit: a long value wraps inside its
      // own group instead of running into the next field (2026-12-09: "Urban/Street Map" overlapped on Cairo 1920)
      dl.replaceChildren(...fields.map(([k, v]) => {
        const dd = el('dd', '', v);
        if (k === 'Repository') dd.replaceChildren(archiveLink(c.key, v));     // the map's archive page
        const grp = el('div', 'mw-dv-field' + (k === 'Repository' || k === 'Image Credit' ? ' mw-dv-field-wide' : '')); grp.append(el('dt', '', k), dd);
        return grp;
      }));
      card.dataset.key = c.key;
    }

    function show(i) {
      const c = cards[i];
      fillText(i);
      paintPanel(pMap, c.map, c.gcps.map(q => [q[0], q[1]]), c);
      paintPanel(pModern, c.modern, c.gcps.map(q => [q[2], q[3]]), c);
      pMap.img.setAttribute('aria-label', 'Map image: ' + c.title);
      pModern.img.setAttribute('aria-label', 'Modern map of the same area');
    }

    // 2026-12-21: one card size for every sample. A long place name pushes Previous / Next onto a second line and a long
    // repository name or an image credit adds a metadata line, so the card used to grow and shrink (up to 48 px) while
    // stepping through the samples, moving the page below it. The card gets, as min-height, the height of the tallest
    // sample's card at the current width (measured with each sample's text; the images have a fixed frame), so the
    // shorter ones are padded at the bottom.
    // Fourth round: Previous / Next stay on the title's line only if every sample's title fits there at the current
    // width; otherwise they go on their own row under the title for every sample (mw-dv-nav-below). Before, only the
    // long names (Noord-Hollandsche polder, 1885; at narrower widths more) pushed them down, so the buttons jumped while
    // stepping through. The title also keeps the height of the tallest title, so the images never move either.
    function reserveHeights() {
      card.style.minHeight = '';
      title.style.minHeight = '';
      card.classList.remove('mw-dv-nav-below');
      let below = false;
      for (let i = 0; i < cards.length && !below; i++) {
        fillText(i);
        below = nav.getBoundingClientRect().top >= title.getBoundingClientRect().bottom - 1;
      }
      card.classList.toggle('mw-dv-nav-below', below);
      let ch = 0, th = 0;
      for (let i = 0; i < cards.length; i++) {
        fillText(i);
        th = Math.max(th, title.getBoundingClientRect().height || 0);
      }
      if (th > 0) title.style.minHeight = Math.ceil(th) + 'px';
      for (let i = 0; i < cards.length; i++) {
        fillText(i);
        ch = Math.max(ch, card.getBoundingClientRect().height || 0);
      }
      if (ch > 0) card.style.minHeight = Math.ceil(ch) + 'px';
      card.dataset.reserved = Math.ceil(ch);
    }

    function render() { layout(); drawCanvas(); drawSvg(); reserveHeights(); show(hover >= 0 ? hover : sel); }
    let lastW = -1;
    const onResize = () => { const w = plot.clientWidth; if (w !== lastW) { lastW = w; render(); } else show(hover >= 0 ? hover : sel); };
    whenNear(root, () => {
      render();
      // web fonts that arrive after the first layout change the line breaks: measure again
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { reserveHeights(); show(hover >= 0 ? hover : sel); });
      if ('ResizeObserver' in window) new ResizeObserver(onResize).observe(root);
      else window.addEventListener('resize', onResize);
    });
    return { select: i => select(i, false), selectKey: k => select(cards.findIndex(c => c.key === k), false), get selected() { return sel; },
             rings: () => rings, card, canvas, svg, geometry: () => geo, cards, rows, shown };
  }

  /* ---------------------------------------------------------------- test splits in one row (2026-12-07) */

  // One test input map and its reference in each test split, side by side (opts.data = window.MAP_TEST_SPLIT_ROW,
  // scripts/export_test_split_row.py): the input map on the left, then its Standard reference (the modern map in the
  // training style), a Cross-Style reference (the same modern map in another style) and a Cross-Era reference (another
  // test map of the same place from a different era). The same test GCPs are dots of matching colours on all four.
  // On wide screens the columns are as wide as the images' aspect ratios, so that all four images get the same height.
  function testSplitRow(root, opts) {
    const o = Object.assign({ assetBase: '' }, opts);
    const D = o.data;
    if (!D || !D.input || !D.references) { root.textContent = 'The test-split data could not be loaded.'; return null; }
    root.classList.add('mw', 'mw-tsr');
    function fig(img, head, sub, cls, pts) {
      const f = el('figure', 'mw-tsr-fig ' + cls);
      const cap = el('figcaption', 'mw-tsr-head');
      cap.append(el('b', '', head), el('span', '', sub));
      const box = el('div', 'mw-tsr-box');
      const im = el('img');
      im.src = o.assetBase + img.src;
      im.setAttribute('width', img.size[0]); im.setAttribute('height', img.size[1]);
      im.alt = head + ': ' + sub; im.loading = 'lazy'; im.decoding = 'async';
      box.append(im);
      pts.forEach((q, k) => {
        const d = el('span', 'mw-tsr-dot');
        d.style.left = (100 * q[0]) + '%'; d.style.top = (100 * q[1]) + '%'; d.style.background = D.colors[k % D.colors.length];
        d.setAttribute('aria-hidden', 'true');
        box.append(d);
      });
      f.append(cap, box);
      return f;
    }
    const I = D.input, R = D.references;
    const arrow = el('span', 'mw-tsr-arrow', '→'); arrow.setAttribute('aria-hidden', 'true');
    const row = el('div', 'mw-tsr-row');
    const figs = [fig(I, 'Input map', I.label, 'mw-tsr-input', I.gcps), ...R.map(r => fig(r, r.name, r.label, 'mw-tsr-' + r.split, r.gcps))];
    row.append(figs[0], arrow, ...figs.slice(1));
    const ar = [I, ...R].map(x => (x.size[0] / x.size[1]).toFixed(4));
    row.style.setProperty('--mw-tsr-cols', ar[0] + 'fr 2rem ' + ar.slice(1).map(a => a + 'fr').join(' '));
    root.replaceChildren(row);
    return { figures: figs, row };
  }

  /* ---------------------------------------------------------------- historical map credits (2026-12-07) */

  // A single, short source link follows each plain-text citation.
  function creditText(m) {
    const span = el('span', 'mw-credit-text', m.credit);
    const label = m.key.startsWith('mapwarper:') ? 'MapWarper #' + m.key.split(':')[1] : 'Wikimedia Commons';
    const link = el('a', '', label);
    link.href = m.sourceUrl;
    link.target = '_blank';
    link.rel = 'noopener';
    link.setAttribute('aria-label', label + ' — ' + m.credit);
    span.append(' ', link);
    return span;
  }
  function mapCredits(root, opts) {
    const o = Object.assign({ group: 'page' }, opts);
    const D = o.data;
    const items = D && (o.group === 'page' ? D.maps : D[o.group]);
    if (!items) { root.textContent = 'The map credits could not be loaded.'; return null; }
    root.classList.add('mw', 'mw-credit-list');
    const list = el('ul');
    for (const m of items) {
      const li = el('li');
      li.dataset.key = m.key;
      if (o.group === 'page') li.id = creditId(m.key);
      if (o.group !== 'page') li.append(el('b', '', m.figure), ' (' + m.panel + '). ');
      li.append(creditText(m));
      if (o.group === 'page' && m.shownIn && m.shownIn.length) li.append(' ', el('span', 'mw-credit-where', '[' + m.shownIn.join(', ') + ']'));
      list.append(li);
    }
    root.replaceChildren(list);
    return { list, count: items.length };
  }


  window.MapWidgets = { compare, timelapse, story, storySources, groupedBars, methodPanels, similarity, datasetViewer, testSplitRow, mapCredits,
                       archiveUrl, attribution, _heatLayer: heatLayer };
})();
