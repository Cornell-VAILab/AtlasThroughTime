/* init_page_widgets.js: starts the widgets of project_page/index.html (after map_widgets.js and the viewer data).
 *
 * The page uses common selection and attribution data across its widgets.
 */
(function () {
  'use strict';
  var W = window.MapWidgets, base = 'media/';
  var C = window.MAP_CREDITS || { maps: [], hidden: [] };
  var hidden = new Set(C.hidden || []);
  var MIN_CITY_MAPS = 3;
  function showable(key) { return !key || !hidden.has(key); }
  function storyKeys(s) {
    var keys = [];
    s.versions.forEach(function (v) {
      ['before', 'after'].forEach(function (r) { var m = /(mapwarper|wikimaps)[_-](\d+)/.exec(v[r].image || ''); if (m) keys.push(m[1] + ':' + m[2]); });
    });
    return keys;
  }

  // ------------------------------------------------------------------ teaser video (placeholder until its files exist)
  (function teaserVideo(host) {
    if (!host) return;
    var v = host.querySelector('video'), ph = host.querySelector('.teaser-placeholder'), t = host.querySelector('[data-teaser-toggle]');
    var sources = v.querySelectorAll('source'), last = sources[sources.length - 1];
    var motion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
    // 2026-12-21: the video plays once (no loop attribute) and stops on its last frame; the button
    // then reads "Replay" and starts it again from the beginning. Scrolling it back into view does not restart it.
    var userPaused = motion.matches, visible = true, ended = false;
    function missing() { host.classList.add('is-missing'); if (ph) ph.hidden = false; }
    if (last) last.addEventListener('error', missing);        // fired when every source has failed
    v.addEventListener('error', missing);
    if (v.networkState === 3) missing();                     // NETWORK_NO_SOURCE: failed before this script ran
    function sync() {
      if (!t) return;
      var label = ended ? 'Replay' : v.paused ? 'Play' : 'Pause';
      t.textContent = label; t.classList.toggle('is-replay', ended);
      t.setAttribute('aria-label', label + ' the teaser video');
    }
    function update() {
      if (!userPaused && visible && !ended) { if (v.paused) { var r = v.play(); if (r && r.catch) r.catch(sync); } } else if (!v.paused) v.pause();
      sync();
    }
    if (t) t.addEventListener('click', function () {
      if (ended) { ended = false; userPaused = false; v.currentTime = 0; } else userPaused = !v.paused;
      update();
    });
    v.addEventListener('ended', function () { ended = true; sync(); });
    v.addEventListener('play', function () { ended = false; sync(); }); v.addEventListener('pause', sync);
    if ('IntersectionObserver' in window) new IntersectionObserver(function (e) { visible = e.some(function (x) { return x.isIntersecting; }); update(); }).observe(v);
    update();
  })(document.querySelector('[data-teaser]'));

  // ------------------------------------------------------------------ method figure and video
  W.methodPanels(document.getElementById('method-flow'), { data: window.MAP_METHOD, assetBase: base });

  // ------------------------------------------------------------------ feature similarity
  var S = window.MAP_SIMILARITY;
  if (S) {
    S = Object.assign({}, S, { maps: S.maps.filter(function (m) { return showable(m.key); }) });
    W.similarity(document.getElementById('similarity'), { data: S, assetBase: base });
  }

  // ------------------------------------------------------------------ dataset viewer
  var DV = window.MAP_DATASET_VIEWER;
  if (DV) {
    DV = Object.assign({}, DV, { cards: DV.cards.filter(function (c) { return showable(c.key); }) });
    W.datasetViewer(document.getElementById('dataset-viewer'), { data: DV, assetBase: base, initialKey: 'wikimaps:6003',
      label: 'Maps of the full dataset by year and country' });
    var perContinent = {};
    DV.rows.forEach(function (r) { if (r.continent) perContinent[r.continent] = (perContinent[r.continent] || 0) + 1; });
    var k = Math.max.apply(null, Object.keys(perContinent).map(function (c) { return perContinent[c]; }));
    var words = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
    document.querySelectorAll('[data-top-k]').forEach(function (n) { n.textContent = words[k] || String(k); });
  }

  // ------------------------------------------------------------------ the three test splits, one input map
  var T = window.MAP_TEST_SPLIT_ROW;
  if (T) {
    W.testSplitRow(document.getElementById('test-splits'), { data: T, assetBase: base });
  }

  // Paper p. 6. Table 2 supplies the three splits with ground-truth boxes (mean ± SD
  // over ten styles for Cross-Style). E2E is Table 1, Standard, PCK@2%, GCP column.
  // These are full evaluation results, independent of the selected viewer examples.
  W.groupedBars(document.getElementById('method-chart'), {
    groups: [{ name: 'Standard' }, { name: 'Cross-Style', stdDev: [2.8, 2.1, 7.7] },
             { name: 'Cross-Era' }, { name: 'E2E' }],
    series: [{ name: 'MapAligner', color: '#6a4ce2' }, { name: 'DINOv3', color: '#639ab6' },
             { name: 'LoFTR', color: '#dda458' }],
    values: [[92.4, 88.6, 77.6, 73.3],
             [36.1, 32.4, 29.2, 21.5],
             [60.6, 42.5, 55.4, 51.1]],
    yLabel: 'PCK@2% (%)', barWidth: [36, 23, 19], minWidth: 450, fitWidth: true,
    interactive: false, tableMode: 'hidden', rowHeader: 'Method', breakNote: false,
    // Keep the wave below the lowest score (21.5%) and all Cross-Style error bars.
    axisBreak: { low: [0, 10], high: [20, 100], lowTicks: [0, 10], highTicks: [20, 40, 60, 80, 100], lowFrac: 0.1, gap: 24 },
    legendNote: 'Error bars show ±1 SD across the ten styles in the Cross-Style test split.',
    label: 'PCK@2% by method on Standard, Cross-Style, Cross-Era and end-to-end Standard. The y-axis skips 10% to 20%',
    tableCaption: 'PCK@2% per control point (%), Tables 1 and 2. Cross-Style reports mean ± standard deviation across ten styles.'
  });

  // ------------------------------------------------------------------ interactive comparisons
  var B = (window.MAP_BENCHMARK || []).filter(function (c) { return showable(c.sourceKey) && showable(c.targetKey); });
  W.compare(document.getElementById('compare'), { data: B, assetBase: base, headingLevel: 4, showNote: false });

  // ------------------------------------------------------------------ bootstrapping: ours vs. ours + bootstrapping
  var R = window.MAP_PSEUDO_RESULTS;
  if (R) {
    var O = R.series.map(function (x) { return x.short; }).indexOf('O'), OUA = R.series.map(function (x) { return x.short; }).indexOf('O+U+A');
    W.groupedBars(document.getElementById('pseudo-label-chart'), {
      groups: R.groups,
      series: [{ name: 'Ours, original pairs', color: '#b9a7d6' }, { name: 'Ours + Pseudo-Labels', color: '#6a4ce2' }],   // 2026-12-10 comments: no (O), (O+U+A)
      values: [R.values[O], R.values[OUA]], yLabel: 'PCK@1% (%)', gains: true, barWidth: [46, 26, 20], tableMode: 'hidden', breakNote: false, interactive: false,
      minWidth: 450, fitWidth: true,   // 2026-12-22: on a phone the whole chart shrinks to the screen (it scrolled sideways at 600 px)
      axisBreak: { low: [0, 40], high: [50, 85], lowTicks: [0, 20, 40], highTicks: [50, 60, 70, 80], lowFrac: 0.17 },
      label: 'Column chart of PCK@1% on the Standard, Cross-Style and Cross-Era test splits and end to end, for our model trained on the original pairs only and with pseudo-labels added; the y axis is broken between 40 and 50',
      tableCaption: 'PCK@1% (higher is better), from the paper’s Tab. 3: original pairs only, and with both kinds of pseudo-labeled pairs added' });
  }

  // ------------------------------------------------------------------ applications
  var cities = (window.MAP_CITIES || []).map(function (c) { return Object.assign({}, c, { maps: c.maps.filter(function (m) { return showable(m.sourceKey); }) }); })
    .filter(function (c) { return c.maps.length >= MIN_CITY_MAPS; });
  W.timelapse(document.getElementById('app-timelapse'), { cities: cities, assetBase: base, city: 'new_york', autoplay: false, zoom: true, headingLevel: 4 });
  var stories = (window.MAP_STORIES || []).filter(function (s) { return storyKeys(s).every(showable); });
  // hint: false, the panel's lead says how to use it (2026-12-10 comments)
  W.story(document.getElementById('app-story'), { stories: stories, assetBase: base, story: 'milan', headingLevel: 4, sourcesIdPrefix: 'story-source', hint: false });
  // the stories' text sources, at the end of the page (2026-12-09); each story's [n] links point here
  var storySourcesHost = document.getElementById('story-sources');
  if (storySourcesHost) W.storySources(storySourcesHost, { stories: stories, idPrefix: 'story-source', headingLevel: 4 });

  // Keep the attribution visible next to the map, including when the credit lists are closed.
  ['dataset-viewer', 'method-flow', 'similarity', 'test-splits', 'compare', 'app-timelapse', 'app-story'].forEach(function (id) {
    var host = document.getElementById(id);
    if (!host) return;
    var line = document.createElement('small');
    line.className = 'mw-attribution';
    function link(label, url, cls) {
      var a = document.createElement('a');
      a.href = url; a.textContent = label; a.className = cls;
      a.target = '_blank'; a.rel = 'noopener';
      line.append(a);
    }
    link('© OpenStreetMap contributors', 'https://www.openstreetmap.org/copyright', 'mw-data-source');
    if (id === 'test-splits' || id === 'compare') {
      link('© OpenMapTiles', 'https://openmaptiles.org/', 'mw-tile-source');
      link('© MapTiler', 'https://www.maptiler.com/copyright/', 'mw-toner-source');
    }
    host.parentNode.append(line);
  });

  // ------------------------------------------------------------------ map credits (page, paper and supplement), copy button
  ['page', 'paper', 'supplement'].forEach(function (g) {
    var r = W.mapCredits(document.getElementById('map-credits-' + g + '-list'), {
      data: C, group: g
    });
    document.querySelectorAll('[data-credit-count="' + g + '"]').forEach(function (n) { n.textContent = r ? String(r.count) : '?'; });
  });
  // a link into a folded part (Credits, a map credit list) opens it first, so that the browser can scroll to it:
  // the stories' [n] source links, a "#map-credits" link (opens the list of the page's maps) or an address with a #
  // (2026-12-10 comments: Credits is folded)
  function openTo(id) {
    var t = id && document.getElementById(id);
    if (id === 'map-credits') t = document.getElementById('map-credits-page') || t;
    for (var d = t; d; d = d.parentNode) if (d.localName === 'details') d.open = true;
  }
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href^="#"]') : null;
    if (a) { try { openTo(decodeURIComponent(a.getAttribute('href').slice(1))); } catch (err) { /* a malformed # link */ } }
  }, true);
  function openHash() { try { openTo(decodeURIComponent(location.hash.slice(1))); } catch (err) { /* idem */ } }
  if (typeof location !== 'undefined' && window.addEventListener) {
    window.addEventListener('hashchange', openHash);
    if (location.hash) { openHash(); try { var h = document.getElementById(decodeURIComponent(location.hash.slice(1))); if (h && h.scrollIntoView) h.scrollIntoView(); } catch (err) { /* idem */ } }
  }
  document.querySelectorAll('[data-copy]').forEach(function (b) {
    b.addEventListener('click', function () {
      var text = document.getElementById(b.dataset.copy).textContent;
      if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { b.textContent = 'Copied'; setTimeout(function () { b.textContent = 'Copy'; }, 1500); });
    });
  });
})();
