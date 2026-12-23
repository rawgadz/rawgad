/* Rawgadz site-wide product search.
 * Renders a search button into every element with [data-rg-search] (placed in the page header)
 * and opens a search panel with live results from /data/search-index.json
 * (built by build/build-search.js). Self-contained: no Alpine/Tailwind dependency.
 */
(function () {
  'use strict';
  if (window.__rgSearchLoaded) return;
  window.__rgSearchLoaded = true;

  var INDEX_URL = '/data/search-index.json';
  var MAX_RESULTS = 40;
  var indexData = null;
  var indexPromise = null;
  var overlay, input, list, countEl, sortEl, clearBtn;
  var results = [];
  var activeIdx = -1;
  var lastFocus = null;

  // Bangla / Banglish words people may type -> English catalog words
  var SYNONYMS = {
    'স্টিয়ারিং': ['steering'], 'স্টেয়ারিং': ['steering'], 'স্টিয়ারিং': ['steering'], 'ষ্টিয়ারিং': ['steering'],
    'stearing': ['steering'], 'staring': ['steering'], 'sterring': ['steering'],
    'কভার': ['cover'], 'cvr': ['cover'],
    'চামড়া': ['leather'], 'চামড়া': ['leather'], 'lether': ['leather'], 'leater': ['leather'],
    'জ্যাক': ['jack'], 'জ্যাক': ['jack'], 'রেঞ্চ': ['wrench'], 'রেঞ্জ': ['wrench'], 'rench': ['wrench'],
    'বাম্পার': ['bumper'], 'বালিশ': ['pillow'], 'পিলো': ['pillow'], 'balish': ['pillow'],
    'ম্যাট': ['mat'], 'মেট': ['mat'], 'গাড়ি': ['car'], 'গাড়ি': ['car'], 'gari': ['car'], 'gadi': ['car'],
    'মডেল': ['model', 'die-cast'], 'খেলনা': ['die-cast', 'showpiece'], 'diecast': ['die-cast'],
    'ব্রাশ': ['brush'], 'ব্যাগ': ['bag'], 'বোতল': ['bottle'], 'পানি': ['water'],
    'লাল': ['red'], 'কালো': ['black'], 'সাদা': ['white'], 'নীল': ['blue'], 'সবুজ': ['green'],
    'বাদামি': ['brown'], 'বাদামী': ['brown'], 'ধূসর': ['gray', 'grey'], 'কমলা': ['orange'],
    'grey': ['gray', 'grey'], 'gray': ['gray', 'grey'], 'colour': ['color'],
    'tyre': ['tyre', 'tire'], 'tire': ['tire', 'tyre'], 'ac': ['ac', 'vent']
  };

  function norm(s) {
    return String(s == null ? '' : s)
      .toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9\u0980-\u09ff.]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function words(s) { return norm(s).split(' ').filter(Boolean); }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function money(n) {
    n = Number(n) || 0;
    return '৳' + n.toLocaleString('en-US');
  }

  function editDistanceAtMost(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return false;
    var prev = [], cur, i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      cur = [i];
      var rowMin = i;
      for (j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (cur[j] < rowMin) rowMin = cur[j];
      }
      if (rowMin > max) return false;
      prev = cur;
    }
    return prev[b.length] <= max;
  }

  function prepare(data) {
    return (Array.isArray(data) ? data : []).map(function (p) {
      var variants = (p.v || []).map(function (v) {
        return { id: v.id, n: v.n, p: v.p, a: v.a, i: v.i, nn: norm(v.n), w: words(v.n) };
      });
      return {
        raw: p,
        title: norm(p.t), titleW: words(p.t),
        tags: norm(p.g + ' ' + p.c),
        desc: norm(p.d),
        variants: variants
      };
    });
  }

  function loadIndex() {
    if (indexData) return Promise.resolve(indexData);
    if (indexPromise) return indexPromise;
    indexPromise = fetch(INDEX_URL, { cache: 'default' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (d) { indexData = prepare(d); return indexData; })
      .catch(function (e) { indexPromise = null; throw e; });
    return indexPromise;
  }

  function wordScore(wordList, tok, starts, contains) {
    var best = 0;
    for (var i = 0; i < wordList.length; i++) {
      var w = wordList[i];
      if (w === tok) return starts;
      if (tok.length <= 2 && !/^\d/.test(tok)) continue;
      if (w.indexOf(tok) === 0) return starts;
      if (contains && tok.length >= 4 && w.indexOf(tok) > 0) best = Math.max(best, contains);
    }
    return best;
  }

  function fuzzyHit(wordList, tok) {
    if (tok.length < 4 || /[\u0980-\u09ff]/.test(tok)) return false;
    var max = tok.length >= 7 ? 2 : 1;
    for (var i = 0; i < wordList.length; i++) {
      var w = wordList[i];
      if (w.length < 3) continue;
      if (editDistanceAtMost(tok, w, max)) return true;
      if (w.length > tok.length && editDistanceAtMost(tok, w.slice(0, tok.length), max)) return true;
    }
    return false;
  }

  function tokenAlternatives(tok) {
    var alts = [tok];
    if (SYNONYMS[tok]) alts = alts.concat(SYNONYMS[tok]);
    return alts.map(norm).filter(Boolean);
  }

  function scoreProduct(item, tokens, phrase, fuzzy) {
    var total = 0;
    var matchedVariants = {};
    for (var t = 0; t < tokens.length; t++) {
      var alts = tokenAlternatives(tokens[t]);
      var best = 0;
      for (var a = 0; a < alts.length; a++) {
        var tok = alts[a];
        var s = wordScore(item.titleW, tok, 10, 6);
        for (var v = 0; v < item.variants.length; v++) {
          var vs = wordScore(item.variants[v].w, tok, 8, 5);
          if (!vs && tok.length >= 3 && item.variants[v].nn.indexOf(tok) >= 0) vs = 5;
          if (vs) { matchedVariants[v] = (matchedVariants[v] || 0) + vs; if (vs > s) s = vs; }
        }
        if (!s && wordScore(words(item.tags), tok, 4, 3)) s = 4;
        if (!s && tok.length >= 3 && item.desc.indexOf(tok) >= 0) s = 2;
        if (!s && fuzzy && fuzzyHit(item.titleW, tok)) s = 3;
        if (!s && fuzzy) {
          for (var fv = 0; fv < item.variants.length; fv++) {
            if (fuzzyHit(item.variants[fv].w, tok)) { matchedVariants[fv] = (matchedVariants[fv] || 0) + 2; s = 2; break; }
          }
        }
        if (s > best) best = s;
      }
      if (!best) return null;
      total += best;
    }
    if (phrase.length > 2 && item.title.indexOf(phrase) >= 0) total += 15;
    var mv = Object.keys(matchedVariants).map(Number).sort(function (x, y) { return matchedVariants[y] - matchedVariants[x]; });
    if (mv.length) {
      var top = item.variants[mv[0]].nn;
      if (phrase.length > 1 && top.indexOf(phrase) >= 0) total += 6;
    }
    return { score: total, variants: mv.map(function (i) { return item.variants[i]; }) };
  }

  function search(q) {
    var phrase = norm(q);
    if (!phrase || !indexData) return [];
    var tokens = phrase.split(' ').filter(Boolean);
    var out = [];
    for (var pass = 0; pass < 2 && !out.length; pass++) {
      for (var i = 0; i < indexData.length; i++) {
        var r = scoreProduct(indexData[i], tokens, phrase, pass === 1);
        if (r) out.push({ item: indexData[i], score: r.score, variants: r.variants });
      }
    }
    return out;
  }

  function displayPrice(res) {
    var p = res.item.raw;
    var v = res.variants[0];
    if (v && v.p > 0) return { text: money(v.p), value: v.p };
    if (!(p.p > 0)) return { text: '', value: Infinity };
    if (p.m > p.p) return { text: 'From ' + money(p.p), value: p.p };
    return { text: money(p.p), value: p.p };
  }

  function sortResults(arr, mode) {
    arr.forEach(function (r) { r.price = displayPrice(r); });
    var inStock = function (r) { return r.item.raw.a ? 0 : 1; };
    arr.sort(function (a, b) {
      if (mode === 'price-asc') return (a.price.value - b.price.value) || inStock(a) - inStock(b);
      if (mode === 'price-desc') {
        var av = a.price.value === Infinity ? -1 : a.price.value;
        var bv = b.price.value === Infinity ? -1 : b.price.value;
        return (bv - av) || inStock(a) - inStock(b);
      }
      if (mode === 'name') return a.item.raw.t.localeCompare(b.item.raw.t);
      return inStock(a) - inStock(b) || b.score - a.score || a.item.raw.t.localeCompare(b.item.raw.t);
    });
    return arr;
  }

  function highlight(text, q) {
    var safe = escapeHtml(text);
    var toks = [];
    words(q).forEach(function (t) { tokenAlternatives(t).forEach(function (a) { if (a.length > 1 && !/[\u0980-\u09ff]/.test(a)) toks.push(a); }); });
    if (!toks.length) return safe;
    toks.sort(function (a, b) { return b.length - a.length; });
    var re = new RegExp('(' + toks.map(function (t) { return t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|') + ')', 'gi');
    return safe.replace(/(<[^>]*>)|([^<]+)/g, function (m, tag, txt) {
      return tag ? tag : txt.replace(re, '<mark>$1</mark>');
    });
  }

  function productUrl(res) {
    var url = '/product/' + encodeURIComponent(res.item.raw.s);
    var v = res.variants[0];
    if (v && v.id) url += '?v=' + encodeURIComponent(v.id);
    return url;
  }

  function render() {
    var q = input.value;
    clearBtn.style.visibility = q ? 'visible' : 'hidden';
    if (!norm(q)) {
      results = [];
      countEl.textContent = '';
      list.innerHTML = renderSuggestions();
      activeIdx = -1;
      return;
    }
    if (!indexData) {
      list.innerHTML = '<div class="rgs-msg">Loading products…</div>';
      return;
    }
    results = sortResults(search(q), sortEl.value).slice(0, MAX_RESULTS);
    activeIdx = results.length ? 0 : -1;
    countEl.textContent = results.length ? results.length + (results.length === 1 ? ' product' : ' products') : '';
    if (!results.length) {
      list.innerHTML = '<div class="rgs-msg"><strong>No products found for “' + escapeHtml(q) + '”.</strong><br>Try another word, e.g. “steering”, “leather”, “jack”, “red”.<br>Need help? Call <a href="tel:+8801608331322">01608-331322</a></div>' + renderSuggestions(true);
      return;
    }
    list.innerHTML = results.map(function (r, idx) {
      var p = r.item.raw;
      var img = (r.variants[0] && r.variants[0].i) || p.i;
      var chips = r.variants.slice(0, 3).map(function (v) {
        return '<span class="rgs-chip' + (v.a ? '' : ' rgs-chip-off') + '">' + highlight(v.n, q) + '</span>';
      }).join('');
      if (r.variants.length > 3) chips += '<span class="rgs-chip rgs-chip-more">+' + (r.variants.length - 3) + '</span>';
      return '<a class="rgs-item' + (idx === activeIdx ? ' rgs-active' : '') + '" role="option" id="rgs-opt-' + idx + '" data-idx="' + idx + '" href="' + productUrl(r) + '">' +
        '<span class="rgs-thumb">' + (img ? '<img src="' + escapeHtml(img) + '" alt="" loading="lazy" width="56" height="56">' : '') + '</span>' +
        '<span class="rgs-body">' +
          '<span class="rgs-title">' + highlight(p.t, q) + '</span>' +
          '<span class="rgs-meta">' + escapeHtml(p.c) + (p.a ? '' : ' · <span class="rgs-oos">Out of stock</span>') + '</span>' +
          (chips ? '<span class="rgs-chips">' + chips + '</span>' : '') +
        '</span>' +
        (r.price.text ? '<span class="rgs-price">' + r.price.text + '</span>' : '') +
      '</a>';
    }).join('');
  }

  function renderSuggestions(compact) {
    var sugg = ['Steering cover', 'Leather', 'Jack', 'Bumper protector', 'Pillow', 'Dashboard mat', 'Die-cast car', 'Organizer'];
    return '<div class="rgs-sugg">' + (compact ? '' : '<div class="rgs-sugg-label">Popular searches</div>') +
      '<div class="rgs-sugg-row">' + sugg.map(function (s) {
        return '<button type="button" class="rgs-sugg-btn" data-q="' + escapeHtml(s) + '">' + escapeHtml(s) + '</button>';
      }).join('') + '</div>' +
      (compact ? '' : '<div class="rgs-sugg-links"><a href="/car-steering-cover">All steering covers →</a><a href="/car_accessories">All car accessories →</a><a href="/gadgets">Gadgets →</a></div>') +
      '</div>';
  }

  function setActive(idx) {
    var items = list.querySelectorAll('.rgs-item');
    if (!items.length) return;
    activeIdx = (idx + items.length) % items.length;
    items.forEach(function (el, i) { el.classList.toggle('rgs-active', i === activeIdx); });
    items[activeIdx].scrollIntoView({ block: 'nearest' });
    input.setAttribute('aria-activedescendant', 'rgs-opt-' + activeIdx);
  }

  var debounceTimer;
  function onInput() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(render, 80);
  }

  function open(prefill) {
    buildOverlay();
    lastFocus = document.activeElement;
    overlay.hidden = false;
    document.documentElement.classList.add('rgs-lock');
    if (typeof prefill === 'string') input.value = prefill;
    render();
    setTimeout(function () { input.focus(); input.select(); }, 20);
    loadIndex().then(render).catch(function () {
      list.innerHTML = '<div class="rgs-msg">Could not load products. Please check your connection and try again.</div>';
    });
  }

  function close() {
    if (!overlay || overlay.hidden) return;
    overlay.hidden = true;
    document.documentElement.classList.remove('rgs-lock');
    if (lastFocus && lastFocus.focus) { try { lastFocus.focus(); } catch (e) {} }
  }

  function buildOverlay() {
    if (overlay) return;
    overlay = document.createElement('div');
    overlay.className = 'rgs-overlay';
    overlay.hidden = true;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Search products');
    overlay.innerHTML =
      '<div class="rgs-panel">' +
        '<form class="rgs-bar" role="search" action="#">' +
          '<svg class="rgs-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path stroke-linecap="round" d="m20 20-3.5-3.5"></path></svg>' +
          '<input type="search" class="rgs-input" placeholder="Search products, colors, variants…" aria-label="Search products" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" role="combobox" aria-expanded="true" aria-controls="rgs-list">' +
          '<button type="button" class="rgs-clear" aria-label="Clear search">×</button>' +
          '<button type="button" class="rgs-close" aria-label="Close search">Close</button>' +
        '</form>' +
        '<div class="rgs-tools">' +
          '<span class="rgs-count" aria-live="polite"></span>' +
          '<label class="rgs-sort-label">Sort by ' +
            '<select class="rgs-sort" aria-label="Sort results">' +
              '<option value="best">Best match</option>' +
              '<option value="price-asc">Price: Low to High</option>' +
              '<option value="price-desc">Price: High to Low</option>' +
              '<option value="name">Name: A to Z</option>' +
            '</select>' +
          '</label>' +
        '</div>' +
        '<div class="rgs-list" id="rgs-list" role="listbox"></div>' +
      '</div>';
    document.body.appendChild(overlay);
    input = overlay.querySelector('.rgs-input');
    list = overlay.querySelector('.rgs-list');
    countEl = overlay.querySelector('.rgs-count');
    sortEl = overlay.querySelector('.rgs-sort');
    clearBtn = overlay.querySelector('.rgs-clear');

    overlay.addEventListener('mousedown', function (e) { if (e.target === overlay) close(); });
    overlay.querySelector('.rgs-close').addEventListener('click', close);
    clearBtn.addEventListener('click', function () { input.value = ''; render(); input.focus(); });
    sortEl.addEventListener('change', render);
    input.addEventListener('input', onInput);
    overlay.querySelector('form').addEventListener('submit', function (e) {
      e.preventDefault();
      clearTimeout(debounceTimer);
      render();
      var el = list.querySelector('.rgs-item.rgs-active') || list.querySelector('.rgs-item');
      if (el) window.location.href = el.getAttribute('href');
    });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setActive(activeIdx + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(activeIdx - 1); }
    });
    list.addEventListener('click', function (e) {
      var b = e.target.closest('.rgs-sugg-btn');
      if (b) { input.value = b.getAttribute('data-q'); render(); input.focus(); }
    });
    list.addEventListener('mousemove', function (e) {
      var a = e.target.closest('.rgs-item');
      if (a && Number(a.getAttribute('data-idx')) !== activeIdx) setActive(Number(a.getAttribute('data-idx')));
    });
    overlay.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.preventDefault(); close(); } });
  }

  function injectStyles() {
    if (document.getElementById('rgs-style')) return;
    var css =
      '.rgs-trigger{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:42px;min-width:42px;padding:0 10px;border:1px solid #d4d4d4;border-radius:9999px;background:#fff;color:#000;cursor:pointer;font:600 13px/1 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;transition:background .15s,border-color .15s;-webkit-tap-highlight-color:transparent}' +
      '.rgs-trigger:hover{background:#f5f5f5;border-color:#a3a3a3}.rgs-trigger:focus-visible{outline:2px solid #000;outline-offset:2px}' +
      '.rgs-trigger svg{width:20px;height:20px;flex:none}.rgs-trigger .rgs-tlabel{display:none;color:#737373;font-weight:500}.rgs-trigger kbd{display:none}' +
      '.rgs-trigger.rgs-compact{height:36px;min-width:36px;padding:0 8px;border-color:transparent;background:transparent;color:#404040}.rgs-trigger.rgs-compact:hover{color:#000;background:#f5f5f5}' +
      '@media (min-width:1280px){.rgs-trigger.rgs-wide{width:210px;justify-content:flex-start;padding:0 14px}.rgs-trigger.rgs-wide .rgs-tlabel{display:inline}.rgs-trigger.rgs-wide kbd{display:inline-block;margin-left:auto;font:600 11px/1 system-ui,sans-serif;color:#737373;border:1px solid #e5e5e5;border-radius:6px;padding:3px 6px}}' +
      'html.rgs-lock,html.rgs-lock body{overflow:hidden}' +
      '.rgs-overlay{position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.45);display:flex;justify-content:center;align-items:flex-start;padding:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,"Noto Sans Bengali",sans-serif}' +
      '.rgs-overlay[hidden]{display:none}' +
      '.rgs-panel{background:#fff;width:100%;max-width:680px;height:100%;display:flex;flex-direction:column;box-shadow:0 20px 60px rgba(0,0,0,.25)}' +
      '@media (min-width:768px){.rgs-overlay{padding:72px 16px 16px}.rgs-panel{height:auto;max-height:calc(100vh - 100px);border-radius:20px;overflow:hidden}}' +
      '.rgs-bar{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid #e5e5e5;margin:0}' +
      '.rgs-icon{width:22px;height:22px;color:#737373;flex:none;margin-left:4px}' +
      '.rgs-input{flex:1;min-width:0;border:0;outline:0;font-size:16px;padding:10px 4px;background:transparent;color:#111;-webkit-appearance:none;appearance:none}' +
      '.rgs-input::-webkit-search-cancel-button{display:none}' +
      '.rgs-clear{visibility:hidden;border:0;background:#f5f5f5;color:#525252;width:28px;height:28px;border-radius:9999px;font-size:20px;line-height:1;cursor:pointer;flex:none}' +
      '.rgs-close{border:0;background:transparent;color:#000;font-weight:700;font-size:13px;padding:8px 6px;cursor:pointer;flex:none}' +
      '.rgs-tools{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 16px;font-size:12px;color:#737373;border-bottom:1px solid #f0f0f0}' +
      '.rgs-sort-label{display:flex;align-items:center;gap:6px}.rgs-sort{font-size:13px;border:1px solid #d4d4d4;border-radius:8px;padding:5px 8px;background:#fff;color:#111}' +
      '.rgs-list{overflow-y:auto;-webkit-overflow-scrolling:touch;flex:1;padding:6px}' +
      '.rgs-item{display:flex;align-items:center;gap:12px;padding:10px;border-radius:12px;text-decoration:none;color:#111}' +
      '.rgs-item.rgs-active,.rgs-item:hover{background:#f5f5f5}' +
      '.rgs-thumb{width:56px;height:56px;flex:none;border-radius:10px;overflow:hidden;background:#f0f0f0;border:1px solid #e5e5e5}.rgs-thumb img{width:100%;height:100%;object-fit:cover;display:block}' +
      '.rgs-body{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}' +
      '.rgs-title{font-size:14px;font-weight:600;line-height:1.3;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}' +
      '.rgs-meta{font-size:11px;color:#737373;text-transform:uppercase;letter-spacing:.04em;font-weight:600}.rgs-oos{color:#e11d48}' +
      '.rgs-chips{display:flex;flex-wrap:wrap;gap:4px}.rgs-chip{font-size:11px;background:#fff;border:1px solid #d4d4d4;border-radius:9999px;padding:2px 8px;color:#404040}.rgs-chip-off{opacity:.55;text-decoration:line-through}.rgs-chip-more{border-style:dashed}' +
      '.rgs-price{font-weight:800;font-size:14px;white-space:nowrap;flex:none}' +
      '.rgs-item mark{background:#fde68a;color:inherit;border-radius:3px;padding:0 1px}' +
      '.rgs-msg{padding:24px 16px;text-align:center;color:#525252;font-size:14px;line-height:1.6}.rgs-msg a{color:#000;font-weight:700}' +
      '.rgs-sugg{padding:12px 10px}.rgs-sugg-label{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:#737373;margin-bottom:8px}' +
      '.rgs-sugg-row{display:flex;flex-wrap:wrap;gap:8px}.rgs-sugg-btn{border:1px solid #d4d4d4;background:#fff;border-radius:9999px;padding:7px 12px;font-size:13px;cursor:pointer;color:#111}.rgs-sugg-btn:hover{border-color:#000}' +
      '.rgs-sugg-links{display:flex;flex-wrap:wrap;gap:16px;margin-top:16px;font-size:13px}.rgs-sugg-links a{color:#000;font-weight:600;text-decoration:none}.rgs-sugg-links a:hover{text-decoration:underline}';
    var st = document.createElement('style');
    st.id = 'rgs-style';
    st.textContent = css;
    document.head.appendChild(st);
  }

  function mountTriggers() {
    var mounts = document.querySelectorAll('[data-rg-search]');
    if (!mounts.length) return false;
    injectStyles();
    mounts.forEach(function (m) {
      if (m.getAttribute('data-rg-mounted')) return;
      m.setAttribute('data-rg-mounted', '1');
      var mode = m.getAttribute('data-rg-search');
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'rgs-trigger' + (mode === 'compact' ? ' rgs-compact' : ' rgs-wide');
      b.setAttribute('aria-label', 'Search products');
      b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path stroke-linecap="round" d="m20 20-3.5-3.5"></path></svg>' +
        '<span class="rgs-tlabel">Search products</span><kbd>/</kbd>';
      b.addEventListener('click', function () { open(); });
      b.addEventListener('mouseenter', function () { loadIndex().catch(function () {}); }, { once: true });
      b.addEventListener('touchstart', function () { loadIndex().catch(function () {}); }, { once: true, passive: true });
      m.appendChild(b);
    });
    return true;
  }

  function init() {
    if (!mountTriggers()) return;
    document.addEventListener('keydown', function (e) {
      if (overlay && !overlay.hidden) return;
      var t = e.target;
      var typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
      if ((e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) || ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K'))) {
        e.preventDefault();
        open();
      }
    });
    try {
      var q = new URLSearchParams(window.location.search).get('search');
      if (q) open(q);
    } catch (e) {}
  }

  window.RawgadzSearch = { open: open, close: close };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
