/* ==========================================================================
   LectaType: the author's font options, shared by the three templates and the editor.
   One table, so the editor's picker and every template always offer and render the same faces.
   Stacks point at the --font-curation-* tokens in shared/tokens.css; this file only knows where to load them.
   ========================================================================== */
(function (root) {
  'use strict';
  var GF = 'https://fonts.googleapis.com/css2?display=swap&';
  var PRETENDARD = 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css';
  var MYEONGJO = GF + 'family=Nanum+Myeongjo:wght@400;700;800';
  root.LectaType = {
    /* 'template' keeps the template's own face (Instrument Serif or Cormorant Garamond, with MaruBuri) */
    title: [
      { id: 'template', name: 'Template', stack: 'var(--font-curation-display)', w: 400, ls: '-.02em', css: [] },
      { id: 'editorial', name: 'Editorial', stack: 'var(--font-curation-title-editorial)', w: 400, ls: '-.02em', css: [GF + 'family=Fraunces:opsz,wght@9..144,300..700', MYEONGJO] },
      { id: 'grotesk', name: 'Grotesk', stack: 'var(--font-curation-title-grotesk)', w: 600, ls: '-.035em', css: [GF + 'family=Space+Grotesk:wght@400..700', PRETENDARD] },
      { id: 'black', name: 'Black', stack: 'var(--font-curation-title-black)', w: 400, ls: '-.02em', css: [GF + 'family=Archivo+Black&family=Black+Han+Sans'] },
      { id: 'mono', name: 'Mono', stack: 'var(--font-curation-title-mono)', w: 500, ls: '-.03em', css: [GF + 'family=IBM+Plex+Mono:wght@400;500;600&family=IBM+Plex+Sans+KR:wght@400;500;600'] }
    ],
    body: [
      { id: 'template', name: '마루부리', stack: 'var(--font-curation-kserif)', css: [] },
      { id: 'sans', name: '프리텐다드', stack: 'var(--font-curation-body-sans)', css: [PRETENDARD] },
      { id: 'myeongjo', name: '나눔명조', stack: 'var(--font-curation-body-myeongjo)', css: [MYEONGJO] }
    ],
    sizes: [{ id: 'sm', name: '작게', scale: 0.9 }, { id: 'md', name: '보통', scale: 1 }, { id: 'lg', name: '크게', scale: 1.14 }],
    find: function (list, id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; },
    load: function (urls) {
      (urls || []).forEach(function (u) {
        if (document.querySelector('link[data-lf="' + u + '"]')) return;
        var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = u; l.setAttribute('data-lf', u); document.head.appendChild(l);
      });
    }
  };
})(window);
