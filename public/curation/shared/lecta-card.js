/* Lecta poster cards: the cover a curation shows where curations are gathered (home, the curations tab, the editor's
   card preview). Three styles, each set on a 640 wide board and scaled to whatever box it is mounted in:
     list      the title and the works fill the board in rows and columns; every phrase is measured and sized to
               its own slot, so any title and any number of works fill it edge to edge (layout a or b)
     rebus     the title in big lines with objects between the words; lines fill the width with equal margins
               (align fill) or share one size, centred (align center)
     specimen  overlapping display type with the works as small labels around it; the face can change
   Colours come in three strengths (calm, mid, bold), each with four hue sets.
   The curator name and Lecta never appear on a card: they belong to the cover inside the curation.
   Usage: LectaCard.mount(el, { title, number, works: [{ title, medium }], card }) -> { update(opts), destroy() } */
(function (root) {
  'use strict';
  var BASE = (function () {
    var s = root.document && document.currentScript && document.currentScript.src;
    return s ? s.replace(/curation\/shared\/lecta-card\.js.*$/, '') : '/';
  })();
  var C = {};
  var KR = "'Pretendard Variable',Pretendard,sans-serif";
  var MONO = "font-family:'Space Mono',monospace;font-size:10px;letter-spacing:.06em;text-transform:uppercase;line-height:1.35";

  /* ---------- colour ---------- */
  var SETS = {
    calm: [['#ECEAE5', '#262626', '#A9A59D', '#B4553A', '#7E9096'], ['#E8ECE8', '#232825', '#A2ABA5', '#4F7A63', '#C49A4A'],
      ['#EDE8E5', '#2A2524', '#ADA39E', '#8A5A7A', '#7E9096'], ['#E7EAEE', '#20242A', '#9EA5AE', '#3F6390', '#B4553A']],
    mid: [['#F5F0E8', '#8C2B2B', '#D3A9A1', '#3D7C72', '#CF9E46'], ['#F3F1E7', '#1F4A3D', '#A9BFB5', '#C2563A', '#D9A441'],
      ['#F4EFF0', '#3A2E6E', '#B7AFCF', '#D2734A', '#5E9C8F'], ['#EEF2F3', '#173F5F', '#A4BACB', '#D9A441', '#B4553A']],
    bold: [['#2E3A8A', '#F3EEE4', '#8E96C8', '#EFC352', '#E8835B'], ['#1F4A3D', '#F1ECDF', '#86A597', '#E9B949', '#E8835B'],
      ['#8C2B2B', '#F6EEE3', '#D19A92', '#EFC352', '#7FB3A6'], ['#222222', '#F2EEE6', '#8A8780', '#E8835B', '#EFC352']]
  };
  C.TONES = ['calm', 'mid', 'bold'];
  C.HUES = 4;
  function mix(a, b, t) {
    var p = function (h, i) { return parseInt(h.slice(1 + i * 2, 3 + i * 2), 16); };
    var o = '#';
    for (var i = 0; i < 3; i++) o += ('0' + Math.round(p(a, i) * (1 - t) + p(b, i) * t).toString(16)).slice(-2);
    return o;
  }
  C.colours = function (tone, hue) {
    var s = (SETS[tone] || SETS.mid)[((hue % 4) + 4) % 4];
    return { bg: s[0], ink: s[1], soft: s[2], acc: s[3], acc2: s[4], lab: mix(s[0], s[1], tone === 'bold' ? 0.1 : 0.07), rule: mix(s[0], s[1], 0.32) };
  };

  /* ---------- faces ---------- */
  var FONT_CSS = [
    "@font-face{font-family:'Avara';src:url(" + BASE + "fonts/avara-black.woff2) format('woff2');font-weight:900;font-display:swap}",
    "@font-face{font-family:'Avara';src:url(" + BASE + "fonts/avara-bolditalic.woff2) format('woff2');font-weight:700;font-style:italic;font-display:swap}",
    "@font-face{font-family:'Karrik';src:url(" + BASE + "fonts/Karrik-Regular.woff2) format('woff2');font-display:swap}",
    "@font-face{font-family:'Karrik';src:url(" + BASE + "fonts/Karrik-Italic.woff2) format('woff2');font-style:italic;font-display:swap}",
    "@font-face{font-family:'Bagnard';src:url(" + BASE + "fonts/Bagnard.otf) format('opentype');font-display:swap}",
    "@font-face{font-family:'Herbiflora';src:url(" + BASE + "fonts/Herbiflora.ttf) format('truetype');font-display:swap}",
    "@font-face{font-family:'DINish';src:url(" + BASE + "fonts/DINish-Regular.woff2) format('woff2');font-display:swap}",
    "@font-face{font-family:'DINish';src:url(" + BASE + "fonts/DINish-Bold.woff2) format('woff2');font-weight:700;font-display:swap}",
    "@font-face{font-family:'DINish Condensed';src:url(" + BASE + "fonts/DINishCondensed-Bold.woff2) format('woff2');font-weight:700;font-display:swap}"
  ].join('\n');
  var GF = 'https://fonts.googleapis.com/css2?display=swap&family=Montagu+Slab:opsz,wght@16..144,100..700&family=Instrument+Serif:ital@0;1&family=Space+Mono:ital,wght@0,400;0,700;1,400&family=Syne:wght@400..800&family=Archivo:wdth,wght@62..125,100..900&family=Gowun+Batang:wght@400;700';
  var PRETENDARD = 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css';
  C.loadFonts = function () {
    if (!root.document || document.getElementById('lecta-card-fonts')) return;
    var st = document.createElement('style'); st.id = 'lecta-card-fonts'; st.textContent = FONT_CSS; document.head.appendChild(st);
    [GF, PRETENDARD].forEach(function (u) {
      if (document.querySelector('link[href="' + u + '"]')) return;
      var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = u; document.head.appendChild(l);
    });
  };
  /* list faces: [title, works]; specimen faces: [big, italic, third] */
  C.LIST_FACES = {
    montagu: ["font-family:'Montagu Slab'," + KR + ";font-weight:700;font-variation-settings:'opsz' 144;letter-spacing:-.03em", "font-family:'Montagu Slab'," + KR + ";font-weight:400;font-variation-settings:'opsz' 144;letter-spacing:-.02em"],
    herbiflora: ["font-family:'Herbiflora'," + KR + ";letter-spacing:-.01em", "font-family:'Herbiflora'," + KR + ";letter-spacing:0"],
    karrik: ["font-family:'Karrik'," + KR + ";letter-spacing:-.05em", "font-family:'Karrik'," + KR + ";letter-spacing:-.03em"]
  };
  C.SPEC_FACES = {
    avara: ["font-family:'Avara'," + KR + ";font-weight:900;letter-spacing:-.045em", "font-family:'Avara'," + KR + ";font-style:italic;font-weight:700;letter-spacing:-.03em", "font-family:'Bagnard'," + KR + ";letter-spacing:-.01em", 1],
    instrument: ["font-family:'Instrument Serif'," + KR + ";letter-spacing:-.04em", "font-family:'Instrument Serif'," + KR + ";font-style:italic;letter-spacing:-.03em", "font-family:'Herbiflora'," + KR + ";letter-spacing:0", 1.3],
    montagu: ["font-family:'Montagu Slab'," + KR + ";font-weight:700;font-variation-settings:'opsz' 144;letter-spacing:-.045em", "font-family:'Instrument Serif'," + KR + ";font-style:italic;letter-spacing:-.03em", "font-family:'Montagu Slab'," + KR + ";font-weight:300;letter-spacing:-.01em", 0.92]
  };

  /* ---------- objects (drawn on a 40 box; c and c2 are the two colours) ---------- */
  var OBJ = {
    sun: function (c) { return '<circle cx="20" cy="20" r="9" fill="' + c + '"/><g stroke="' + c + '" stroke-width="3.2" stroke-linecap="round"><path d="M20 2v6M20 32v6M2 20h6M32 20h6M7 7l4 4M29 29l4 4M33 7l-4 4M11 29l-4 4"/></g>'; },
    moon: function (c) { return '<path d="M26 4a16 16 0 1 0 10 26A13 13 0 0 1 26 4z" fill="' + c + '"/>'; },
    star: function (c) { return '<path d="M20 2l4.5 13.5H38l-11 8.5 4.5 14L20 29.5 8.5 38 13 24 2 15.5h13.5z" fill="' + c + '"/>'; },
    eye: function (c, c2) { return '<path d="M2 20c5-9 11-13 18-13s13 4 18 13c-5 9-11 13-18 13S7 29 2 20z" fill="' + c + '"/><circle cx="20" cy="20" r="6.5" fill="' + c2 + '"/>'; },
    hand: function (c) { return '<path d="M12 36V16a3 3 0 0 1 6 0v8V8a3 3 0 0 1 6 0v16V10a3 3 0 0 1 6 0v18c0 5-4 8-9 8z" fill="' + c + '"/>'; },
    note: function (c) { return '<path d="M15 30V8l18-4v22" fill="none" stroke="' + c + '" stroke-width="3.4"/><ellipse cx="11" cy="30" rx="6" ry="5" fill="' + c + '"/><ellipse cx="29" cy="26" rx="6" ry="5" fill="' + c + '"/>'; },
    book: function (c, c2) { return '<path d="M4 8h14c1.5 0 2 1 2 2v24c0-1-1-2-2-2H4z" fill="' + c + '"/><path d="M36 8H22c-1.5 0-2 1-2 2v24c0-1 1-2 2-2h14z" fill="' + c2 + '"/>'; },
    film: function (c, c2) { return '<rect x="3" y="7" width="34" height="26" fill="' + c + '"/><g fill="' + c2 + '"><rect x="7" y="10" width="4" height="4"/><rect x="7" y="26" width="4" height="4"/><rect x="29" y="10" width="4" height="4"/><rect x="29" y="26" width="4" height="4"/></g>'; },
    tv: function (c, c2) { return '<rect x="3" y="9" width="34" height="24" fill="' + c + '"/><rect x="8" y="13" width="24" height="16" fill="' + c2 + '"/><path d="M14 3l6 6 6-6" fill="none" stroke="' + c + '" stroke-width="3"/>'; },
    plane: function (c, c2) { return '<path d="M3 22l34-14-10 28-6-11z" fill="' + c + '"/><path d="M21 25l16-17" stroke="' + c2 + '" stroke-width="2.4"/>'; },
    flake: function (c) { return '<g stroke="' + c + '" stroke-width="3.4" stroke-linecap="round"><path d="M20 3v34M5 11l30 18M5 29l30-18"/></g>'; },
    heart: function (c) { return '<path d="M20 35S4 25 4 14a8 8 0 0 1 16-3 8 8 0 0 1 16 3c0 11-16 21-16 21z" fill="' + c + '"/>'; },
    wave: function (c) { return '<path d="M2 16c4-5 8-5 12 0s8 5 12 0 8-5 12 0M2 27c4-5 8-5 12 0s8 5 12 0 8-5 12 0" fill="none" stroke="' + c + '" stroke-width="3.4" stroke-linecap="round"/>'; },
    flower: function (c, c2) { return '<g fill="' + c + '"><circle cx="20" cy="9" r="7"/><circle cx="31" cy="20" r="7"/><circle cx="20" cy="31" r="7"/><circle cx="9" cy="20" r="7"/></g><circle cx="20" cy="20" r="5" fill="' + c2 + '"/>'; },
    key: function (c) { return '<circle cx="12" cy="20" r="8" fill="none" stroke="' + c + '" stroke-width="4"/><path d="M20 20h17M30 20v7M35 20v5" stroke="' + c + '" stroke-width="4"/>'; },
    house: function (c, c2) { return '<path d="M4 20L20 5l16 15v16H4z" fill="' + c + '"/><rect x="16" y="24" width="8" height="12" fill="' + c2 + '"/>'; },
    arrow: function (c) { return '<path d="M3 20h30M23 9l11 11-11 11" fill="none" stroke="' + c + '" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>'; },
    ast: function (c) { return '<g stroke="' + c + '" stroke-width="5" stroke-linecap="round"><path d="M20 4v32M6 12l28 16M6 28l28-16"/></g>'; }
  };
  C.OBJECTS = Object.keys(OBJ).filter(function (k) { return k !== 'arrow' && k !== 'ast'; });
  C.OBJECT_KO = { sun: '해', moon: '달', star: '별', eye: '눈', hand: '손', note: '음표', book: '책', film: '필름', tv: '화면', plane: '종이비행기', flake: '눈송이', heart: '하트', wave: '물결', flower: '꽃', key: '열쇠', house: '집' };
  var MEDIUM_OBJ = { FILM: 'film', SERIES: 'tv', BOOK: 'book', ALBUM: 'note', TRACK: 'note' };
  function objHTML(o, c, c2, size) {
    var sz = size || '0.8em', st = 'width:' + sz + ';height:' + sz + ';vertical-align:-0.06em;display:inline-block;margin:0 .1em';
    if (o.src) return '<img src="' + esc(o.src) + '" alt="" style="' + st + ';object-fit:contain" draggable="false">';
    var f = OBJ[o.kind]; if (!f) return '';
    return '<svg aria-hidden="true" viewBox="0 0 40 40" style="' + st + '">' + f(c, c2) + '</svg>';
  }
  C.objectSVG = function (kind, c, c2) { var f = OBJ[kind]; return f ? '<svg aria-hidden="true" viewBox="0 0 40 40">' + f(c || 'currentColor', c2 || '#fff') + '</svg>' : ''; };

  /* objects picked from the title's own words when the curator has not placed any */
  var WORD_OBJ = [[/sun|summer|해|여름|햇/i, 'sun'], [/moon|night|밤|달/i, 'moon'], [/star|별/i, 'star'], [/eye|look|see|눈|보/i, 'eye'], [/love|heart|사랑|마음/i, 'heart'],
    [/sea|wave|water|바다|물/i, 'wave'], [/home|house|집|방/i, 'house'], [/snow|winter|겨울|눈송/i, 'flake'], [/flower|spring|꽃|봄/i, 'flower'], [/song|music|노래|음악/i, 'note']];
  C.autoObjects = function (title, works) {
    var words = String(title || '').split(/\s+/).filter(Boolean), out = [], used = {};
    words.forEach(function (w, i) {
      for (var j = 0; j < WORD_OBJ.length; j++) if (WORD_OBJ[j][0].test(w) && !used[WORD_OBJ[j][1]]) { used[WORD_OBJ[j][1]] = 1; out.push({ kind: WORD_OBJ[j][1], at: i, size: 1 }); break; }
    });
    var fill = ['star', 'eye', 'hand', 'sun', 'moon'];
    (works || []).forEach(function (w) { var k = MEDIUM_OBJ[w.medium]; if (k && !used[k]) { used[k] = 1; fill.unshift(k); } });
    var slots = words.length <= 1 ? [0] : words.length <= 3 ? [0, words.length - 1] : [0, Math.floor(words.length / 2), words.length - 1];
    slots.forEach(function (at, k) {
      if (out.length >= 3 || out.some(function (o) { return o.at === at; })) return;
      var kind = fill.filter(function (f) { return !used[f]; })[0] || 'star'; used[kind] = 1;
      out.push({ kind: kind, at: at, size: [0.9, 0.8, 0.7][k] || 0.8 });
    });
    return out.sort(function (a, b) { return a.at - b.at; });
  };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function hk(s) { return /[㄰-㆏가-힯]/.test(s); }
  function kr(s) { s = esc(s); return hk(s) ? '<span style="font-family:' + KR + ';font-weight:600;letter-spacing:-.05em">' + s + '</span>' : s; }

  /* split words into n lines of near-equal visual length */
  function balance(words, n) {
    if (words.length <= n) return words.map(function (w) { return [w]; });
    var len = function (w) { return [...w].reduce(function (a, c) { return a + (hk(c) ? 1.7 : 1); }, 0) + 1; };
    var total = words.reduce(function (a, w) { return a + len(w); }, 0), lines = [[]], acc = 0;
    words.forEach(function (w, i) {
      var target = total * lines.length / n;
      if (lines[lines.length - 1].length && acc + len(w) / 2 > target && lines.length < n && words.length - i >= n - lines.length) lines.push([]);
      lines[lines.length - 1].push(w); acc += len(w);
    });
    return lines;
  }

  C.defaults = function (number, card, title) {
    var c = card || {};
    var n = Math.max(0, number | 0), long = String(title || '').split(/\s+/).length > 4;
    return {
      style: c.style || (long ? ['list', 'rebus'][n % 2] : ['specimen', 'list', 'rebus'][n % 3]),
      tone: c.tone || ['mid', 'calm', 'bold'][Math.floor(n / 3) % 3],
      hue: c.hue != null ? c.hue : n % 4,
      ratio: c.ratio === 'portrait' ? 'portrait' : 'square',
      layout: c.layout === 'b' ? 'b' : 'a',
      align: c.align === 'center' ? 'center' : 'fill',
      face: c.face || null,
      objects: Array.isArray(c.objects) ? c.objects : null
    };
  };

  /* ---------- builders: each returns the board's inner HTML; fit() sizes it afterwards ---------- */
  function buildList(o, T, W, H) {
    var F = C.LIST_FACES[o.face] || C.LIST_FACES.montagu, works = o.works.map(function (w) { return w.title; });
    var words = o.title.split(/\s+/).filter(Boolean);
    var num = function (i) { return '<span class="n" style="position:absolute;' + MONO + ';color:' + T.ink + '">(' + (i < 9 ? '0' : '') + (i + 1) + ')</span>'; };
    /* only Latin turns on its side: Hangul titles stay across, and Hangul works stay in the rows */
    var side = []; works.forEach(function (w, i) { if (!hk(w) && side.length < 2) side.push(i); });
    var layout = hk(o.title) || works.length < 3 ? 'a' : o.layout;
    var h = '', titleLines = balance(words, words.length > 1 ? 2 : 1).map(function (l) { return l.join(' '); });
    if (layout === 'a') {
      titleLines.forEach(function (l) { h += '<div class="t" style="' + F[0] + ';color:' + T.ink + '">' + kr(l) + '</div>'; });
      if (works.length < 3) side = [];
      side.forEach(function (i, k) { h += '<div class="v' + (k ? ' vr' : '') + '" style="' + F[1] + ';color:' + T.acc + '">' + kr(works[i]) + '</div>'; });
    } else {
      titleLines.forEach(function (l) { h += '<div class="v" style="' + F[0] + ';color:' + T.ink + '">' + kr(l) + '</div>'; });
      side = [];
    }
    works.forEach(function (w, i) { if (side.indexOf(i) < 0) h += '<div class="s" style="' + F[1] + ';color:' + (i % 2 ? T.soft : T.ink) + '">' + kr(w) + '</div>' + num(i); });
    return { html: h, pad: 22, gap: 12, lh: 0.86 };
  }
  function buildRebus(o, T, W, H) {
    var words = o.title.split(/\s+/).filter(Boolean), objs = o.objects || C.autoObjects(o.title, o.works);
    var cols = [T.acc, T.acc2, T.ink], it = "font-family:'Avara',serif;font-style:italic;font-weight:700;letter-spacing:-.02em";
    var at = {}; objs.forEach(function (ob, k) { (at[Math.min(ob.at | 0, words.length - 1)] = at[Math.min(ob.at | 0, words.length - 1)] || []).push([ob, k]); });
    var idx = 0, lines = balance(words, Math.min(words.length, 3) || 1);
    var hl = lines.map(function (l) {
      return '<div class="hl" style="letter-spacing:-.055em">' + l.map(function (w) {
        var i = idx++, wd = (i % 3 === 1 && !hk(w)) ? '<span style="' + it + '">' + esc(w) + '</span>' : kr(w);
        (at[i] || []).forEach(function (p) { var ob = p[0]; wd += objHTML(ob, cols[p[1] % 3], cols[(p[1] + 1) % 3] === T.ink ? T.bg : T.ink, (0.78 * (ob.size || 1)).toFixed(2) + 'em'); });
        return wd;
      }).join(' ') + '</div>';
    }).join('');
    var media = {}; o.works.forEach(function (w) { media[w.medium] = (media[w.medium] || 0) + 1; });
    var wk = o.works.slice(0, 10).map(function (w, i) { return '<span style="white-space:nowrap;display:inline-block">' + kr(w.title) + objHTML({ kind: MEDIUM_OBJ[w.medium] || 'star' }, cols[i % 3], T.bg) + '</span>'; }).join(' ');
    var ta = o.align === 'center' ? 'text-align:center' : 'text-align:justify;text-align-last:center';
    var fs = H > W ? 25 : o.works.length > 8 ? 19 : 22, n = o.works.length;
    var h = '<div class="top" style="position:absolute;left:28px;right:28px;top:28px;display:flex;justify-content:space-between;align-items:center;' + MONO + '"><span>An edit of ' + n + '</span>' + objHTML({ kind: 'ast' }, T.acc, T.acc, '20px') + '<span>' + Object.keys(media).map(function (m) { return media[m] + ' ' + m.toLowerCase(); }).join(' / ') + '</span></div>' + hl +
      '<div class="wk" style="position:absolute;left:28px;right:28px;bottom:66px;font-size:' + fs + 'px;line-height:1.3;letter-spacing:-.03em;' + ta + '">' + wk + '</div>' +
      '<div class="bot" style="position:absolute;left:28px;right:28px;bottom:28px;display:flex;justify-content:flex-end;align-items:flex-end;' + MONO + '"><span style="display:inline-flex;align-items:center;gap:8px">Open ' + objHTML({ kind: 'arrow' }, T.ink, T.ink, '18px') + '</span></div>';
    return { html: h, pad: 28, gap: 18, lh: 0.9, font: "font-family:'Karrik'," + KR };
  }
  function buildSpec(o, T, W, H) {
    var D = C.SPEC_FACES[o.face] || C.SPEC_FACES.avara, words = o.title.split(/\s+/).filter(Boolean);
    var parts = words.length > 4 ? balance(words, 3).map(function (l) { return l.join(' '); }) : words.length >= 3 ? [words[0], words.slice(1, -1).join(' '), words[words.length - 1]] : words.length === 2 ? [words[0], '', words[1]] : [words[0] || '', '', ''];
    var lab = function (s) { return s ? '<span style="background:' + T.lab + ';color:' + T.ink + ';padding:3px 6px;' + MONO + ';white-space:nowrap">' + esc(s) + '</span>' : ''; };
    var plain = function (s) { return s ? '<span style="' + MONO + ';color:' + T.ink + ';white-space:nowrap">' + esc(s) + '</span>' : ''; };
    var w = o.works.map(function (x) { return x.title; }), rest = w.slice(6).join(', ');
    var g = 'display:grid;grid-template-columns:repeat(6,minmax(0,1fr));column-gap:12px;align-items:start';
    var h = '<div class="top" style="position:absolute;left:24px;right:24px;top:24px;' + g + '"><div style="grid-column:1 / span 2">' + lab(w[0]) + '</div><div style="grid-column:3 / span 2">' + plain(w[1]) + '</div><div style="grid-column:5 / span 2;text-align:right">' + lab(w[2]) + '</div></div>' +
      '<div class="d1" style="' + D[0] + ';color:' + T.ink + '">' + kr(parts[0]) + '</div>' +
      (parts[1] ? '<div class="d2" style="' + D[1] + ';color:' + T.acc + '">' + kr(parts[1]) + '</div>' : '') +
      (parts[2] ? '<div class="d3" style="' + D[2] + ';color:' + T.ink + '">' + kr(parts[2]) + '</div>' : '') +
      '<div class="cu" style="position:absolute;' + MONO + ';color:' + T.acc + '">(Curation)</div>' +
      '<div class="bot" style="position:absolute;left:24px;right:24px;bottom:24px;' + g + ';row-gap:8px">' +
      '<div style="grid-column:1 / span 3;' + MONO + ';text-transform:none;letter-spacing:.01em">' + esc(o.subtitle || (w.length + ' works')) + '</div><div style="grid-column:4 / span 3;text-align:right">' + lab(w[3]) + '</div>' +
      '<div style="grid-column:1 / span 2">' + plain(w[4]) + '</div><div style="grid-column:3 / span 2">' + lab(w[5]) + '</div><div style="grid-column:5 / span 2;text-align:right;overflow:hidden;text-overflow:ellipsis">' + plain(rest) + '</div></div>';
    return { html: h, pad: 24, gap: 12, lh: 0.8, k: D[3] };
  }

  /* ---------- fitting ---------- */
  function fit(R, style, P, G, LH) {
    var W = R.offsetWidth - 2 * P, H = R.offsetHeight - 2 * P;
    var $ = function (q) { return Array.prototype.slice.call(R.querySelectorAll(q)); };
    var nat = function (e) { e.style.position = 'absolute'; e.style.whiteSpace = 'nowrap'; e.style.lineHeight = LH; e.style.fontSize = '100px'; e.style.left = '0'; e.style.top = '0'; e.style.transform = 'none'; return Math.max(1, e.offsetWidth) / 100; };
    var put = function (e, x, y, fs) { e.style.fontSize = fs.toFixed(2) + 'px'; e.style.left = x.toFixed(1) + 'px'; e.style.top = y.toFixed(1) + 'px'; };
    var vput = function (e, x, y, fs, len) { put(e, x, y + len, fs); e.style.transformOrigin = '0 0'; e.style.transform = 'rotate(-90deg)'; };
    if (style === 'rebus') {
      var top = R.querySelector('.top'), wk = R.querySelector('.wk'), hl = $('.hl'), center = R.dataset.align === 'center';
      var avail = H - top.offsetHeight - wk.offsetHeight - 38 - G * 2;
      var ks = hl.map(nat), fmin = Math.min.apply(null, ks.map(function (k) { return W / k; }));
      var f0 = ks.map(function (k) { return center ? fmin : Math.min(W / k, fmin * 1.45); });
      var sum = f0.reduce(function (a, b) { return a + b * LH; }, 0) + G * 0.4 * (hl.length - 1), sc = Math.min(1, avail / sum);
      var y = P + top.offsetHeight + G + Math.max(0, (avail - sum * sc) / 2);
      hl.forEach(function (e, i) { var fs = f0[i] * sc; put(e, P + (W - fs * ks[i]) / 2, y, fs); y += fs * LH + G * 0.4; });
      return;
    }
    if (style === 'specimen') {
      var k = +R.dataset.k || 1, d1 = R.querySelector('.d1'), d2 = R.querySelector('.d2'), d3 = R.querySelector('.d3'), cu = R.querySelector('.cu');
      var topH = R.querySelector('.top').offsetHeight, botH = R.querySelector('.bot').offsetHeight;
      var room = H - topH - botH - 2 * G;
      var s1 = Math.min(W / nat(d1) * 0.98, (R.offsetHeight > R.offsetWidth ? 182 : 196) * k * Math.min(1, room / 300));
      var n2 = d2 ? nat(d2) : 1, n3 = d3 ? nat(d3) : 1;
      var s2 = d2 ? Math.min(s1 * 0.72, W / n2 * 0.96) : 0, s3 = d3 ? Math.min(s1 * 0.5, W / n3 * 0.7) : 0;
      var t2 = s1 * 0.56, t3 = (d2 ? t2 + s2 * 1.03 : s1 * 0.86), blockH = t3 + s3 * 0.9;
      var y0 = P + topH + G + Math.max(0, (room - blockH) / 2);
      put(d1, P - 8 * k, y0, s1);
      if (d2) put(d2, P + W - s2 * n2 - 2, y0 + t2, s2);
      if (d3) put(d3, P, y0 + t3, s3);
      cu.style.right = P + 'px'; cu.style.top = (y0 + (d3 ? t3 + s3 * 0.25 : t2 + s2 * 0.3)).toFixed(1) + 'px';
      return;
    }
    var y = P, remH = H - 8, x0 = P, x1 = P + W;
    $('.t').forEach(function (e) { var fs = W / nat(e); put(e, P, y, fs); y += fs * LH + G; remH = P + H - 8 - y; });
    $('.v').forEach(function (e) { var fs = remH / nat(e), w = fs * LH; if (e.classList.contains('vr')) { x1 -= w; vput(e, x1, y, fs, remH); x1 -= G; } else { vput(e, x0, y, fs, remH); x0 += w + G; } });
    var sw = x1 - x0, ss = $('.s'), ns = $('.n'), kk = ss.map(nat), gs = G * 0.5;
    var nh = kk.map(function (q) { return sw / q * LH; }), tot = nh.reduce(function (a, b) { return a + b; }, 0) + gs * (ss.length - 1);
    var sc2 = Math.min(1, remH / tot), extra = sc2 < 1 ? 0 : (remH - tot) / Math.max(1, ss.length - 1);
    ss.forEach(function (e, i) {
      var fs = sw / kk[i] * sc2; put(e, x0, y, fs);
      var n = ns[i]; if (n) { if (sw - fs * kk[i] > 34) { n.style.left = (x1 - n.offsetWidth).toFixed(1) + 'px'; n.style.top = (y + fs * 0.08).toFixed(1) + 'px'; } else n.style.display = 'none'; }
      y += fs * LH + gs + extra;
    });
  }

  function render(el, opts, state) {
    var o = Object.assign({}, C.defaults(opts.number, opts.card, opts.title), { title: String(opts.title || 'Untitled').trim() || 'Untitled', subtitle: opts.subtitle || '', works: (opts.works || []).filter(function (w) { return w && w.title; }) });
    var T = C.colours(o.tone, o.hue), W = 640, H = o.ratio === 'portrait' ? 853 : 640;
    var b = o.style === 'rebus' ? buildRebus(o, T, W, H) : o.style === 'list' ? buildList(o, T, W, H) : buildSpec(o, T, W, H);
    el.style.position = el.style.position || 'relative'; el.style.overflow = 'hidden'; el.style.aspectRatio = W + ' / ' + H; el.style.background = T.bg;
    var R = document.createElement('div');
    R.setAttribute('aria-hidden', 'true');
    R.dataset.align = o.align; if (b.k) R.dataset.k = b.k;
    R.style.cssText = 'position:absolute;left:0;top:0;width:' + W + 'px;height:' + H + 'px;overflow:hidden;background:' + T.bg + ';color:' + T.ink + ';transform-origin:0 0;visibility:hidden;' + (b.font || '');
    R.innerHTML = b.html;
    if (state.board) state.board.remove();
    el.appendChild(R); state.board = R;
    var scale = function () { R.style.transform = 'scale(' + (el.clientWidth / W) + ')'; };
    var go = function () { if (state.board !== R) return; fit(R, o.style, b.pad, b.gap, b.lh); scale(); R.style.visibility = 'visible'; };
    scale();
    var fonts = document.fonts;
    if (fonts && fonts.load) {
      var need = ["900 100px Avara", "italic 700 100px Avara", "100px Karrik", "100px Bagnard", "100px Herbiflora", "700 100px 'Montagu Slab'", "100px 'Instrument Serif'", "100px 'Space Mono'"];
      Promise.all(need.map(function (f) { return fonts.load(f).catch(function () {}); })).then(function () { return fonts.ready; }).then(go, go);
      setTimeout(go, 2500);
    } else go();
    state.scale = scale;
  }

  C.mount = function (el, opts) {
    C.loadFonts();
    var state = {};
    render(el, opts, state);
    var ro = root.ResizeObserver ? new ResizeObserver(function () { state.scale && state.scale(); }) : null;
    if (ro) ro.observe(el);
    return {
      update: function (next) { opts = next; render(el, opts, state); },
      destroy: function () { if (ro) ro.disconnect(); if (state.board) state.board.remove(); }
    };
  };
  root.LectaCard = C;
})(typeof window !== 'undefined' ? window : this);
