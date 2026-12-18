/* Shared by THE SPREAD, THE EDIT and AFTERIMAGE. Edit here once; the templates load this file. */
/* ==========================================================================
   Lecta template core
   - blog style input parsing (paragraphs, "> quote", **bold**, *italic*)
   - content buckets and the spread planner (same data, rule based layouts)
   - load covers, extract palettes, build themes
   - scenes: stills the author inserts. No scene means the cover is shown instead
   - embed channel: the curation editor feeds data in with postMessage
   - preview controls (prototype only, removed on merge)
   ========================================================================== */
(function (root) {
  'use strict';
  var P = root.LectaPalette, S = root.LectaSamples;
  var L = root.Lecta = {};
  var clamp = function (v, a, b) { return Math.min(b, Math.max(a, v)); };

  L.reduced = !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var MEDIA = { film: 'Film', series: 'Series', book: 'Book', album: 'Album', track: 'Track', performance: 'Performance', exhibition: 'Exhibition' };
  L.mediumLabel = function (it) { return MEDIA[it.medium] || 'Film'; };
  L.pad = function (n) { return (n < 10 ? '0' : '') + n; };

  /* ---------- text ---------- */
  L.esc = function (s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };
  /* escape first, then allow only **bold**, *italic* and line breaks */
  L.rich = function (s) {
    var e = L.esc(s);
    e = e.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>').replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
    return e.replace(/\n/g, '<br>');
  };
  L.parseNote = function (raw) {
    var paras = [], quotes = [], quoteAt = 0, seenQuote = false;
    String(raw || '').replace(/\r/g, '').split(/\n{2,}/).forEach(function (b) {
      b = b.trim();
      if (!b) return;
      if (b.charAt(0) === '>') {
        var q = b.replace(/^>\s*/gm, '').trim();
        if (q) { quotes.push(q); if (!seenQuote) { quoteAt = paras.length; seenQuote = true; } }
      } else { paras.push(b); }
    });
    return { paras: paras, quotes: quotes, quoteAt: quoteAt };
  };
  /* length bucket decides which layouts are allowed */
  L.bucket = function (len, n) {
    if (!len) return 'none';
    if (len <= 90 && n <= 1) return 'line';
    if (len <= 260 && n <= 2) return 'short';
    if (len <= 600 && n <= 4) return 'medium';
    return 'long';
  };
  /* visual length: Hangul and CJK count wider */
  L.vlen = function (s) {
    var n = 0; s = String(s);
    for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i); n += (c >= 0x1100 && c <= 0xD7FF) || (c >= 0x3000 && c <= 0x9FFF) ? 1.7 : 1; }
    return n;
  };
  /* title size class: every template maps t1..t5 to its own type scale */
  L.tcls = function (s) {
    var v = L.vlen(s);
    return v <= 10 ? 't1' : v <= 20 ? 't2' : v <= 34 ? 't3' : v <= 56 ? 't4' : 't5';
  };
  L.hk = function (s) { return /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF]/.test(s) ? 'hk' : ''; };
  L.metaLine = function (it) { return [L.mediumLabel(it), it.year].filter(Boolean).join(', '); };
  L.credit = function (it) { return [it.creator, it.year].filter(Boolean).join(', '); };
  L.workMeta = function (it) {
    var E = L.esc, r = [];
    if (it.creator) r.push(['Creator', it.creator]);
    r.push(['Medium', L.mediumLabel(it)]);
    if (it.year) r.push(['Year', it.year]);
    if (it.theme && it.theme.name) r.push(['Color', it.theme.name]);
    var listen = '';
    if (it.medium === 'album' || it.medium === 'track') {
      var q = encodeURIComponent((it.title + ' ' + it.creator).trim());
      listen = '<dt>Listen</dt><dd>' + [
        ['Spotify', 'https://open.spotify.com/search/' + q],
        ['Apple Music', 'https://music.apple.com/search?term=' + q],
        ['YouTube Music', 'https://music.youtube.com/search?q=' + q]
      ].map(function (x) { return '<a href="' + x[1] + '" target="_blank" rel="noreferrer noopener">' + x[0] + '</a>'; }).join(', ') + '</dd>';
    }
    return '<dl class="meta">' + r.map(function (x) { return '<dt>' + x[0] + '</dt><dd>' + E(x[1]) + '</dd>'; }).join('') + listen + '</dl>';
  };

  /* paragraphs and the explicit quote, in the author's order */
  L.bodyHTML = function (it, o) {
    o = o || {};
    var out = '', q = it.quote;
    it.paras.forEach(function (p, i) {
      if (q && !o.noQuote && i === it.quoteAt) out += '<blockquote class="pq ' + (L.hk(q) ? 'kr' : '') + '">' + L.rich(q) + '</blockquote>';
      out += '<p>' + L.rich(p) + '</p>';
    });
    if (q && !o.noQuote && it.quoteAt >= it.paras.length) out += '<blockquote class="pq ' + (L.hk(q) ? 'kr' : '') + '">' + L.rich(q) + '</blockquote>';
    return out;
  };

  /* ---------- item model ---------- */
  /* the one-line reason and the long note are read as one text, reason first */
  function sceneOf(x) {
    if (!x) return null;
    if (typeof x === 'string') x = { src: x };
    var src = x.src || (x.kind ? S.svgUri(S.ART.photo(x.colors)) : null);
    var g = x.grid && +x.grid.c ? { c: clamp(Math.round(+x.grid.c), 2, 12), r: clamp(Math.round(+x.grid.r || 4), 1, 12), x: x.grid.x ? clamp(Math.round(+x.grid.x), 1, 12) : 0 } : null;
    if (g && g.x && g.x + g.c > 13) g.x = 13 - g.c;
    return src ? { src: src, caption: String(x.caption || '').trim(), ar: x.ar || null, grid: g } : null;
  }
  L.normalizeItem = function (raw, i) {
    var reason = String(raw.reason || '').trim();
    var text = [reason, raw.note].filter(function (v) { return v && String(v).trim(); }).join('\n\n');
    var pn = L.parseNote(text), len = pn.paras.join('').length;
    var coverSrc = raw.cover && raw.cover.src ? raw.cover.src : null;
    if (!coverSrc && raw.art && !raw.noCover) coverSrc = S.svgUri(S.ART[raw.art.kind](raw.art.colors, raw.title, raw.creator));
    var all = (raw.scenes || []).map(sceneOf).filter(Boolean);
    /* scenes the author placed on the grid get their own photo page after the work; the rest go to the layout */
    var scenes = all.filter(function (sc) { return !sc.grid; }), gridScenes = all.filter(function (sc) { return sc.grid; });
    var legacy = sceneOf(raw.photo); if (legacy && !scenes.length) scenes = [legacy];
    return {
      id: String(raw.id || ('w' + i)),
      medium: MEDIA[raw.medium] ? raw.medium : 'film',
      title: String(raw.title || '').trim() || 'Untitled',
      creator: String(raw.creator || '').trim(),
      year: raw.year ? String(raw.year) : '',
      reason: reason,
      paras: pn.paras, quote: pn.quotes[0] || '', quoteAt: pn.quoteAt,
      noteLen: len, bucket: L.bucket(len, pn.paras.length),
      featured: !!raw.featured,
      layout: raw.layout && raw.layout !== 'auto' ? String(raw.layout) : '',
      cover: { src: coverSrc, ar: 0.667, placeholder: !coverSrc },
      scenes: scenes, gridScenes: gridScenes,
      photo: scenes[0] || gridScenes[0] || null,
      palette: raw.palette || null
    };
  };

  /* Many cover hosts send no CORS headers, and some answer slowly. Pixel access (for the palette) needs a CORS
     load; showing the image does not. So a stored palette skips the pixel work, a slow host never hides the
     image (only a real load error does), and each address is loaded once per page, not on every edit. */
  var imgMemo = {};
  L.loadImage = function (src, opts) {
    opts = opts || {};
    if (!src) return Promise.resolve({ img: null, state: 'error' });
    var key = (opts.pixels ? 'p:' : 'v:') + src;
    if (imgMemo[key]) return imgMemo[key];
    function attempt(cors) {
      return new Promise(function (res) {
        var img = new Image(), done = false;
        var fin = function (v) { if (done) return; done = true; clearTimeout(t); res(v); };
        var t = setTimeout(function () { fin({ img: null, state: 'timeout' }); }, opts.timeout || 5000);
        img.onload = function () {
          img.lectaOpaque = !cors;
          var r = { img: img, state: 'ok' };
          /* arrived after the timeout: the next run gets its real shape */
          if (done) imgMemo[key] = Promise.resolve(r); else fin(r);
        };
        img.onerror = function () { fin({ img: null, state: 'error' }); };
        img.referrerPolicy = 'no-referrer';
        if (cors) img.crossOrigin = 'anonymous';
        img.src = src;
      });
    }
    var job;
    if (src.indexOf('data:') === 0) job = attempt(false).then(function (r) { if (r.img) r.img.lectaOpaque = false; return r; });
    else if (opts.pixels) job = attempt(true).then(function (r) { return r.state === 'error' ? attempt(false) : r; });
    else job = attempt(false);
    imgMemo[key] = job;
    return job;
  };
  L.sample = function (img) { if (!img || img.lectaOpaque) return []; try { return P.extract(img); } catch (e) { return []; } };

  /* images -> swatches -> themes. A stored palette skips the pixel work entirely. */
  L.prepareItem = function (it) {
    var stored = it.palette && it.palette.length ? P.hydrate(it.palette) : [];
    var pixels = !stored.length;
    var sceneJobs = it.scenes.map(function (sc) {
      return L.loadImage(sc.src, { pixels: pixels }).then(function (r) {
        if (r.img) sc.ar = clamp(r.img.naturalWidth / r.img.naturalHeight, 0.4, 2.6);
        sc.img = r.img;
        /* a slow host keeps its place on the page; only a broken address is left out */
        return r.state === 'error' ? null : sc;
      });
    });
    return Promise.all([L.loadImage(it.cover.src, { pixels: pixels }), Promise.all(sceneJobs)]).then(function (res) {
      var r = res[0], img = r.img, sw = stored;
      it.scenes = res[1].filter(Boolean); it.photo = it.scenes[0] || null;
      if (img) {
        it.cover.ar = clamp(img.naturalWidth / img.naturalHeight, 0.45, 2.2);
        if (!sw.length) sw = L.sample(img);
      } else if (r.state === 'error') { it.cover.src = null; }
      else if (it.medium === 'album' || it.medium === 'track') { it.cover.ar = 1; }
      if (!sw.length && it.photo && it.photo.img) sw = L.sample(it.photo.img);
      it.cover.placeholder = !it.cover.src;
      it.theme = P.buildWorkTheme(sw, it.id + it.title);
      it.palette = P.pack(sw);
      it.scenes.forEach(function (sc) { delete sc.img; });
      return it;
    });
  };

  /* ---------- spread planner ----------
     types: { name: { fits:[buckets], weight:'dense|mid|sparse', needs:fn(item), feature:bool, spaced:n } }
     A type may carry kind: 'page' | 'inset' | 'full' | 'quote' | 'plate'. An item whose author picked a layout
     (item.layout) gets the first type of that kind, as long as the item can fill it. Otherwise the rules decide.
     Rules: never the same type twice, never two dense in a row, never three sparse in a row.
     Returns [{type, variant, bucket}] where variant counts earlier uses of that type. */
  L.plan = function (items, types) {
    var names = Object.keys(types), out = [], counts = {}, hist = [];
    items.forEach(function (it, i) {
      if (it.layout) {
        /* an explicit choice is honoured even when the automatic rule would not pick it:
           a missing scene is covered by the cover, a missing quote by the opening sentence */
        var kinded = names.filter(function (n) { return types[n].kind === it.layout; });
        var want = kinded.filter(function (n) { var t = types[n]; return (!t.needs || t.needs(it)) && t.fits.indexOf(it.bucket) > -1; })[0] ||
          kinded.filter(function (n) { var t = types[n]; return !t.needs || t.needs(it); })[0] || kinded[0];
        if (want && it.layout === 'quote' && !it.quote) {
          var lead = (it.reason || it.paras[0] || it.title).replace(/\*+/g, '');
          var cut = lead.match(/^[^.!?。]{8,120}[.!?。]/);
          it.quote = (cut ? cut[0] : lead.slice(0, 120)).trim();
        }
        if (want) { counts[want] = (counts[want] || 0) + 1; hist.push(want); out.push({ type: want, variant: counts[want] - 1, bucket: it.bucket, chosen: true,
          /* the author's layout is kept, but when the writing is longer than it was drawn for the page reflows it */
          over: types[want].fits.indexOf(it.bucket) < 0 }); return; }
      }
      var c = names.filter(function (n) {
        var t = types[n];
        return t.fits.indexOf(it.bucket) > -1 && (!t.needs || t.needs(it));
      });
      if (!c.length) c = [names[0]];
      var feat = c.filter(function (n) { return types[n].feature; });
      if ((it.featured || it.photo) && feat.length) c = feat;
      var order = c.map(function (_, j) { return c[(j + i) % c.length]; });
      /* a type flagged prefer wins when the item qualifies (an explicit quote earns its own page) */
      var pref = order.filter(function (n) { return types[n].prefer; });
      if (pref.length) order = pref.concat(order.filter(function (n) { return !types[n].prefer; }));
      var last = hist[hist.length - 1];
      var ok = function (n) {
        var t = types[n];
        if (n === last) return false;
        if (t.weight === 'dense' && hist.length && types[last].weight === 'dense') return false;
        if (t.weight === 'sparse' && hist.length > 1 && types[last].weight === 'sparse' && types[hist[hist.length - 2]].weight === 'sparse') return false;
        if (t.spaced && hist.slice(-t.spaced).indexOf(n) > -1) return false;
        return true;
      };
      var pick = null;
      for (var k = 0; k < order.length; k++) { if (ok(order[k])) { pick = order[k]; break; } }
      if (!pick) pick = order.filter(function (n) { return n !== last; })[0] || order[0];
      counts[pick] = (counts[pick] || 0) + 1;
      hist.push(pick);
      out.push({ type: pick, variant: counts[pick] - 1, bucket: it.bucket });
    });
    L.kinds = names.map(function (n) { return types[n].kind; }).filter(function (k, i, a) { return k && a.indexOf(k) === i; });
    L.planned = out.map(function (o, i) { return { id: items[i].id, type: o.type, kind: types[o.type].kind || '', chosen: !!o.chosen }; });
    return out;
  };

  /* ---------- html helpers ---------- */
  L.themeStyle = function (it) { return P.cssVars(it.theme); };
  /* cover frame always has the cover's own aspect, so object-fit:contain never letterboxes */
  L.cover = function (it, o) {
    o = o || {};
    var st = '--ar:' + it.cover.ar.toFixed(4) + ';' + (o.ch ? '--ch:' + o.ch + ';' : '') + (o.cw ? '--cw:' + o.cw + ';' : '') + (o.style || '');
    if (it.cover.src) {
      return '<figure class="cv ' + (o.cls || '') + '" style="' + st + '"><img referrerpolicy="no-referrer" src="' + L.esc(it.cover.src) + '" alt="' + L.esc(it.title) + (it.creator ? ', ' + L.esc(it.creator) : '') + '" decoding="async" draggable="false"></figure>';
    }
    return '<div class="cv ph ' + (o.cls || '') + '" style="' + st + '" role="img" aria-label="' + L.esc(it.title) + '"><span class="ph-m">' + L.esc(L.mediumLabel(it)) + '</span><span class="ph-t">' + L.esc(it.title) + '</span></div>';
  };

  /* the visual of a work: the author's first scene, or the cover when there is none */
  L.visual = function (it, o) {
    var sc = it.scenes && it.scenes[0];
    if (!sc) return L.cover(it, o);
    return L.figure(sc, it.title, o);
  };
  L.figure = function (sc, alt, o) {
    o = o || {};
    var st = '--ar:' + (sc.ar || 1.5).toFixed(4) + ';' + (o.ch ? '--ch:' + o.ch + ';' : '') + (o.cw ? '--cw:' + o.cw + ';' : '') + (o.style || '');
    return '<figure class="cv ' + (o.cls || '') + '" style="' + st + '"><img referrerpolicy="no-referrer" src="' + L.esc(sc.src) + '" alt="' + L.esc(sc.caption || alt || '') + '" decoding="async" draggable="false"></figure>';
  };
  /* ---------- typography ----------
     Free (SIL Open Font License) faces only. Each face pairs a Latin and a Hangul font so Korean never falls back
     to a system face. The author styles seven text roles one by one (cover title, cover subtitle, editor's note,
     work titles, reading text, quotes, labels): face, size, weight, tracking, case, alignment and italic.
     The older two-preset form (title, body, titleSize, bodySize) still works and is read as role defaults. */
  var GF = 'https://fonts.googleapis.com/css2?display=swap&';
  var PRETENDARD = 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css';
  var MYEONGJO = 'family=Nanum+Myeongjo:wght@400;700;800';
  L.FACES = {
    bodoni: { name: 'Bodoni Moda', stack: "'Bodoni Moda','Nanum Myeongjo',serif", css: [GF + 'family=Bodoni+Moda:ital,opsz,wght@0,6..96,400..900;1,6..96,400..900&' + MYEONGJO] },
    instrument: { name: 'Instrument', stack: "'Instrument Serif','Nanum Myeongjo',serif", w: 400, css: [GF + 'family=Instrument+Serif:ital@0;1&' + MYEONGJO] },
    fraunces: { name: 'Fraunces', stack: "'Fraunces','Nanum Myeongjo',serif", css: [GF + 'family=Fraunces:ital,opsz,wght@0,9..144,300..900;1,9..144,300..900&' + MYEONGJO] },
    dmserif: { name: 'DM Serif', stack: "'DM Serif Display','Gowun Batang',serif", w: 400, css: [GF + 'family=DM+Serif+Display:ital@0;1&family=Gowun+Batang:wght@400;700'] },
    anton: { name: 'Anton', stack: "'Anton','Black Han Sans',sans-serif", w: 400, css: [GF + 'family=Anton&family=Black+Han+Sans'] },
    archivo: { name: 'Archivo Cond.', stack: "'Archivo','Pretendard Variable','Pretendard',sans-serif", stretch: '68%', css: [GF + 'family=Archivo:ital,wdth,wght@0,62..125,100..900;1,62..125,100..900', PRETENDARD] },
    black: { name: 'Archivo Black', stack: "'Archivo Black','Black Han Sans',sans-serif", w: 400, css: [GF + 'family=Archivo+Black&family=Black+Han+Sans'] },
    grotesk: { name: 'Space Grotesk', stack: "'Space Grotesk','Pretendard Variable','Pretendard',sans-serif", css: [GF + 'family=Space+Grotesk:wght@300..700', PRETENDARD] },
    mono: { name: 'Plex Mono', stack: "'IBM Plex Mono','IBM Plex Sans KR',monospace", css: [GF + 'family=IBM+Plex+Mono:ital,wght@0,300;0,400;0,500;0,700;1,400&family=IBM+Plex+Sans+KR:wght@300;400;500;700'] },
    puddles: { name: 'Rubik Puddles', stack: "'Rubik Puddles','Black Han Sans',sans-serif", w: 400, css: [GF + 'family=Rubik+Puddles&family=Black+Han+Sans'] },
    /* from the usemodify.com selection of free faces; Hangul in Pretendard gothic */
    syne: { name: 'Syne', stack: "'Syne','Pretendard Variable','Pretendard',sans-serif", css: [GF + 'family=Syne:wght@400..800', PRETENDARD], modify: true },
    youngserif: { name: 'Young Serif', stack: "'Young Serif','Pretendard Variable','Pretendard',serif", w: 400, css: [GF + 'family=Young+Serif', PRETENDARD], modify: true },
    cormorant: { name: 'Cormorant', stack: "'Cormorant','Pretendard Variable','Pretendard',serif", css: [GF + 'family=Cormorant:ital,wght@0,300..700;1,300..700', PRETENDARD], modify: true },
    playfair: { name: 'Playfair', stack: "'Playfair Display','Pretendard Variable','Pretendard',serif", css: [GF + 'family=Playfair+Display:ital,wght@0,400..900;1,400..900', PRETENDARD], modify: true },
    ebgaramond: { name: 'EB Garamond', stack: "'EB Garamond','Pretendard Variable','Pretendard',serif", css: [GF + 'family=EB+Garamond:ital,wght@0,400..800;1,400..800', PRETENDARD], modify: true },
    montagu: { name: 'Montagu Slab', stack: "'Montagu Slab','Pretendard Variable','Pretendard',serif", css: [GF + 'family=Montagu+Slab:opsz,wght@16..144,100..700', PRETENDARD], modify: true },
    jost: { name: 'Jost', stack: "'Jost','Pretendard Variable','Pretendard',sans-serif", css: [GF + 'family=Jost:ital,wght@0,100..900;1,100..900', PRETENDARD], modify: true },
    barlow: { name: 'Barlow Cond.', stack: "'Barlow Condensed','Pretendard Variable','Pretendard',sans-serif", css: [GF + 'family=Barlow+Condensed:ital,wght@0,300;0,500;0,700;0,900;1,400', PRETENDARD], modify: true },
    chivo: { name: 'Chivo', stack: "'Chivo','Pretendard Variable','Pretendard',sans-serif", css: [GF + 'family=Chivo:ital,wght@0,100..900;1,100..900', PRETENDARD], modify: true },
    spacemono: { name: 'Space Mono', stack: "'Space Mono','Pretendard Variable','Pretendard',monospace", css: [GF + 'family=Space+Mono:ital,wght@0,400;0,700;1,400', PRETENDARD], modify: true },
    sometype: { name: 'Sometype Mono', stack: "'Sometype Mono','Pretendard Variable','Pretendard',monospace", css: [GF + 'family=Sometype+Mono:ital,wght@0,400..700;1,400..700', PRETENDARD], modify: true },
    avara: { name: 'Avara', stack: "'Avara','Pretendard Variable','Pretendard',serif", w: 900, css: [PRETENDARD], self: true, modify: true },
    herbiflora: { name: 'Herbiflora', stack: "'Herbiflora','Pretendard Variable','Pretendard',serif", w: 400, css: [PRETENDARD], self: true, modify: true },
    dinish: { name: 'DINish', stack: "'DINish','Pretendard Variable','Pretendard',sans-serif", w: 700, css: [PRETENDARD], self: true, modify: true },
    karrik: { name: 'Karrik', stack: "'Karrik','Pretendard Variable','Pretendard',sans-serif", w: 400, css: [PRETENDARD], self: true, modify: true },
    montagukr: { name: 'Montagu Slab + 고운바탕', stack: "'Montagu Slab','Gowun Batang',serif", css: [GF + 'family=Montagu+Slab:opsz,wght@16..144,100..700&family=Gowun+Batang:wght@400;700'], modify: true },
    pretendard: { name: '프리텐다드', stack: "'Pretendard Variable','Pretendard',-apple-system,'Apple SD Gothic Neo',sans-serif", css: [PRETENDARD] },
    myeongjo: { name: '나눔명조', stack: "'Nanum Myeongjo','Noto Serif KR',serif", css: [GF + MYEONGJO] },
    gowun: { name: '고운바탕', stack: "'Gowun Batang','Noto Serif KR',serif", css: [GF + 'family=Gowun+Batang:wght@400;700'] },
    notoserif: { name: '본명조', stack: "'Noto Serif KR',serif", css: [GF + 'family=Noto+Serif+KR:wght@200..900'] }
  };
  /* what each role styles, across all three templates */
  L.ROLES = {
    coverTitle: '#app :is(.lc-t,h1)',
    coverSub: '#app :is(.lc-sub,.o-sub,.deck)',
    note: '#app :is(.en-tx,.en-lede,.nt,.o-in)',
    heading: '#app :is(h2.ti,.ct .t,.at,.qc b,.cover-lines .t,.idx .t)',
    body: '#app :is(.tx,.lede,.bd,.cb,.qbody,.tbody,.qtx,.pl-b .dc):not(.o-in)',
    quote: '#app :is(blockquote,.pull)',
    label: '#app :is(.lbl,.oval,.meta,.o-eb,.o-by,.o-foot,.eb,.med,.lc-top,.lc-meta,.lc-by,.en-k,.en-meta,.pl-k,.rl,.rr,.pn,.cover-foot)'
  };
  L.TSIZE = { xs: 0.8, sm: 0.9, md: 1, lg: 1.16, xl: 1.36 };
  L.TWEIGHT = { light: 300, regular: 400, bold: 700, black: 900 };
  L.TTRACK = { tight: '-.045em', normal: '0', wide: '.06em', wider: '.16em' };
  var LEGACY_T = { editorial: 'fraunces', grotesk: 'grotesk', black: 'black', mono: 'mono' };
  var LEGACY_B = { sans: 'pretendard', myeongjo: 'myeongjo' };
  L.typeRoles = function (ty) {
    ty = ty || {};
    var r = {}, set = function (keys, k, v) { keys.forEach(function (x) { (r[x] = r[x] || {})[k] = v; }); };
    var T = ['coverTitle', 'heading', 'quote'], B = ['body', 'note', 'coverSub'];
    if (LEGACY_T[ty.title]) set(T, 'font', LEGACY_T[ty.title]);
    if (LEGACY_B[ty.body]) set(B, 'font', LEGACY_B[ty.body]);
    if (ty.titleSize && ty.titleSize !== 'md') set(['coverTitle', 'heading'], 'size', ty.titleSize);
    if (ty.bodySize && ty.bodySize !== 'md') set(B, 'size', ty.bodySize);
    /* the pages' face pairing: gothic Hangul with Karrik, or serif Hangul with serif Latin; the author's own roles still win */
    if (L.pageFace === 'gothic') { set(['body', 'note', 'quote', 'coverSub'], 'font', 'pretendard'); set(['heading', 'coverTitle'], 'font', 'karrik'); }
    else if (L.pageFace === 'serif') { set(['body', 'note', 'quote', 'coverSub'], 'font', 'gowun'); set(['heading', 'coverTitle'], 'font', 'montagukr'); }
    var own = ty.roles || {};
    Object.keys(L.ROLES).forEach(function (k) { var o = own[k]; if (o) for (var p in o) if (o[p] != null) (r[k] = r[k] || {})[p] = o[p]; });
    return r;
  };
  L.loadFonts = function (urls) {
    (urls || []).forEach(function (u) {
      if (document.querySelector('link[data-lf="' + u + '"]')) return;
      var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = u; l.setAttribute('data-lf', u); document.head.appendChild(l);
    });
  };
  L.applyType = function (ty, pageFace) {
    L.pageFace = pageFace || '';
    var roles = L.typeRoles(ty), css = [];
    Object.keys(L.ROLES).forEach(function (k) {
      var o = roles[k]; if (!o) return;
      var d = [], f = L.FACES[o.font];
      if (f) {
        L.loadFonts(f.css); if (f.self) L.lectaFaces();
        d.push('font-family:' + f.stack, 'font-stretch:' + (f.stretch || 'normal'));
        if (!o.weight && f.w) d.push('font-weight:' + f.w);
      }
      if (L.TWEIGHT[o.weight]) d.push('font-weight:' + L.TWEIGHT[o.weight]);
      if (L.TTRACK[o.tracking]) d.push('letter-spacing:' + L.TTRACK[o.tracking]);
      if (o.case === 'upper') d.push('text-transform:uppercase'); else if (o.case === 'none') d.push('text-transform:none');
      if (o.italic != null) d.push('font-style:' + (o.italic ? 'italic' : 'normal')); else if (f) d.push('font-style:normal');
      if (o.align === 'left' || o.align === 'center' || o.align === 'right') d.push('text-align:' + o.align);
      if (L.TSIZE[o.size] && o.size !== 'md') d.push('zoom:' + L.TSIZE[o.size]);
      if (d.length) css.push(L.ROLES[k] + '{' + d.map(function (x) { return x + '!important'; }).join(';') + '}');
    });
    var st = document.getElementById('lecta-type');
    if (!st) { st = document.createElement('style'); st.id = 'lecta-type'; document.head.appendChild(st); }
    st.textContent = css.join('\n');
    L.typeUsed = roles;
  };

  /* ---------- editor's note ----------
     Set like a magazine's letter from the editor: a kicker over a heavy rule, a narrow colophon column (curator,
     works, colours, and the faces in use, each named in its own face) and the letter with a drop cap. */
  L.editorsNote = function (ex) {
    if (!ex.intro || !ex.intro.length) return '';
    var E = L.esc, paras = ex.intro, first = paras[0], rest = paras.slice(1), n = ex.items.length;
    var long = paras.join('').length > 520;
    var faces = [], seen = {}, used = L.typeUsed || {};
    ['coverTitle', 'note', 'body', 'heading'].forEach(function (k) { var f = used[k] && L.FACES[used[k].font]; if (f && !seen[f.name]) { seen[f.name] = 1; faces.push(f); } });
    var chips = (ex.theme.chips || []).slice(0, 3).map(function (c) { return E(c.name); }).join('<br>');
    var meta = '<dl class="en-meta">' + (ex.curator ? '<dt>Curator</dt><dd>' + E(ex.curator) + '</dd>' : '') +
      '<dt>Works</dt><dd>' + n + '</dd>' + (chips ? '<dt>Colours</dt><dd>' + chips + '</dd>' : '') +
      (faces.length ? '<dt>Type</dt><dd>' + faces.map(function (f) { return '<span style="font-family:' + E(f.stack) + (f.stretch ? ';font-stretch:' + f.stretch : '') + '">' + E(f.name) + '</span>'; }).join('<br>') + '</dd>' : '') + '</dl>';
    return '<section class="en sp' + (long ? ' long' : '') + '" data-spread="note">' +
      '<div class="en-head" data-r="up"><span class="en-k">Editor\'s note</span><span class="en-k">' + E(ex.title) + '</span></div>' +
      '<aside class="en-side" data-r="up" data-d="80ms">' + meta + '</aside>' +
      '<div class="en-body" data-r="up" data-d="140ms"><p class="en-lede ' + L.hk(first) + '">' + L.rich(first) + '</p>' +
      (rest.length ? '<div class="en-tx">' + rest.map(function (p) { return '<p>' + L.rich(p) + '</p>'; }).join('') + '</div>' : '') +
      (ex.curator ? '<p class="en-sig"><span>Curated by</span><b class="' + L.hk(ex.curator) + '">' + E(ex.curator) + '</b></p>' : '') + '</div></section>';
  };

  /* ---------- curation cover page ----------
     Two covers. A photo the author uploaded is the cover; without one the cover is typographic.
     The typographic cover borrows from type specimen sheets and studio sites: mono labels in grey tags spread
     across the page, the title in a variable display face whose letters swell under the pointer, and the works
     set as one run of text with their covers inline (a rebus). Hovering a work dims the others and floats its
     cover in the lower right corner; two walls of covers turn slowly at the sides like a gallery's side walls.
     No shapes, no colour fields: colour comes only from the works' own pictures. */
  L.COVER_STYLES = ['editorial', 'specimen', 'typeset', 'collage', 'type', 'index', 'photoindex', 'photo', 'custom', 'search', 'swatch'];
  /* which cover a stored setting gives: none for 'template', the photo cover only when there is a photo */
  L.coverStyle = function (cp0) {
    if (cp0 && cp0.style === 'template') return null;
    var img = !!(cp0 && cp0.image && cp0.image.src);
    /* custom: a finished cover the author made elsewhere, shown as it is. Until it is uploaded, the typographic cover */
    if (cp0 && cp0.style === 'custom') return img ? 'custom' : 'type';
    if (cp0 && (cp0.style === 'search' || cp0.style === 'swatch')) return cp0.style;
    if (cp0 && (cp0.style === 'editorial' || cp0.style === 'specimen' || cp0.style === 'typeset' || cp0.style === 'collage' || cp0.style === 'type' || cp0.style === 'index' || cp0.style === 'photoindex')) return cp0.style;
    return img ? 'photo' : 'type';
  };
  /* Break a title into at most four balanced lines of whole words. L.fit sizes them once they are on the page. */
  L.titleLines = function (tt) {
    var ws = String(tt).trim().split(/\s+/).filter(Boolean), em = function (w) {
      var u = 0; for (var i = 0; i < w.length; i++) u += /[ᄀ-ᇿ㄰-㆏가-힯]/.test(w.charAt(i)) ? 1.8 : 1; return u;
    };
    var total = ws.reduce(function (a, w) { return a + em(w) + 1; }, 0), n = Math.max(1, Math.min(4, ws.length, Math.ceil(total / 11))), lines = [], cur = [], run = 0;
    ws.forEach(function (w, k) {
      cur.push(w); run += em(w) + 1;
      var left = ws.length - k - 1, need = n - lines.length - 1;
      if (need > 0 && (run >= total / n * 0.9 || left === need)) { lines.push(cur.join(' ')); cur = []; run = 0; }
    });
    if (cur.length) lines.push(cur.join(' '));
    return lines;
  };
  /* size each [data-fit] title so its widest line fills the box, within data-fit-h percent of the viewport height */
  L.fit = function (root) {
    [].forEach.call((root || document).querySelectorAll('[data-fit]'), function (h) {
      var ls = h.querySelectorAll('.lc-w'); if (!ls.length || !h.clientWidth) return;
      h.style.fontSize = '100px';
      var w = 0; [].forEach.call(ls, function (l) { w = Math.max(w, l.getBoundingClientRect().width); });
      var z = parseFloat(getComputedStyle(h).zoom) || 1, lh = parseFloat(getComputedStyle(h).lineHeight) / 100 || 0.9;
      var byW = h.clientWidth / (w / z) * 100 * 0.985, byH = (+h.getAttribute('data-fit') || 60) * innerHeight / 100 / (ls.length * lh) / z;
      h.style.fontSize = Math.max(28, Math.min(byW, byH, 640)).toFixed(1) + 'px';
    });
  };
  /* the index covers: the largest size at which the run of titles still fits its box */
  L.fitFill = function (root) {
    [].forEach.call((root || document).querySelectorAll('.lc-fill'), function (box) {
      var run = box.firstElementChild, H = box.clientHeight, W = box.clientWidth; if (!run || !H || !W) return;
      var lo = 14, hi = Math.min(420, H);
      for (var k = 0; k < 18; k++) {
        var m = (lo + hi) / 2; run.style.fontSize = m + 'px';
        if (run.scrollHeight <= H && run.scrollWidth <= W + 1) lo = m; else hi = m;
      }
      run.style.fontSize = (lo * 0.97).toFixed(1) + 'px'; /* a little under the edge, where wrapping flips back and forth */
    });
  };
  /* the typographic covers' three flat colours, from the Material palette nearest the works' colours: the
     uploaded cover photo leads when there is one, then the hero, then the rest, each weighted by its place */
  L.coverColors = function (cp, items, hero) {
    var sw = [], add = function (pal, k) { P.hydrate(pal || []).forEach(function (s) { s.weight *= k; sw.push(s); }); };
    if (cp.palette) add(cp.palette, 3);
    if (hero) add(hero.palette, 2);
    items.slice(0, 12).forEach(function (it, i) { if (it !== hero) add(it.palette, 1 / (1 + i * 0.5)); });
    return P.materialSet(sw, cp.style === 'collage' ? 'bold' : 'modern', cp.seed || 0);
  };
  /* one line of type sized so it runs exactly across its box ([data-hfit]), or down it ([data-vfit]) */
  L.fitLines = function (root) {
    [].forEach.call(root.querySelectorAll('[data-hfit]'), function (el) {
      var box = el.parentNode, W = box.clientWidth; if (!W) return;
      el.style.fontSize = '100px';
      var w = el.scrollWidth || el.getBoundingClientRect().width; if (!w) return;
      var max = +el.getAttribute('data-max') || 900;
      el.style.fontSize = Math.max(9, Math.min(max, 100 * W / w * 0.995)).toFixed(2) + 'px';
    });
    [].forEach.call(root.querySelectorAll('[data-vfit]'), function (el) {
      var box = el.parentNode, H = box.clientHeight; if (!H) return;
      el.style.fontSize = '100px';
      var h = el.scrollHeight || el.getBoundingClientRect().height; if (!h) return;
      var cap = box.clientWidth ? box.clientWidth / 0.9 : 900;
      el.style.fontSize = Math.max(9, Math.min(cap, 100 * H / h * 0.99)).toFixed(2) + 'px';
    });
  };
  /* the typeset and collage covers fill the page both ways: each line runs across its box, the rail runs down
     the page; if the stack is taller than the page every line steps down together, and the run of the
     remaining titles takes whatever height is left */
  L.fitSheet = function (c) {
    var main = c.querySelector('.ts-main'); if (!main) return;
    var scaled = [].slice.call(main.querySelectorAll('[data-hfit]'));
    scaled.forEach(function (el) { el.style.fontStretch = ''; el.style.letterSpacing = ''; });
    L.fitLines(c);
    var fill = main.querySelector('.lc-fill');
    if (fill) { fill.classList.remove('lc-gone'); fill.style.flexBasis = '0px'; }
    /* titles that did not fit in the rows keep at least a sixth of the page for their run */
    var reserve = fill ? Math.max(56, main.clientHeight * 0.16) : 0;
    for (var k = 0; k < 8; k++) {
      var over = main.scrollHeight - main.clientHeight + (fill ? Math.max(0, reserve - fill.clientHeight) : 0); if (over <= 1) break;
      var lines = scaled.filter(function (el) { return el.offsetParent; }), tot = 0;
      lines.forEach(function (el) { tot += el.offsetHeight; });
      if (!tot) break;
      var f = Math.max(0.4, (tot - over - 2) / tot);
      lines.forEach(function (el) { el.style.fontSize = (parseFloat(el.style.fontSize) * f).toFixed(2) + 'px'; });
    }
    /* a title line made smaller for the height is widened back to the edge: wider letters where the face has a
       width axis, otherwise more space between them */
    [].forEach.call(main.querySelectorAll('.ts-line>[data-hfit]'), function (el) {
      var W = el.parentNode.clientWidth, w0 = el.scrollWidth; if (!W || w0 >= W * 0.985) return;
      el.style.fontStretch = '125%';
      var lo, hi, m, j;
      if (el.scrollWidth > w0 + 2) {
        lo = parseFloat(getComputedStyle(el).fontStretch) || 62; lo = 62; hi = 125;
        for (j = 0; j < 12; j++) { m = (lo + hi) / 2; el.style.fontStretch = m + '%'; if (el.scrollWidth <= W) lo = m; else hi = m; }
        el.style.fontStretch = lo.toFixed(1) + '%';
        if (el.scrollWidth >= W * 0.985) return;
      } else el.style.fontStretch = '';
      var n = Math.max(1, Array.from(el.textContent).length - 1), fs = parseFloat(el.style.fontSize) || 16, base = parseFloat(getComputedStyle(el).letterSpacing) || 0;
      lo = base; hi = base + Math.min(0.05 * fs, (W - el.scrollWidth) / n + 1);
      for (j = 0; j < 12; j++) { m = (lo + hi) / 2; el.style.letterSpacing = m + 'px'; if (el.scrollWidth <= W) lo = m; else hi = m; }
      el.style.letterSpacing = lo.toFixed(2) + 'px';
    });
    if (fill) { fill.classList.toggle('lc-gone', fill.clientHeight < 36); L.fitFill(c); }
  };
  L.typeSheet = function (ex, cp) {
    var E = L.esc, col = cp.colors || P.materialSet([], cp.style === 'collage' ? 'bold' : 'modern', cp.seed || 0), bold = cp.style === 'collage';
    var tt = String(ex.title || 'Untitled'), hk = L.hk(tt), n = ex.items.length, list = ex.items.slice(0, 24);
    var no = function (i) { return (i < 9 ? '0' : '') + (i + 1); };
    /* text on the accent: whichever of paper and ink reads better on it */
    var onAcc = [col.paper, col.ink, '#212121', '#ffffff'].sort(function (a, b) { return P.contrast(P.hexToRgb(col.accent), P.hexToRgb(b)) - P.contrast(P.hexToRgb(col.accent), P.hexToRgb(a)); })[0];
    var vars = '--c-paper:' + col.paper + ';--c-ink:' + col.ink + ';--c-acc:' + col.accent + ';--c-sub:' + col.sub + ';--c-on-acc:' + onAcc + ';';
    L.loadFonts([GF + 'family=Jost:wght@300..700&family=Instrument+Serif:ital@0;1&family=Syne:wght@500..800&family=Space+Mono:ital,wght@0,400;0,700;1,400', PRETENDARD]);
    var words = L.titleLines(tt);
    if (words.length === 1 && Array.from(tt).length > 3 && !hk && tt.indexOf(' ') < 0 && tt.length > 9) words = [tt.slice(0, Math.ceil(tt.length / 2)), tt.slice(Math.ceil(tt.length / 2))];
    var wi = 0, used = 0, parts = [];
    var link = function (it, i, cls, inner) {
      return '<a class="lc-fi ' + cls + ' ' + L.hk(it.title) + '" href="#s-' + i + '" data-ri="' + i + '">' + inner + '</a>';
    };
    /* a row of two or three work titles in cells of different widths, each title run across its own cell */
    var SPANS = [[7, 5], [4, 5, 3], [5, 7], [3, 4, 5], [6, 6], [5, 3, 4]];
    var row = function (r) {
      var spans = SPANS[r % SPANS.length].slice(), cells = [], img = '';
      if (r === 0 && cp.image && cp.image.src) {
        if (spans.length < 3) spans = [8, 4];
        img = '<figure class="ts-img" style="grid-column:span ' + spans.pop() + '"><img referrerpolicy="no-referrer" src="' + E(cp.image.src) + '" alt="" decoding="async" draggable="false"></figure>';
      }
      spans.forEach(function (sp) {
        if (used >= list.length) return;
        var i = used++, it = list[i];
        var body = bold ? '<mark>' + E(it.title) + '</mark>' : E(it.title);
        cells.push('<span class="ts-cell" style="grid-column:span ' + sp + '">' + link(it, i, 'ts-wt', '<span' + (bold ? '' : ' data-hfit data-max="150"') + '>' + body + '<sup>' + no(i) + '</sup></span>') + '</span>');
      });
      if (!cells.length && !img) return '';
      return '<nav class="ts-row" aria-label="Works">' + cells.join('') + img + '</nav>';
    };
    words.forEach(function (w, k) {
      var face = bold ? (k % 2 ? 'ts-b' : 'ts-s') : '';
      parts.push('<div class="ts-line ' + face + ' ts-a' + (k % 3) + '" aria-hidden="true"><span class="lc-t ' + hk + '" data-hfit>' + E(w) + '</span></div>');
      if (k < words.length - 1 || words.length < 3) parts.push(row(wi++));
    });
    if (words.length < 2) parts.push(row(wi++));
    var rest = list.slice(used);
    var fill = rest.length ? '<nav class="lc-fill ts-fill" aria-label="More works"><div class="lc-run">' + rest.map(function (it, j) {
      var i = used + j; return link(it, i, '', '<span class="lc-rt">' + E(it.title) + '</span><sup>' + no(i) + '</sup>');
    }).join(bold ? ' <i>/</i> ' : ' ') + (n > list.length ? ' <span class="lc-more">+' + (n - list.length) + '</span>' : '') + '</div></nav>' : '<div class="ts-gap"></div>';
    var tags = '<div class="lc-tags lc-top ts-tags"><span class="tg">Lecta</span><span class="tg">Curation</span><span class="tg">' + n + (n === 1 ? ' work' : ' works') + '</span>' +
      (ex.curator ? '<span class="tg">Curated by ' + E(ex.curator) + '</span>' : '') + '</div>';
    var foot = '<div class="ts-foot">' + (ex.subtitle ? '<p class="lc-sub ' + L.hk(ex.subtitle) + '">' + L.rich(ex.subtitle) + '</p>' : '<span></span>') +
      '<span class="ts-pal" aria-label="Colours">' + col.names.map(function (nm) { return '<span>' + E(nm) + '</span>'; }).join('') + '</span></div>';
    /* the rail: one line running down the page */
    var railTxt = bold ? list.map(function (it) { return it.title; }).join(' / ') : 'Lecta Curation ' + (n < 10 ? '0' : '') + n;
    var rail = '<div class="ts-rail" aria-hidden="true"><span class="ts-v ' + L.hk(railTxt) + '" data-vfit>' + E(railTxt) + '</span></div>';
    return '<section class="lc lc-sheet lc-' + cp.style + '" id="lc-cover" data-spread="cover / ' + cp.style + '" style="' + vars + '">' +
      '<h1 class="sr">' + E(tt) + '</h1>' + rail + '<div class="ts-main">' + tags + parts.join('') + fill + foot + '</div></section>';
  };
  /* ---------- the editorial covers: white space, a 12-column grid, the curator and Lecta named here only ----------
     editorial: the title runs down the left edge in a Latin face, a large Hangul headline (the subtitle, or the title)
     sits on the grid with an intro and the index below. The Latin face pairs with the Hangul: Karrik, Syne, DINish or
     Archivo with Pretendard gothic, or Montagu Slab and Instrument Serif with Gowun Batang when the curator picks serif.
     specimen: two lines of display type overlap across the page (Avara, Bagnard for the index). */
  var ED_FONTS = 'https://fonts.googleapis.com/css2?display=swap&family=Space+Mono:wght@400;700&family=Syne:wght@400..800&family=Archivo:wdth,wght@62..125,100..900&family=Montagu+Slab:opsz,wght@16..144,100..700&family=Instrument+Serif:ital@0;1&family=Gowun+Batang:wght@400;700';
  var KR_G = "'Pretendard Variable',Pretendard,sans-serif", KR_S = "'Gowun Batang',serif";
  L.ED_EN = {
    karrik: { v: "'Karrik'," + KR_G, vs: '-.04em', sub: "'Avara',serif;font-style:italic;font-weight:700", idx: "'Karrik'," + KR_G },
    syne: { v: "'Syne'," + KR_G + ";font-weight:800", vs: '-.04em', sub: "'Syne'," + KR_G + ";font-weight:600", idx: "'Syne'," + KR_G },
    din: { v: "'DINish Condensed'," + KR_G + ";font-weight:700", vs: '-.01em', sub: "'DINish'," + KR_G, idx: "'DINish'," + KR_G },
    archivo: { v: "'Archivo'," + KR_G + ";font-weight:800;font-stretch:70%", vs: '-.02em', sub: "'Archivo'," + KR_G + ";font-weight:500", idx: "'Archivo'," + KR_G + ";font-stretch:90%" },
    serif: { v: "'Montagu Slab'," + KR_S + ";font-weight:600;font-variation-settings:'opsz' 144", vs: '-.03em', sub: "'Instrument Serif'," + KR_S + ";font-style:italic", idx: "'Instrument Serif'," + KR_S, serif: true }
  };
  L.editorialCover = function (ex, cp) {
    L.loadFonts([ED_FONTS, PRETENDARD]); L.lectaFaces();
    var E = L.esc, tt = String(ex.title || 'Untitled'), n = ex.items.length, F = L.ED_EN[cp.en] || L.ED_EN.karrik;
    var no = ex.number ? 'Curation No. ' + ex.number : 'Curation';
    var d = new Date(), when = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][d.getMonth()] + ' ' + d.getFullYear();
    var media = {}; ex.items.forEach(function (it) { var m = L.mediumLabel(it); media[m] = (media[m] || 0) + 1; });
    var meta = Object.keys(media).map(function (m) { return m + ' ' + media[m]; }).join(' / ');
    var intro = ex.intro && ex.intro.length ? String(ex.intro[0]).replace(/[*_>#]/g, '').slice(0, 280) : '';
    var idx = ex.items.slice(0, 12).map(function (it, i) { return '<a href="#s-' + i + '"><span>' + L.pad(i + 1) + '</span><b class="' + L.hk(it.title) + '">' + E(it.title) + '</b></a>'; }).join('');
    var top = '<div class="ed-top" data-r="up"><span>Lecta</span><span>' + E(no) + '</span>' + (ex.curator ? '<span>Curated by ' + E(ex.curator) + '</span>' : '<span></span>') + '<span>' + n + (n === 1 ? ' work' : ' works') + ' / ' + when + '</span></div>';
    if (cp.style === 'specimen') {
      var ws = tt.split(/\s+/).filter(Boolean), cut = Math.max(1, Math.ceil(ws.length / 2)), l1 = ws.slice(0, cut).join(' '), l2 = ws.slice(cut).join(' ');
      return '<section class="lc lc-ed lc-edspec" id="lc-cover" data-spread="cover / specimen">' + top +
        '<h1 class="ed-sp ' + L.hk(tt) + '" aria-label="' + E(tt) + '"><span class="ed-sp1" data-hfit data-max="260" aria-hidden="true">' + E(l1) + '</span>' + (l2 ? '<span class="ed-sp2" data-hfit data-max="240" aria-hidden="true">' + E(l2) + '</span>' : '') + '</h1>' +
        (ex.subtitle ? '<p class="ed-spsub ' + L.hk(ex.subtitle) + '">' + L.rich(ex.subtitle) + '</p>' : '') +
        '<div class="ed-bot"><p class="ed-intro">' + E(intro) + '</p><nav class="ed-idx ed-idx2" aria-label="Works">' + idx + '</nav></div></section>';
    }
    var head = ex.subtitle ? ex.subtitle : tt, vert = ex.subtitle ? tt : no;
    return '<section class="lc lc-ed lc-editorial' + (F.serif ? ' ed-serif' : '') + '" id="lc-cover" data-spread="cover / editorial" style="--ed-v:' + E(F.v.split(';')[0]) + ';--ed-sub:' + E(F.sub.split(';')[0]) + ';--ed-idx:' + E(F.idx.split(';')[0]) + '">' +
      '<div class="ed-rail"><span class="ed-v" data-vfit style="font-family:' + E(F.v) + ';letter-spacing:' + F.vs + '">' + E(vert) + '</span></div>' +
      '<div class="ed-main">' + top +
      '<div class="ed-mid" data-r="up" data-d="80ms"><h1 class="ed-h ' + L.hk(head) + '"' + (F.serif ? ' style="font-family:' + KR_S + ';font-weight:700"' : '') + '>' + E(head) + '</h1>' +
      '<p class="ed-sub" style="font-family:' + E(F.sub) + '">' + E(ex.subtitle ? tt : (ex.curator ? 'curated by ' + ex.curator : '')) + '</p></div>' +
      '<div class="ed-bot" data-r="up" data-d="160ms"><p class="ed-intro"' + (F.serif ? ' style="font-family:' + KR_S + '"' : '') + '>' + E(intro) + '</p><p class="ed-meta">' + E(meta) + '<br><br>Read in order,<br>or open any work.</p>' +
      '<nav class="ed-idx" aria-label="Works" style="font-family:' + E(F.idx) + '">' + idx + '</nav></div></div></section>';
  };
  L.fitEditorial = function (c) {
    L.fitLines(c);
    var a = c.querySelector('.ed-sp1'), b = c.querySelector('.ed-sp2');
    if (a && b) { var m = Math.min(parseFloat(a.style.fontSize), parseFloat(b.style.fontSize) * 1.15); a.style.fontSize = m + 'px'; }
  };
  /* the self-hosted usemodify faces (SIL OFL): Avara, Karrik, Bagnard, DINish */
  L.lectaFaces = function () {
    if (document.getElementById('lecta-faces')) return;
    var b = '/fonts/', f = function (fam, file, w, st, fmt) { return "@font-face{font-family:'" + fam + "';src:url(" + b + file + ") format('" + (fmt || 'woff2') + "');font-weight:" + (w || 400) + ';font-style:' + (st || 'normal') + ';font-display:swap}'; };
    var st = document.createElement('style'); st.id = 'lecta-faces';
    st.textContent = [f('Avara', 'avara-black.woff2', 900), f('Avara', 'avara-bolditalic.woff2', 700, 'italic'), f('Karrik', 'Karrik-Regular.woff2'), f('Karrik', 'Karrik-Italic.woff2', 400, 'italic'),
      f('Bagnard', 'Bagnard.otf', 400, 'normal', 'opentype'), f('DINish', 'DINish-Regular.woff2'), f('DINish', 'DINish-Bold.woff2', 700), f('DINish Condensed', 'DINishCondensed-Bold.woff2', 700), f('Herbiflora', 'Herbiflora.ttf', 400, 'normal', 'truetype')].join('\n');
    document.head.appendChild(st);
  };
  /* ---------- search and swatch covers ----------
     The same card as on the site (CurationCover), set large in the middle of the page like a record sleeve on a
     table: search is a quiet search field with the title typed in and a caret blinking in the cover colour; swatch is
     a colour reference card, the chip on top and a band with the colour code, the title and the curator. White or
     dark. The colour is the author's code, or the first Material colour recommended from the works. */
  var HAHMLET = 'https://fonts.googleapis.com/css2?display=swap&family=Hahmlet:wght@300..800';
  L.TITLE_STEPS = { search: [24, 20, 17, 14.5, 12.5, 11, 9.6, 8.4, 7.4], swatch: [15, 13, 11.2, 9.8, 8.6, 7.6, 6.8, 6, 5.4] };
  /* the works' colours (hero first, then in order) as Material recommendations: [{hex, name}] */
  L.recommendColours = function (items, hero) {
    var sw = [], add = function (pal, k) { P.hydrate(pal || []).forEach(function (s) { s.weight *= k; sw.push(s); }); };
    if (hero) add(hero.palette, 2);
    items.slice(0, 12).forEach(function (it, i) { if (it !== hero) add(it.palette, 1 / (1 + i * 0.5)); });
    return P.recommend(sw, 4);
  };
  /* Latin runs in a Hangul line get their own face (.lat) */
  L.mixLatin = function (s) {
    return String(s).split(/([A-Za-z0-9][A-Za-z0-9 .,'’&:()\-]*[A-Za-z0-9.)]|[A-Za-z0-9])/).map(function (x, i) { return i % 2 ? '<span class="lat">' + L.esc(x) + '</span>' : L.esc(x); }).join('');
  };
  L.caretColour = function (hex, dark) {
    var n = parseInt(hex.slice(1), 16), c = [n >> 16, n >> 8 & 255, n & 255], y = P.luminance ? P.luminance(c) : 0;
    var to = function (t, k) { return 'rgb(' + c.map(function (v) { return Math.round(v + (t - v) * k); }).join(',') + ')'; };
    if (dark && y < 0.12) return to(255, 0.55);
    if (!dark && y > 0.6) return to(0, 0.45);
    return hex;
  };
  L.templateCover = function (ex, cp) {
    L.loadFonts([HAHMLET, PRETENDARD]); L.lectaFaces();
    var E = L.esc, tt = String(ex.title || 'Untitled'), n = ex.items.length, dark = cp.mode === 'dark', color = cp.color || '#455A64';
    var count = n + (n === 1 ? ' work' : ' works');
    var cur = ex.curator ? '<p class="cs-cur"><span class="cs-cb">Curated by</span>' + L.mixLatin(ex.curator) + '</p>' : '';
    var sub = ex.subtitle ? '<p class="lc-tsub ' + L.hk(ex.subtitle) + '" data-r="up" data-d="160ms">' + L.rich(ex.subtitle) + '</p>' : '';
    var card;
    if (cp.style === 'search') {
      card = '<div class="cs-card cc-search cs-' + cp.mode + '" style="--c:' + L.caretColour(color, dark) + '">' +
        '<div class="cs-field" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/></svg><span class="cs-q">Lecta</span><span class="cs-k">↵</span></div>' +
        '<div class="cs-box"><h1 class="cs-ttl" data-steps="search">' + L.mixLatin(tt) + '<span class="cs-caret" aria-hidden="true"></span></h1></div>' +
        '<p class="cs-res" aria-hidden="true"><span>Curation</span><span><b>' + n + '</b> ' + (n === 1 ? 'work' : 'works') + '</span></p>' + cur + '</div>';
    } else {
      var name = P.materialName(color);
      card = '<div class="cs-card cc-swatch cs-' + cp.mode + '" style="--c:' + E(color) + '"><span class="cs-chip" aria-hidden="true"></span>' +
        '<p class="cs-code" aria-hidden="true">LECTA ' + E(color.slice(1).toUpperCase()) + (name ? '<span>' + E(name) + '</span>' : '') + '</p>' +
        '<div class="cs-box"><h1 class="cs-ttl" data-steps="swatch">' + L.mixLatin(tt) + '</h1></div>' + cur + '<p class="cs-n" aria-hidden="true">' + count + '</p></div>';
    }
    return '<section class="lc lc-tpl lc-tpl-' + cp.mode + '" id="lc-cover" data-spread="cover / ' + cp.style + '"><div class="lc-tcard" data-r="up">' + card + '</div>' + sub + '</section>';
  };
  /* the largest step of the card's scale at which the title fits its box, at most two lines per two words */
  L.fitStep = function (root) {
    [].forEach.call((root || document).querySelectorAll('.cs-ttl[data-steps]'), function (el) {
      var box = el.parentNode, steps = L.TITLE_STEPS[el.getAttribute('data-steps')] || L.TITLE_STEPS.search;
      if (!box.clientWidth) return;
      var words = (el.textContent || '').trim().split(/\s+/).length, maxLines = Math.max(2, Math.ceil(words / 2));
      for (var k = 0; k < steps.length; k++) {
        el.style.setProperty('--fs', steps[k] + 'cqw');
        var ok = el.scrollHeight <= box.clientHeight + 1 && el.scrollWidth <= box.clientWidth + 1;
        if (ok && k < steps.length - 1) { var lines = Math.round(el.offsetHeight / parseFloat(getComputedStyle(el).lineHeight)); if (lines > maxLines) ok = false; }
        if (ok) return;
      }
    });
  };
  var COVER_FONTS = 'https://fonts.googleapis.com/css2?display=swap&family=Archivo:ital,wdth,wght@0,62..125,100..900;1,62..125,100..900&family=IBM+Plex+Mono:wght@400;500';
  L.coverPage = function (ex) {
    var cp = ex.coverPage; if (!cp) return '';
    L.loadFonts([COVER_FONTS, PRETENDARD]);
    var E = L.esc, hero = ex.hero, tt = String(ex.title || 'Untitled'), hk = L.hk(tt), n = ex.items.length;
    var src = cp.image && cp.image.src, ar = cp.image ? cp.image.ar : 0.75;
    /* every letter is its own span so it can swell under the pointer; lines are whole words */
    var chars = function (s) { return Array.from(s).map(function (c) { return c === ' ' ? ' ' : '<span class="lc-ch">' + E(c) + '</span>'; }).join(''); };
    var title = '<h1 class="lc-t ' + hk + '" data-fit="' + (cp.style === 'photo' ? 46 : 54) + '" aria-label="' + E(tt) + '" data-r="up" data-d="80ms">' +
      L.titleLines(tt).map(function (l) { return '<span class="lc-w" aria-hidden="true">' + chars(l) + '</span>'; }).join('') + '</h1>';
    var tags = '<div class="lc-tags lc-top" data-r="up"><span class="tg">Lecta</span><span class="tg">Curation</span><span class="tg">' + n + (n === 1 ? ' work' : ' works') + '</span>' +
      (ex.curator ? '<span class="tg">Curated by ' + E(ex.curator) + '</span>' : '') + '</div>';
    var sub = ex.subtitle ? '<p class="lc-sub ' + L.hk(ex.subtitle) + '" data-r="up" data-d="160ms">' + L.rich(ex.subtitle) + '</p>' : '';
    var pic = function (it) { var m = it.photo || (it.cover && it.cover.src ? it.cover : null); return m && m.src ? m : null; };
    if (cp.style === 'search' || cp.style === 'swatch') return L.templateCover(ex, cp);
    if (cp.style === 'custom' && src) {
      /* the author's own finished cover: the whole image on neutral paper, nothing laid over it.
         The title stays in the page for screen readers and search. */
      return '<section class="lc lc-custom" id="lc-cover" data-spread="cover / custom" style="--iar:' + ar.toFixed(4) + '">' +
        '<h1 class="sr">' + E(tt) + (ex.subtitle ? ', ' + E(String(ex.subtitle)) : '') + '</h1>' +
        '<figure class="lc-own" data-r="up"><img referrerpolicy="no-referrer" src="' + E(src) + '" alt="" decoding="async" draggable="false"></figure></section>';
    }
    if (cp.style === 'typeset' || cp.style === 'collage') return L.typeSheet(ex, cp);
    if (cp.style === 'editorial' || cp.style === 'specimen') return L.editorialCover(ex, cp);
    var open = '<section class="lc lc-' + cp.style + '" id="lc-cover" data-spread="cover / ' + cp.style + '" style="--iar:' + ar.toFixed(4) + '">';
    if (cp.style === 'photo') {
      return open + '<div class="lc-bg"><img referrerpolicy="no-referrer" src="' + E(src) + '" alt="" decoding="async" draggable="false"></div>' +
        tags + '<div class="lc-foot">' + title + sub + '</div></section>';
    }
    if (cp.style === 'index' || cp.style === 'photoindex') {
      /* the page filled with the works' titles: one run of type, set at whatever size makes it fill the page to
         the edges, the curation's own title first at full strength. Hovering a title brings it up and shows that
         work: its cover floats in the corner on paper, or becomes the whole background on the photo version. */
      var list = ex.items.slice(0, 24), rows = [];
      list.forEach(function (it, i) {
        rows.push('<a class="lc-fi ' + L.hk(it.title) + '" href="#s-' + i + '" data-ri="' + i + '"><span class="lc-rt">' + E(it.title) + '</span><sup>' + (i < 9 ? '0' : '') + (i + 1) + '</sup></a>');
      });
      var photo = cp.style === 'photoindex', base = src ? { src: src } : (hero && pic(hero));
      var layers = photo ? '<div class="lc-bgs" aria-hidden="true">' + (base ? '<img class="on" data-fi="base" referrerpolicy="no-referrer" src="' + E(base.src) + '" alt="" decoding="async" draggable="false">' : '') +
        list.map(function (it, i) { var m = pic(it); return m ? '<img data-fi="' + i + '" referrerpolicy="no-referrer" src="' + E(m.src) + '" alt="" decoding="async" loading="lazy" draggable="false">' : ''; }).join('') + '</div>' : '';
      /* no cover floats over the page: the titles carry the page on their own */
      var flt = '', unusedFlt = photo ? '' : '<div class="lc-float" aria-hidden="true">' + list.map(function (it, i) {
        var m = pic(it); if (!m) return '';
        return '<figure class="lc-fl" data-fi="' + i + '"><img referrerpolicy="no-referrer" src="' + E(m.src) + '" alt="" decoding="async" draggable="false">' +
          '<figcaption><b class="' + L.hk(it.title) + '">' + E(it.title) + '</b><span>' + E([it.creator, it.year].filter(Boolean).join(', ')) + '</span></figcaption></figure>';
      }).join('') + '</div>';
      var head = '<header class="lc-ih" data-r="up"><h1 class="lc-iht ' + hk + '">' + E(tt) + '</h1>' + sub.replace(' data-r="up" data-d="160ms"', '') + '</header>';
      return open + layers + tags + head + '<nav class="lc-fill" data-r="up" data-d="120ms" aria-label="Works"><div class="lc-run">' + rows.join(' ') + '</div></nav>' + flt + '</section>';
    }
    var shown = ex.items.slice(0, 14);
    var rebus = shown.map(function (it, i) {
      var m = pic(it);
      return '<a class="lc-ri" href="#s-' + i + '" data-ri="' + i + '"><span class="lc-rt ' + L.hk(it.title) + '">' + E(it.title) + '</span><sup>' + (i < 9 ? '0' : '') + (i + 1) + '</sup>' +
        (m ? '<img class="lc-rimg" referrerpolicy="no-referrer" src="' + E(m.src) + '" alt="" decoding="async" draggable="false">' : '') + '</a>';
    }).join(' ') + (n > shown.length ? ' <span class="lc-more">+' + (n - shown.length) + '</span>' : '');
    var heroAt = hero ? Math.max(0, shown.indexOf(hero)) : 0;
    var float = '<div class="lc-float" aria-hidden="true">' + shown.map(function (it, i) {
      var m = pic(it); if (!m) return '';
      return '<figure class="lc-fl' + (i === heroAt ? ' on' : '') + '" data-fi="' + i + '"><img referrerpolicy="no-referrer" src="' + E(m.src) + '" alt="" decoding="async" draggable="false">' +
        '<figcaption><b class="' + L.hk(it.title) + '">' + E(it.title) + '</b><span>' + E([it.creator, it.year].filter(Boolean).join(', ')) + '</span></figcaption></figure>';
    }).join('') + '</div>';
    var wallImgs = ex.items.map(pic).filter(Boolean).slice(0, 10);
    var wall = function (side) {
      if (wallImgs.length < 2) return '';
      var set = (side === 'r' ? wallImgs.slice().reverse() : wallImgs).map(function (m) { return '<img referrerpolicy="no-referrer" src="' + E(m.src) + '" alt="" decoding="async" draggable="false">'; }).join('');
      return '<div class="lc-wall lc-wall-' + side + '" aria-hidden="true"><div class="lc-wface"><div class="lc-wtrack" style="--wn:' + wallImgs.length + '">' + set + set + '</div></div></div>';
    };
    return open + wall('l') + wall('r') + '<div class="lc-body">' + tags + title + sub +
      '<p class="lc-rebus" data-r="up" data-d="220ms">' + rebus + '</p></div></section>';
  };
  /* the cover's pointer behaviour: a hovered work floats its cover; titles refit when the window changes */
  L.coverWire = function (app) {
    var c = app.querySelector('#lc-cover'); if (!c) return;
    var fit = function () { if (c.classList.contains('lc-tpl')) L.fitStep(c); else if (c.classList.contains('lc-sheet')) L.fitSheet(c); else if (c.classList.contains('lc-ed')) L.fitEditorial(c); else { L.fit(c); L.fitFill(c); } };
    fit(); if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
    setTimeout(fit, 600); setTimeout(fit, 1600);
    if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', fit);
    var fb = c.querySelector('.lc-fill');
    if ((c.classList.contains('lc-sheet') || c.classList.contains('lc-ed')) && root.ResizeObserver) {
      var lw = c.clientWidth, lh = c.clientHeight;
      var ro2 = new ResizeObserver(function () { if (Math.abs(c.clientWidth - lw) > 2 || Math.abs(c.clientHeight - lh) > 2) { lw = c.clientWidth; lh = c.clientHeight; fit(); } });
      ro2.observe(c); fb = null;
    }
    if (fb && root.ResizeObserver) {
      /* refit whenever the box or the run changes size (a late font, the window), unless it already fits snugly */
      var ro = new ResizeObserver(function () {
        var run = fb.firstElementChild, H = fb.clientHeight; if (!run || !H) return;
        if (run.scrollHeight > H || run.scrollHeight < H * 0.86) L.fitFill(c);
      });
      ro.observe(fb); if (fb.firstElementChild) ro.observe(fb.firstElementChild);
    }
    if (!L._fitBound) { L._fitBound = true; var tm; root.addEventListener('resize', function () { clearTimeout(tm); tm = setTimeout(function () { var sh = document.querySelector('.lc-sheet'), ed = document.querySelector('.lc-ed'); if (sh) L.fitSheet(sh); else if (ed) L.fitEditorial(ed); else { L.fit(document); L.fitFill(document); } }, 120); }); }
    var fl = c.querySelector('.lc-float,.lc-bgs'); if (!fl) return;
    var show = function (i) { [].forEach.call(fl.children, function (f) { f.classList.toggle('on', f.getAttribute('data-fi') === String(i)); }); };
    var rest = fl.querySelector('.on') ? fl.querySelector('.on').getAttribute('data-fi') : null;
    [].forEach.call(c.querySelectorAll('.lc-ri,.lc-fi[data-ri]'), function (a) {
      a.addEventListener('mouseenter', function () { show(a.getAttribute('data-ri')); c.classList.add('hov'); });
      a.addEventListener('focus', function () { show(a.getAttribute('data-ri')); c.classList.add('hov'); });
    });
    var reb = c.querySelector('.lc-rebus,.lc-fill,.ts-main');
    if (reb) reb.addEventListener('mouseleave', function () { c.classList.remove('hov'); if (rest != null) show(rest); else show(-1); });
  };

  /* after a cover, each work page carries a magazine's furniture: a running head with the curation's name, the
     work's section and its folio; and the writing set in justified,
     hyphenated columns. It is added to whatever layout the template chose, so all three read as one magazine. */
  L.magazine = function (app, ex) {
    if (!app.querySelector('#lc-cover')) return;
    var E = L.esc, n = ex.items.length, tt = String(ex.title || 'Untitled');
    [].forEach.call(app.querySelectorAll('section[id^="s-"]'), function (sec) {
      var i = +sec.getAttribute('data-i'), it = ex.items[i]; if (!it || sec.querySelector('.mg-run')) return;
      var no = (i < 9 ? '0' : '') + (i + 1), tot = (n < 10 ? '0' : '') + n, med = L.mediumLabel(it);
      sec.classList.add('mg');
      sec.insertAdjacentHTML('afterbegin', '<div class="mg-run" aria-hidden="true"><span class="' + L.hk(tt) + '">Lecta, ' + E(tt) + '</span><span>' + E(med) + '</span><span>' + no + ' / ' + tot + '</span></div>');
      sec.insertAdjacentHTML('beforeend', '<div class="mg-folio" aria-hidden="true"><b>' + no + '</b><span class="' + L.hk(it.title) + '">' + E(it.title) + '</span></div>');
    });
  };

  /* the photo page: scenes the author sized on the 12-column grid, set after the work's own page. Each picture
     spans whole columns and whole square modules, so pictures move and grow only in steps of the grid and the
     writing on the work's page never has to make way for them. */
  L.photoGrid = function (app, ex) {
    [].forEach.call(app.querySelectorAll('section[id^="s-"][data-i]'), function (sec) {
      var i = +sec.getAttribute('data-i'), it = ex.items[i]; if (!it || !it.gridScenes || !it.gridScenes.length) return;
      var figs = it.gridScenes.map(function (sc, k) {
        var g = sc.grid, col = g.x ? g.x + ' / span ' + g.c : 'span ' + g.c;
        return '<figure class="pg-f" style="grid-column:' + col + ';grid-row:span ' + g.r + ';--c:' + g.c + ';--r:' + g.r + '" data-r="up" data-d="' + (k * 60) + 'ms">' +
          '<img referrerpolicy="no-referrer" src="' + L.esc(sc.src) + '" alt="' + L.esc(sc.caption || it.title) + '" decoding="async" loading="lazy" draggable="false"></figure>';
      }).join('');
      sec.insertAdjacentHTML('afterend', '<section class="pg sp" id="pg-' + i + '" data-pg="' + i + '" data-spread="photos / ' + (i + 1) + '" aria-label="' + L.esc(it.title) + ', photos"><div class="pg-grid">' + figs + '</div></section>');
    });
  };

  /* every image the work brings to a page: its scenes, or the cover alone */
  L.media = function (it) {
    return it.scenes && it.scenes.length ? it.scenes : [{ src: it.cover.src, ar: it.cover.ar, caption: '', isCover: true }];
  };

  /* ---------- lifecycle ---------- */
  var cleanups = [];
  L.onCleanup = function (fn) { cleanups.push(fn); };
  L.cleanup = function () { var c = cleanups; cleanups = []; c.forEach(function (f) { try { f(); } catch (e) { } }); };

  L.reveal = function (rootEl) {
    var els = [].slice.call(rootEl.querySelectorAll('[data-r]'));
    els.forEach(function (e) { if (e.dataset.d) e.style.setProperty('--d', e.dataset.d); });
    if (L.reduced || !('IntersectionObserver' in root)) { els.forEach(function (e) { e.classList.add('in'); }); return; }
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
    }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
    els.forEach(function (e) { io.observe(e); });
    L.onCleanup(function () { io.disconnect(); });
  };

  /* calls fn(el) for the element crossing the band defined by margin */
  L.spy = function (els, fn, margin) {
    if (!('IntersectionObserver' in root) || !els.length) return;
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) fn(e.target); });
    }, { rootMargin: margin || '-45% 0px -45% 0px', threshold: 0 });
    els.forEach(function (e) { io.observe(e); });
    L.onCleanup(function () { io.disconnect(); });
  };

  L.onScroll = function (fn) {
    var tick = false;
    var h = function () { if (tick) return; tick = true; requestAnimationFrame(function () { tick = false; fn(); }); };
    root.addEventListener('scroll', h, { passive: true });
    root.addEventListener('resize', h);
    L.onCleanup(function () { root.removeEventListener('scroll', h); root.removeEventListener('resize', h); });
    fn();
  };

  /* ---------- state, prepare, boot ---------- */
  var state = (function () {
    var q = new URLSearchParams(root.location.search);
    var s = { set: q.get('set') || 'A', n: q.get('n') || 'all', notes: q.get('notes') || 'asis', labels: q.get('labels') === '1', accent: q.has('accent') ? parseInt(q.get('accent'), 10) : null };
    if (!S.SETS[s.set]) s.set = 'A';
    return s;
  })();
  function writeState() {
    try {
      var q = new URLSearchParams();
      q.set('set', state.set); q.set('n', state.n); q.set('notes', state.notes);
      if (state.labels) q.set('labels', '1');
      if (state.accent != null) q.set('accent', state.accent);
      root.history.replaceState(null, '', '?' + q.toString());
    } catch (e) { }
  }

  /* data pushed in by the curation editor: { title, subtitle, curator, intro, heroId, accentIndex, items } */
  var external = null;
  L.embedded = /(^|[?&])embed=1/.test(root.location.search);
  L.feed = L.embedded || /(^|[?&])feed=1/.test(root.location.search);
  L.setData = function (d) { external = d; if (L.rerun) L.rerun(); };

  L.prepare = function () {
    var ex0 = external || S.SETS[state.set].ex;
    var raws = (ex0.items || []).slice();
    if (!external && state.n !== 'all') raws = raws.slice(0, parseInt(state.n, 10) || raws.length);
    var items = raws.map(function (r, i) {
      var rr = {}; for (var k in r) rr[k] = r[k];
      if (!external && state.notes === 'none') { rr.note = ''; rr.reason = ''; }
      else if (!external && state.notes === 'long') rr.note = S.long(4) + '\n\n' + S.long(3);
      return L.normalizeItem(rr, i);
    });
    /* the curation's own cover page: a style, and optionally an image the author uploads */
    var cp0 = external ? ex0.coverPage : null, cst = external ? L.coverStyle(cp0) : null, cp = cst ? {
      style: cst, seed: cp0 && cp0.seed ? cp0.seed | 0 : 0, en: cp0 && cp0.en ? String(cp0.en) : '', tone: cp0 && cp0.tone ? String(cp0.tone) : '', image: (cst === 'photo' || cst === 'custom' || cst === 'photoindex' || cst === 'typeset' || cst === 'collage') && cp0 && cp0.image && cp0.image.src ? { src: cp0.image.src, ar: 0.75 } : null,
      palette: cp0 && cp0.palette && cp0.palette.length ? cp0.palette : null,
      mode: cp0 && cp0.mode === 'dark' ? 'dark' : 'light', color: cp0 && /^#[0-9a-fA-F]{6}$/.test(cp0.color || '') ? String(cp0.color) : ''
    } : null;
    var coverJob = !cp || !cp.image ? Promise.resolve() : L.loadImage(cp.image.src, { pixels: !cp.palette }).then(function (r) {
      if (r.img) cp.image.ar = clamp(r.img.naturalWidth / r.img.naturalHeight, 0.4, 2.6);
      else if (r.state === 'error') cp.image = null;
      var sw = cp.palette ? P.hydrate(cp.palette) : (r.img ? L.sample(r.img) : []);
      if (sw.length) { cp.theme = P.buildWorkTheme(sw, 'cover' + (ex0.title || '')); cp.palette = P.pack(sw); }
    });
    return Promise.all([Promise.all(items.map(L.prepareItem)), coverJob]).then(function () {
      var heroId = items.some(function (i) { return i.id === ex0.heroId; }) ? ex0.heroId : (items[0] && items[0].id);
      var theme = P.buildCurationTheme(items, heroId, external && external.accentIndex != null ? external.accentIndex : state.accent);
      var hero = items.filter(function (i) { return i.id === heroId; })[0] || items[0];
      if (cp && (cp.style === 'typeset' || cp.style === 'collage')) cp.colors = L.coverColors(cp, items, hero);
      if (cp && (cp.style === 'search' || cp.style === 'swatch') && !cp.color) cp.color = L.recommendColours(items, hero)[0].hex;
      return {
        title: String(ex0.title || '').trim() || 'Untitled', subtitle: ex0.subtitle || '', curator: ex0.curator || '', number: external && external.number ? external.number | 0 : (root.LECTA_NUMBER || 0),
        intro: ex0.intro ? String(ex0.intro).split(/\n{2,}/) : [],
        items: items, heroId: heroId, hero: hero, theme: theme, coverPage: cp, typography: ex0.typography || null, page: external && external.page ? external.page : null, card: external && external.card ? external.card : null
      };
    });
  };

  L.boot = function (opts) {
    var app = document.getElementById('app'), seq = 0, first = true;

    /* An image that loads late takes its real shape; one that never loads becomes the typographic cover. */
    app.addEventListener('load', function (e) {
      var im = e.target, fig = im && im.tagName === 'IMG' && im.parentNode;
      if (!fig || !fig.classList || !fig.classList.contains('cv') || !im.naturalWidth) return;
      var ar = clamp(im.naturalWidth / im.naturalHeight, 0.4, 2.6), cur = parseFloat(fig.style.getPropertyValue('--ar'));
      if (!cur || Math.abs(cur - ar) > 0.04) fig.style.setProperty('--ar', ar.toFixed(4));
    }, true);
    app.addEventListener('error', function (e) {
      var im = e.target; if (!im || im.tagName !== 'IMG') return;
      var fig = im.parentNode;
      if (fig && fig.classList && fig.classList.contains('cv')) {
        var ph = document.createElement('div');
        ph.className = fig.className + ' ph'; ph.setAttribute('style', fig.getAttribute('style') || '');
        ph.setAttribute('role', 'img'); ph.setAttribute('aria-label', im.alt || '');
        var t = document.createElement('span'); t.className = 'ph-t'; t.textContent = (im.alt || '').split(', ')[0];
        ph.appendChild(t); fig.parentNode.replaceChild(ph, fig);
      } else { im.style.visibility = 'hidden'; }
    }, true);
    function run() {
      var my = ++seq, keep = root.pageYOffset;
      app.classList.add('is-loading');
      L.prepare().then(function (ex) {
        if (my !== seq) return;
        L.cleanup();
        app.innerHTML = '';
        var t = ex.theme.primary;
        var r = document.documentElement.style;
        r.setProperty('--paper', t.paper); r.setProperty('--ink', t.ink);
        /* the pages' paper: the works' colours (default), plain white, or the card's colours */
        var pg = ex.page || {};
        if (pg.tone === 'white') { r.setProperty('--paper', '#FFFFFF'); r.setProperty('--ink', '#111111'); }
        else if (pg.tone === 'card' && root.LectaCard) { var cd = root.LectaCard.defaults(ex.number || 0, ex.card, ex.title), cc = root.LectaCard.colours(cd.tone, cd.hue); r.setProperty('--paper', cc.bg); r.setProperty('--ink', cc.ink); }
        L.applyType(ex.typography, pg.face);
        r.setProperty('--xfield', t.field); r.setProperty('--xdeep', t.deep);
        r.setProperty('--xglow', t.glow); r.setProperty('--xsoft', t.soft); r.setProperty('--xtint', t.tint);
        opts.render(ex, app);
        if (ex.coverPage) app.insertAdjacentHTML('afterbegin', L.coverPage(ex));
        L.coverWire(app);
        L.photoGrid(app, ex);
        L.magazine(app, ex);
        document.body.classList.toggle('show-labels', !!state.labels);
        if (!L.feed) preview(ex);
        L.last = ex;
        L.reveal(app);
        /* an embedded preview keeps its scroll position while the author types */
        if (external && !first) root.scrollTo({ top: keep, behavior: 'instant' }); else root.scrollTo({ top: 0, behavior: 'instant' });
        first = false;
        /* the editor asks to land on a work after a structural change (layout, scenes, order) */
        if (external && external.focus != null) {
          if (external.focus < 0) root.scrollTo({ top: 0, behavior: 'instant' });
          else { var fe = app.querySelector('[data-i="' + external.focus + '"]'); if (fe) fe.scrollIntoView({ block: 'start', behavior: 'instant' }); }
          lastView = external.focus;
        }
        requestAnimationFrame(function () { app.classList.remove('is-loading'); });
        var tgt = root.opener || (root.parent !== root ? root.parent : null);
        if (L.feed && tgt) {
          tgt.postMessage({ type: 'lecta:state', coverColors: ex.coverPage && ex.coverPage.colors || null, coverRecs: L.recommendColours(ex.items, ex.hero), chips: ex.theme.chips, accentIndex: ex.theme.accentIndex, plan: L.planned || [], kinds: L.kinds || [], palettes: ex.items.map(function (i) { return { id: i.id, palette: i.palette, ar: i.cover.ar }; }) }, location.origin);
        }
      });
    }
    L.rerun = run;
    /* the editor follows the reader: report which page sits in the middle of the viewport */
    var lastView = null, viewTick = 0;
    function reportView() {
      viewTick = 0;
      var tgt = root.parent !== root ? root.parent : null; if (!tgt) return;
      var mid = root.innerHeight * 0.45, idx = -1;
      [].forEach.call(app.querySelectorAll('[data-i]'), function (el) { var r = el.getBoundingClientRect(); if (r.top <= mid && r.height) { var n = +el.getAttribute('data-i'); if (!isNaN(n) && n > idx) idx = n; } });
      if (idx !== lastView) { lastView = idx; tgt.postMessage({ type: 'lecta:view', index: idx }, location.origin); }
    }
    if (L.embedded) root.addEventListener('scroll', function () { if (!viewTick) viewTick = requestAnimationFrame(reportView); }, { passive: true });
    if (L.feed) {
      if (L.embedded) document.documentElement.classList.add('embed');
      root.addEventListener('message', function (e) {
        var peer = root.opener || (root.parent !== root ? root.parent : null);
        if (e.origin !== location.origin || e.source !== peer) return;
        var d = e.data || {};
        if (d.type === 'lecta:curation') { external = d.data; run(); }
        else if (d.type === 'lecta:goto') {
          lastView = d.index;
          if (d.index < 0) root.scrollTo({ top: 0, behavior: 'instant' });
          else { var el = document.querySelector('[data-i="' + d.index + '"]') || document.getElementById('s-' + d.index); if (el) el.scrollIntoView({ behavior: 'instant', block: 'start' }); }
        }
      });
      var t0 = root.opener || (root.parent !== root ? root.parent : null);
      if (t0) {
        t0.postMessage({ type: 'lecta:ready' }, location.origin);
        var readyTick = setInterval(function () {
          if (external) clearInterval(readyTick);
          else t0.postMessage({ type: 'lecta:ready' }, location.origin);
        }, 250);
      }
    } else { run(); }
  };

  /* ---------- preview controls (prototype only) ---------- */
  function preview(ex) {
    var el = document.getElementById('pv');
    if (!el) {
      el = document.createElement('div'); el.id = 'pv';
      var opt = function (v, t, cur) { return '<option value="' + v + '"' + (String(cur) === String(v) ? ' selected' : '') + '>' + t + '</option>'; };
      el.innerHTML =
        '<button class="pv-b" type="button" aria-expanded="false">Preview</button>' +
        '<div class="pv-p" hidden>' +
        '<label>Sample<select data-k="set">' + Object.keys(S.SETS).map(function (k) { return opt(k, S.SETS[k].label, state.set); }).join('') + '</select></label>' +
        '<label>Works<select data-k="n">' + ['all', '1', '3', '6'].map(function (v) { return opt(v, v === 'all' ? 'All' : v, state.n); }).join('') + '</select></label>' +
        '<label>Notes<select data-k="notes">' + opt('asis', 'As written', state.notes) + opt('none', 'No notes', state.notes) + opt('long', 'Very long notes', state.notes) + '</select></label>' +
        '<label class="pv-c"><input type="checkbox" data-k="labels"' + (state.labels ? ' checked' : '') + '>Show layout labels</label>' +
        '<div class="pv-t">Main color (extracted from the works)</div><div class="pv-chips"></div>' +
        '<button class="pv-copy" type="button">Copy palette JSON</button></div>';
      document.body.appendChild(el);
      var btn = el.querySelector('.pv-b'), panel = el.querySelector('.pv-p');
      btn.addEventListener('click', function () {
        var open = panel.hasAttribute('hidden');
        if (open) panel.removeAttribute('hidden'); else panel.setAttribute('hidden', '');
        btn.setAttribute('aria-expanded', String(open));
      });
      el.addEventListener('change', function (e) {
        var k = e.target.getAttribute('data-k'); if (!k) return;
        if (k === 'labels') { state.labels = e.target.checked; document.body.classList.toggle('show-labels', state.labels); writeState(); return; }
        state[k] = e.target.value;
        if (k === 'set') state.accent = null;
        writeState(); L.rerun();
      });
      el.querySelector('.pv-chips').addEventListener('click', function (e) {
        var b = e.target.closest('button[data-i]'); if (!b) return;
        state.accent = parseInt(b.getAttribute('data-i'), 10); writeState(); L.rerun();
      });
      el.querySelector('.pv-copy').addEventListener('click', function (e) {
        var data = JSON.stringify(L.last.items.map(function (i) { return { id: i.id, palette: i.palette }; }), null, 1);
        var b = e.target;
        (navigator.clipboard ? navigator.clipboard.writeText(data) : Promise.reject()).then(function () { b.textContent = 'Copied'; }, function () { b.textContent = 'Copy blocked in this view'; });
        setTimeout(function () { b.textContent = 'Copy palette JSON'; }, 1600);
      });
    }
    el.querySelector('.pv-chips').innerHTML = ex.theme.chips.map(function (c, i) {
      return '<button type="button" data-i="' + i + '" class="' + (i === ex.theme.accentIndex ? 'on' : '') + '" title="' + L.esc(c.name) + '"><i style="background:' + c.hex + '"></i>' + L.esc(c.name) + '</button>';
    }).join('');
  }

})(window);
