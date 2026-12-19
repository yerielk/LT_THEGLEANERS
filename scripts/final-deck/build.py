"""Lecta 최종 발표 PowerPoint 빌드 스크립트 (python-pptx).

먼저 assets.py 로 docs/img/final-deck/*.png 를 만든 뒤 실행한다.
  python3 scripts/final-deck/build.py
결과: docs/Lecta_최종발표.pptx (16:9, 13.333 x 7.5 in, 본편 18장 + Appendix 5장)

모든 숫자와 사실은 docs/Lecta_최종발표_통합맥락.md 를 기준으로 한다.
로고, 화면 캡처, 작품 표지, QR, 마지막 인사말만 이미지이고 나머지는 편집 가능한 텍스트, 표, 도형이다.
"""
import os
import statistics

from lxml import etree
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_CONNECTOR, MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.oxml.ns import qn
from pptx.util import Emu, Inches, Pt

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
IMG = os.path.join(ROOT, "docs", "img", "final-deck")
OUT = os.path.join(ROOT, "docs", "Lecta_최종발표.pptx")

# ---------- palette ----------
WHITE = "FFFFFF"
FRAME = "F5F5F2"
LINE = "E6E6E1"
INK = "1D1D1B"
BODY = "4A4A45"
MUTED = "8A8A82"
FOREST = "1B4D3E"
PINE = "3A6F5E"
WASH = "EAF0ED"
SAGE = "89A89D"

F_LIGHT = "Pretendard Light"
F_REG = "Pretendard"
F_MED = "Pretendard Medium"
F_SEMI = "Pretendard SemiBold"

SW, SH = 13.333, 7.5
M = 0.6  # 좌우 여백

SITE = "https://15-165-169-171.sslip.io"
MCP_OAUTH = "https://15-165-169-171.sslip.io/mcp/oauth"

prs = Presentation()
prs.slide_width = Inches(SW)
prs.slide_height = Inches(SH)
BLANK = prs.slide_layouts[6]


def rgb(h):
    return RGBColor.from_string(h)


def img(name):
    return os.path.join(IMG, name)


# ---------- primitives ----------
def set_font(run, face, size, color, bold=False, spacing=None):
    f = run.font
    f.size = Pt(size)
    f.bold = bold
    f.color.rgb = rgb(color)
    rPr = run._r.get_or_add_rPr()
    if spacing is not None:
        rPr.set("spc", str(int(spacing * 100)))
    for tag in ("a:latin", "a:ea", "a:cs"):
        el = rPr.find(qn(tag))
        if el is None:
            el = etree.SubElement(rPr, qn(tag))
        el.set("typeface", face)
    rPr.set("lang", "ko-KR")
    rPr.set("altLang", "en-US")


STYLES = {
    # name: (face, size, color, line_spacing)
    "kicker": (F_MED, 10.5, FOREST, 1.0),
    "title": (F_SEMI, 29, INK, 1.2),
    "title_m": (F_SEMI, 25, INK, 1.22),
    "title_s": (F_SEMI, 22, INK, 1.24),
    "body": (F_REG, 13, BODY, 1.5),
    "body_s": (F_REG, 11.5, BODY, 1.45),
    "head": (F_MED, 14, INK, 1.3),
    "head_s": (F_MED, 12.5, INK, 1.3),
    "cap": (F_REG, 10, MUTED, 1.35),
    "num": (F_MED, 11, FOREST, 1.0),
}


def text(slide, x, y, w, h, paras, style="body", align=PP_ALIGN.LEFT, anchor=MSO_ANCHOR.TOP,
         name=None, space_after=0, **over):
    """paras: str (\n 은 문단) 또는 문단 리스트. 문단은 str 또는 [(text, {opts})] 런 리스트."""
    tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    if name:
        tb.name = name
    tf = tb.text_frame
    tf.word_wrap = True
    tf.auto_size = None
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    tf.vertical_anchor = anchor
    face, size, color, ls = STYLES[style]
    face = over.get("face", face)
    size = over.get("size", size)
    color = over.get("color", color)
    ls = over.get("ls", ls)
    spacing = over.get("spacing")
    if isinstance(paras, str):
        paras = paras.split("\n")
    for i, p in enumerate(paras):
        para = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        para.alignment = align
        para.line_spacing = ls
        if space_after and i < len(paras) - 1:
            para.space_after = Pt(space_after)
        runs = [(p, {})] if isinstance(p, str) else p
        for t, o in runs:
            r = para.add_run()
            r.text = t
            set_font(r, o.get("face", face), o.get("size", size), o.get("color", color),
                     bold=o.get("bold", over.get("bold", False)), spacing=o.get("spacing", spacing))
    return tb


def rect(slide, x, y, w, h, fill=None, line=None, line_w=0.75, shape=MSO_SHAPE.RECTANGLE, radius=None, name=None):
    s = slide.shapes.add_shape(shape, Inches(x), Inches(y), Inches(w), Inches(h))
    if name:
        s.name = name
    if fill:
        s.fill.solid()
        s.fill.fore_color.rgb = rgb(fill)
    else:
        s.fill.background()
    if line:
        s.line.color.rgb = rgb(line)
        s.line.width = Pt(line_w)
    else:
        s.line.fill.background()
    if radius is not None and shape == MSO_SHAPE.ROUNDED_RECTANGLE:
        s.adjustments[0] = radius
    s.shadow.inherit = False
    st = s._element.find(qn("p:style"))
    if st is not None:
        s._element.remove(st)
    if s.has_text_frame:
        s.text_frame.margin_left = s.text_frame.margin_right = 0
    return s


def line(slide, x1, y1, x2, y2, color=LINE, w=0.75, arrow=False, dash=False):
    c = slide.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches(x1), Inches(y1), Inches(x2), Inches(y2))
    c.line.color.rgb = rgb(color)
    c.line.width = Pt(w)
    ln = c.line._get_or_add_ln()
    if dash:
        d = etree.SubElement(ln, qn("a:prstDash"))
        d.set("val", "dash")
    if arrow:
        t = etree.SubElement(ln, qn("a:tailEnd"))
        t.set("type", "triangle")
        t.set("w", "med")
        t.set("len", "med")
    return c


def picture(slide, name, x, y, w=None, h=None, alt=""):
    kw = {}
    if w is not None:
        kw["width"] = Inches(w)
    if h is not None:
        kw["height"] = Inches(h)
    p = slide.shapes.add_picture(img(name), Inches(x), Inches(y), **kw)
    if alt:
        p._element.nvPicPr.cNvPr.set("descr", alt)
    return p


def table(slide, x, y, col_w, rows, size=11, row_h=0.5, header=True, head_fill=None, first_col_bold=True,
          highlight_last=False, pad=0.08):
    nrows, ncols = len(rows), len(col_w)
    gf = slide.shapes.add_table(nrows, ncols, Inches(x), Inches(y), Inches(sum(col_w)), Inches(row_h * nrows))
    tbl = gf.table
    tblPr = tbl._tbl.tblPr
    for a in ("firstRow", "bandRow"):
        tblPr.set(a, "0")
    sid = tblPr.find(qn("a:tableStyleId"))
    if sid is None:
        sid = etree.SubElement(tblPr, qn("a:tableStyleId"))
    sid.text = "{2D5ABB26-0587-4C30-8999-92F81FD0307C}"
    for i, wv in enumerate(col_w):
        tbl.columns[i].width = Inches(wv)
    for r in range(nrows):
        tbl.rows[r].height = Inches(row_h)
        is_head = header and r == 0
        is_hl = highlight_last and r == nrows - 1
        for c in range(ncols):
            cell = tbl.cell(r, c)
            cell.margin_left = Inches(pad if (c or highlight_last) else 0.02)
            cell.margin_right = Inches(pad)
            cell.margin_top = Inches(0.05)
            cell.margin_bottom = Inches(0.05)
            cell.vertical_anchor = MSO_ANCHOR.MIDDLE
            val = rows[r][c]
            tf = cell.text_frame
            tf.word_wrap = True
            runs = [(val, {})] if isinstance(val, str) else val
            para = tf.paragraphs[0]
            para.line_spacing = 1.3
            for t, o in runs:
                run = para.add_run()
                run.text = t
                if is_head:
                    set_font(run, F_MED, size - 1.5, FOREST, spacing=0.5)
                elif c == 0 and first_col_bold:
                    set_font(run, o.get("face", F_SEMI), size, o.get("color", WHITE if is_hl else INK))
                else:
                    set_font(run, o.get("face", F_REG), size, o.get("color", WHITE if is_hl else BODY))
            # 테두리: 아래 헤어라인만
            tcPr = cell._tc.get_or_add_tcPr()
            for child in list(tcPr):
                tcPr.remove(child)
            for side in ("a:lnL", "a:lnR", "a:lnT", "a:lnB"):
                ln = etree.SubElement(tcPr, qn(side))
                if side == "a:lnB" or (side == "a:lnT" and r == 0):
                    ln.set("w", str(Pt(1.0 if (is_head and side == "a:lnB") else 0.75)))
                    sf = etree.SubElement(ln, qn("a:solidFill"))
                    clr = etree.SubElement(sf, qn("a:srgbClr"))
                    clr.set("val", INK if (is_head and side == "a:lnB") else LINE)
                else:
                    ln.set("w", "0")
                    etree.SubElement(ln, qn("a:noFill"))
            fill = FOREST if is_hl else (head_fill if is_head and head_fill else None)
            if fill:
                sf = etree.SubElement(tcPr, qn("a:solidFill"))
                etree.SubElement(sf, qn("a:srgbClr")).set("val", fill)
            else:
                etree.SubElement(tcPr, qn("a:noFill"))
    return gf


# ---------- 배지와 키커 ----------
BADGE_STYLE = {"P": ("EFEFEA", BODY), "S": (FOREST, WHITE), "R": (WASH, FOREST)}
BADGE_KIND = {"P": "P", "S": "S", "R": "R", "Before": "P", "After": "S", "Hold": "P", "Ship": "S",
              "현재": "R", "RDS": "P", "결정": "S"}


def _text_w(t, size):
    """글자 폭 대략치 (인치). 한글 1em, 영문과 숫자 0.6em."""
    em = sum(0.93 if ord(ch) > 0x2E80 else (0.3 if ch == " " else 0.6) for ch in t)
    return em * size / 72


def badge_w(label, size=9.5):
    return max(0.3, _text_w(label, size) + 0.2)


def badge(slide, x, y, label, size=9.5, w=None, kind=None):
    k = kind or BADGE_KIND.get(label, "S")
    fill, fg = BADGE_STYLE[k]
    w = w or badge_w(label, size)
    h = size / 72 * 1.9
    r = rect(slide, x, y, w, h, fill=fill, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.28,
             name=f"badge {label}")
    tf = r.text_frame
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    tf.word_wrap = False
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run = p.add_run()
    run.text = label
    set_font(run, F_SEMI, size, fg)
    return r


def est_lines(t, w, size):
    return max(1, -(-_text_w(t, size) // (w * 1.03)))


def badge_rows(slide, x, y, w, items, size=11.5, gap=0.16, bsize=9.5, color=INK, ls=1.38):
    """items: [(배지 라벨, 문장)]. 배지 폭을 맞춰 세로로 쌓고 다음 y를 돌려준다."""
    bw = max(badge_w(lb, bsize) for lb, _ in items)
    tx = x + bw + 0.14
    tw = w - bw - 0.14
    for lb, t in items:
        lh = size / 72 * ls
        bh = bsize / 72 * 1.9
        badge(slide, x, y + (lh - bh) / 2 + 0.01, lb, size=bsize, w=bw)
        n = est_lines(t, tw, size)
        text(slide, tx, y, tw, lh * n + 0.05, t, "body", size=size, color=color, ls=ls)
        y += lh * n + gap
    return y


# =====================================================================
# 레이아웃 체계: 상단 내비 줄, 크고 굵은 제목, 평면 이미지 패널, 헤어라인 번호 리스트
# =====================================================================
TOTAL = 23
R = SW - M  # 오른쪽 여백선


def new_slide(bg=WHITE):
    s = prs.slides.add_slide(BLANK)
    s.background.fill.solid()
    s.background.fill.fore_color.rgb = rgb(bg)
    return s


def chrome(slide, section, topic, page, dark=False):
    fg = WHITE if dark else INK
    sub = SAGE if dark else MUTED
    rect(slide, M, 0.43, 0.1, 0.1, fill=WHITE if dark else FOREST, name="nav mark")
    text(slide, M + 0.2, 0.38, 4.0, 0.22, section, "cap", size=9.5, face=F_MED, color=fg, spacing=1.0)
    text(slide, 5.4, 0.38, 4.0, 0.22, topic, "cap", size=9.5, color=sub, spacing=1.0)
    text(slide, R - 2, 0.38, 2, 0.22, f"{page:02d} / {TOTAL}", "cap", size=9.5, face=F_MED, color=fg,
         align=PP_ALIGN.RIGHT, spacing=0.6)
    line(slide, M, 0.74, R, 0.74, color=PINE if dark else INK, w=0.75)
    picture(slide, "logo-lecta-white.png" if dark else "logo-lecta-ink.png", M, 6.98, h=0.2, alt="Lecta 로고")
    text(slide, R - 4, 6.98, 4, 0.22, "THE GLEANERS 최종 발표", "cap", size=8.5, color=sub, align=PP_ALIGN.RIGHT,
         spacing=0.8)


def kick(slide, x, y, label, w=5.0, color=FOREST, size=10.5, spacing=1.6):
    rect(slide, x, y + 0.045, 0.085, 0.085, fill=color, name="kicker mark")
    text(slide, x + 0.17, y, w - 0.17, 0.25, label, "kicker", spacing=spacing, color=color, size=size)


def heading(slide, kicker, lines, size=34, x=M, y=1.02, w=6.0, color=INK, ksize=10.5, kspacing=1.6):
    """키커 + 크고 굵은 제목. 제목 아래 y를 돌려준다."""
    kick(slide, x, y, kicker, w=w, size=ksize, spacing=kspacing, color=FOREST if color == INK else WASH)
    lh = size / 72 * 1.14
    text(slide, x, y + 0.36, w, lh * len(lines) + 0.1, lines, "title", size=size, face=F_REG, bold=True,
         color=color, ls=1.14, spacing=-0.4)
    return y + 0.36 + lh * len(lines)


def panel(slide, x, y, w, h, fill=FRAME, name="panel"):
    return rect(slide, x, y, w, h, fill=fill, name=name)


def shot(slide, name, x, y, w=None, h=None, alt="", border=True):
    from PIL import Image as _I
    im = _I.open(img(name))
    r = im.width / im.height
    if w is None:
        w = h * r
    if h is None:
        h = w / r
    picture(slide, name, x, y, w=w, h=h, alt=alt)
    if border:
        rect(slide, x, y, w, h, line="DCDCD6", line_w=0.5, name="shot border")
    return w, h


def numlist(slide, x, y, w, items, row_h, hsize=14, bsize=11.5, nsize=12, indent=0.6, close=True):
    """헤어라인으로 나눈 번호 리스트. items: [(번호, 소제목, [본문 줄])]"""
    for i, (n, h, b) in enumerate(items):
        yy = y + i * row_h
        line(slide, x, yy, x + w, yy, color=INK if i == 0 else LINE, w=0.75)
        text(slide, x, yy + 0.2, indent, 0.3, n, "num", size=nsize, face=F_SEMI, color=FOREST)
        text(slide, x + indent, yy + 0.17, w - indent, 0.32, h, "head", size=hsize, face=F_SEMI)
        text(slide, x + indent, yy + 0.17 + hsize / 72 * 1.75, w - indent, row_h - 0.6, b, "body_s", size=bsize)
    if close:
        yy = y + len(items) * row_h
        line(slide, x, yy, x + w, yy, color=LINE, w=0.75)


def block_head(slide, x, y, w, label, size=14):
    text(slide, x, y, w, 0.3, label, "head", size=size, face=F_SEMI)
    line(slide, x, y + 0.4, x + w, y + 0.4, color=INK, w=0.75)
    return y + 0.58


def section_cover(no, label_en, title, sub, index, tiles, page):
    """섹션 표지: 흰 바탕, 큰 포레스트 번호와 굵은 제목, 오른쪽 화면 패널과 목차."""
    from PIL import Image as _I
    s = new_slide()
    chrome(s, f"PART {no:02d}", label_en, page)
    text(s, M - 0.1, 0.95, 5.5, 2.3, f"{no:02d}", "title", size=150, face=F_REG, bold=True, color=FOREST,
         ls=0.95, spacing=-4)
    text(s, M, 4.7, 5.7, 1.0, title, "title", size=52, face=F_REG, bold=True, ls=1.05, spacing=-1)
    text(s, M, 5.85, 5.7, 0.4, sub, "body", size=14, color=BODY)
    px, py, pw, ph = 6.6, 1.0, SW - 6.6, 3.55
    panel(s, px, py, pw, ph)
    gap = 0.25
    ratios = [(lambda im: im.width / im.height)(_I.open(img(n))) for n, _ in tiles]
    inner_w = R - (px + 0.4)
    th = min(ph - 0.9, (inner_w - gap * (len(tiles) - 1)) / sum(ratios))
    x = px + 0.4
    ty = py + (ph - 0.25 - th) / 2
    for (n, cap), r in zip(tiles, ratios):
        shot(s, n, x, ty, w=th * r, h=th, alt=cap, border=not n.startswith("screen-phone"))
        text(s, x, ty + th + 0.08, max(th * r, 1.6), 0.22, cap, "cap", size=9, color=MUTED)
        x += th * r + gap
    y = 4.85
    for i, (pg, t) in enumerate(index):
        line(s, px, y, R, y, color=INK if i == 0 else LINE, w=0.75)
        text(s, px, y + 0.12, 0.6, 0.25, f"{pg:02d}", "num", size=11, face=F_SEMI, color=FOREST)
        text(s, px + 0.6, y + 0.1, R - px - 0.6, 0.3, t, "head", size=13, face=F_MED)
        y += 0.43
    line(s, px, y, R, y, color=LINE, w=0.75)
    return s


# =====================================================================
# 01 표지
# =====================================================================
s = new_slide()
rect(s, M, 0.43, 0.1, 0.1, fill=FOREST, name="nav mark")
text(s, M + 0.2, 0.38, 8, 0.22, "LIKELION SNU 2026 2학기 장기 프로젝트 최종 발표회", "cap", size=9.5, face=F_MED,
     color=INK, spacing=1.0)
text(s, R - 3, 0.38, 3, 0.22, "2026.12.19", "cap", size=9.5, face=F_MED, color=INK, align=PP_ALIGN.RIGHT,
     spacing=0.6)
line(s, M, 0.74, R, 0.74, color=INK, w=0.75)
text(s, M, 1.1, 6.2, 0.5, "선집(選集) / The things we keep.", "title", size=24, face=F_REG, bold=True, spacing=-0.3)
text(s, M, 1.85, 6.3, 0.8,
     ["마음에 남은 것들을 골라 엮은 기록에서 시작되는 새로운 취향의 발견",
      "사람과 AI가 함께 읽고 쓰는 취향 큐레이션 플랫폼"],
     "body", size=12.5, ls=1.6)
cov = [("png/2abdf1fca3.png", 253 / 375), ("png/5e09a3bfd6.png", 167 / 255), ("png/59692ada9e.png", 1.0)]
cx, cgap = 7.3, 0.2
cth = (R - cx - 2 * cgap) / sum(r for _, r in cov)
x = cx
for n, r in cov:
    picture(s, n, x, 1.1, w=cth * r, h=cth, alt="시연 선집 작품 표지")
    x += cth * r + cgap
text(s, cx, 1.1 + cth + 0.1, R - cx, 0.22, "Aftersun / Stoner / Pink Moon", "cap", size=9.5, color=MUTED)
lw = 7.4
lh_ = lw * 244 / 863
picture(s, "logo-lecta-ink.png", M, 6.75 - lh_, w=lw, alt="Lecta 로고")
rect(s, M + lw + 0.22, 6.75 - 0.36, 0.36, 0.36, fill=FOREST, name="cover mark")
text(s, R - 3.6, 6.1, 3.6, 0.7, [[("THE GLEANERS (3조)", {"face": F_SEMI})], "김예은, 배한준, 서지안, 홍순형"],
     "body_s", size=11.5, color=INK, align=PP_ALIGN.RIGHT, ls=1.5)

# =====================================================================
# 02 문제 정의
# =====================================================================
s = new_slide()
chrome(s, "OPENING", "PROBLEM", 2)
heading(s, "PROBLEM", ["이어진 취향,", "흩어진 기록"], size=44, w=4.2)
text(s, M, 5.55, 4.0, 0.4, [[("선집", {"face": F_SEMI, "size": 20, "color": INK}),
                              ("(選集)", {"face": F_LIGHT, "size": 20, "color": INK})]], "body")
text(s, M, 6.05, 4.0, 0.25, "마음에 남은 것들을 골라 엮은 기록", "body_s", size=12)
panel(s, 4.85, 1.0, 3.3, 5.6)
shot(s, "screen-phone-home.png", 5.25, 1.3, h=5.0, alt="Lecta 모바일 홈 실제 화면", border=False)
numlist(s, 8.75, 1.0, R - 8.75, [
    ("01", "흩어진 기록", ["영화, 책, 음악 앱 파편화", "취향 통합 아카이브 부재"]),
    ("02", "사라지는 이유", ["별점과 시청 이력만 잔존", "좋아한 맥락과 이유 유실"]),
    ("03", "나를 모르는 AI", ["실제 감상 기록 접근 불가", "추천 요청마다 취향 반복 설명"]),
], row_h=1.86, hsize=17, bsize=12, nsize=13)

# =====================================================================
# 03 섹션: 프로덕트 소개
# =====================================================================
section_cover(1, "PRODUCT", "프로덕트 소개",
              "차별점, 탐색, 편집과 공유, 추천 엔진",
              [(4, "블로그와 다른 Lecta의 자리"), (5, "온보딩과 실시간 작품 검색"),
               (6, "편집기, 템플릿, SNS 공유"), (7, "LLM 없는 설명형 추천 엔진")],
              [("screen-discover.png", "작품 탐색"), ("screen-phone-home.png", "모바일 홈")], 3)

# =====================================================================
# 04 정체성
# =====================================================================
s = new_slide()
chrome(s, "01 프로덕트 소개", "POSITIONING", 4)
yb = heading(s, "IDENTITY", ["글이 아니라", "작품 단위의 취향 공간"], size=30, w=4.8)
badge_rows(s, M, yb + 0.45, 4.3, [
    ("P", "1차 UAT 피드백: 블로그와 차별점 부족, SNS vs 아카이빙 모호"),
    ("S", "11/9 방향 확정: 팔로우, 댓글, 공동 전시 등 SNS 기능 제거"),
    ("R", "교차매체 아카이빙, 템플릿, 추천, 외부 공유에 집중"),
], size=12, gap=0.24)
rows = [
    ["서비스", "중심 단위", "Lecta가 다른 점"],
    ["네이버 블로그, 브런치", "글", "작품 정보 분산, Lecta는 작품이 기본 단위"],
    ["왓챠피디아, Letterboxd", "별점", "별점 대신 좋아한 이유 기록, 매체 통합 선집"],
    ["Are.na, Pinterest", "이미지, 링크", "작품 정보와 추천 결합, 템플릿 품질 유지"],
    ["Qloo", "B2B 데이터", "개인 이유 문장과 선집을 동의 하에 AI 연동"],
    ["Lecta", "작품과 이유", "아카이빙, 템플릿 편집, 근거형 추천, MCP 연동"],
]
table(s, 5.5, 1.0, [2.25, 1.35, R - 5.5 - 3.6], rows, size=11.5, row_h=0.84, highlight_last=True, pad=0.12)
text(s, 5.5, 6.22, R - 5.5, 0.25, "블로그와 경쟁 대신 이미지와 링크로 내보내는 취향 원본 지향", "cap", size=10.5,
     color=BODY)

# =====================================================================
# 05 온보딩과 탐색
# =====================================================================
s = new_slide()
chrome(s, "01 프로덕트 소개", "DISCOVER", 5)
yb = heading(s, "BROWSE WHAT STAYS", ["가벼운 첫 선택,", "실시간 작품 확장"], size=30, w=5.4)
numlist(s, M, yb + 0.4, 5.3, [
    ("01", "첫 가입 온보딩 (/welcome)", ["떨어지는 작품 공 3~16개 선택", "즉시 취향 태그와 초기 추천 생성"]),
    ("02", "외부 API 실시간 검색 (/discover)", ["DB 미등록 작품 5개 공식 API 동시 검색", "+ 클릭 순간 저장, 일부 장애 시 나머지 노출"]),
    ("03", "태그, 장르, 신청 창구", ["분위기 태그 102개, 매체별 장르 66개 필터", "없는 작품 바로 신청, My rooms에서 답변 확인"]),
], row_h=1.2, hsize=13.5, bsize=11.5)
panel(s, 6.45, 1.0, SW - 6.45, 5.6)
shot(s, "screen-discover.png", 6.85, 1.4, w=5.88, alt="Lecta Browse work 실제 화면")
text(s, 6.85, 6.05, 5, 0.22, "Browse work 실제 화면", "cap", size=9, color=MUTED)

# =====================================================================
# 06 편집기, 템플릿, 공유
# =====================================================================
s = new_slide()
chrome(s, "01 프로덕트 소개", "CURATION & EXPORT", 6)
yb = heading(s, "EDITOR & EXPORT", ["표지 12종과 내지 4종,", "완성형 선집 편집"], size=30, w=5.3)
text(s, M, yb + 0.35, 5.2, 0.8,
     ["다른 이의 선집에서 마주하는 뜻밖의 발견", "편집기 v5, 선택 템플릿 지원 배치만 노출"],
     "body", size=12.5)
panel(s, 6.3, 1.0, SW - 6.3, 4.15)
shot(s, "screen-editor.png", 6.65, 1.3, w=R - 6.65, alt="Lecta 편집기 v5 화면")
cols = [
    ("표지", "Search, Swatch, Contents, My cover 신설, 기존 표지 한글 기준 정비"),
    ("내지", "The Spread, The Edit, Afterimage + 신규 The Folio"),
    ("공유", "인스타 피드, 스토리, 블로그 비율 이미지, 표지 OG 링크, 카드 호버 영수증"),
]
widths = [3.7, 3.6, R - M - 3.7 - 3.6 - 2 * 0.4]
xx = M
for i, ((h, b), cw3) in enumerate(zip(cols, widths)):
    line(s, xx, 5.5, xx + cw3, 5.5, color=INK, w=0.75)
    text(s, xx, 5.62, 0.8, 0.28, h, "head_s", size=13, face=F_SEMI, color=FOREST)
    text(s, xx, 5.95, cw3, 0.6, b, "body_s", size=11)
    xx += cw3 + 0.4

# =====================================================================
# 07 추천 엔진 v2
# =====================================================================
s = new_slide()
chrome(s, "01 프로덕트 소개", "TASTE ENGINE V2", 7)
yb = heading(s, "EXPLAINABLE RECOMMENDATION", ["LLM 없는 추천 엔진,", "근거 문장 직접 인용"], size=30, w=4.8)
text(s, M, yb + 0.35, 4.4, 0.9, ["요청 경로 외부 LLM, API 키 미사용", "동일 입력, 동일 결과와 근거 보장"],
     "body", size=12.5)
fx0 = 5.5
rect(s, fx0, 1.0, R - fx0, 0.62, fill=FOREST, name="formula band")
text(s, fx0 + 0.25, 1.0, R - fx0 - 0.5, 0.62,
     "score = 0.28 S + 0.18 W + 0.14 C + 0.18 R + 0.08 G + 0.07 D + 0.07 N (+ 0.3 × 계보)",
     "head_s", size=12.5, color=WHITE, face=F_MED, anchor=MSO_ANCHOR.MIDDLE)
sig = [("S", "맥락", 28, "태그 벡터 + 작품 텍스트 유사도 평균", False),
       ("W", "이유 단어", 18, "좋아한 이유 텍스트 기반 태그 일치", False),
       ("C", "주제", 14, "큐레이션 제목, 소개 분위기 일치", False),
       ("R", "이유 문장", 18, "다른 큐레이터 이유 문장 유사도 (신규)", True),
       ("G", "공유 장르", 8, "희소 장르 가중 매체별 장르 점수 (신규)", True),
       ("D", "다양성", 7, "추천 결과 중복 방지, 동일 창작자 감점", False),
       ("N", "확장", 7, "큐레이션 미포함 신규 매체 가산점", False)]
bx0, by0, rh, unit = fx0 + 1.4, 1.9, 0.43, 2.1 / 28
for i, (k, n, v, d, new) in enumerate(sig):
    yy = by0 + i * rh
    text(s, fx0, yy + 0.04, 0.3, 0.25, k, "body_s", size=12, color=FOREST, face=F_SEMI)
    text(s, fx0 + 0.3, yy + 0.05, 1.1, 0.25, n, "body_s", size=11, color=INK)
    rect(s, bx0, yy + 0.07, v * unit, 0.22, fill=FOREST if new else SAGE)
    text(s, bx0 + v * unit + 0.08, yy + 0.05, 0.5, 0.25, f"{v}%", "body_s", size=10.5, color=INK, face=F_MED)
    text(s, fx0 + 4.25, yy + 0.06, R - fx0 - 4.25, 0.25, d, "cap", size=10, color=FOREST if new else BODY)
yb2 = by0 + 7 * rh + 0.2
half = (R - fx0 - 0.4) / 2
for xx, kk, bb in ((fx0, "LINEAGE / WIKIDATA", ["책 『Pachinko』 기준 시리즈 추천 시 각색작 1위", "원작, 각색, 파생작, 사운드트랙 연결"]),
                   (fx0 + half + 0.4, "REASON ECHO", ["공개 노트 서버 내부 임베딩 및 센터링", "점수 발생 시 근거 두 문장과 출처 필수 인용"])):
    line(s, xx, yb2, xx + half, yb2, color=INK, w=0.75)
    kick(s, xx, yb2 + 0.17, kk, w=half, size=9.5, spacing=1.2)
    text(s, xx, yb2 + 0.5, half, 0.8, bb, "body_s", size=10.5)

# =====================================================================
# 08 섹션: 주제와의 연관성
# =====================================================================
section_cover(2, "AGENT EXPERIENCE", "주제와의 연관성",
              "AI 에이전트도 사용자로 쓰는 프로덕트",
              [(9, "사람과 AI의 공용 엔진 구조"), (10, "OT 7대 기준과 서버 안전장치"),
               (11, "OAuth 링크 원클릭 연결")],
              [("screen-curations.png", "큐레이션 목록"), ("screen-phone-mcp.png", "MCP 연결 안내")], 8)

# =====================================================================
# 09 아키텍처
# =====================================================================
s = new_slide()
chrome(s, "02 주제와의 연관성", "ARCHITECTURE", 9)
yb = heading(s, "CORE PRINCIPLE", ["하나의 엔진,", "사람과 AI의 두 입구"], size=30, w=4.8)
text(s, M, yb + 0.35, 4.5, 1.3,
     ["추천용 LLM, 사이트 내 챗봇 미포함", "탐색, 선집, 추천, 보관함, 신청", "웹과 MCP 동일 기능 개방"],
     "body", size=12.5)
fx, fy, fw, fh = 5.5, 1.0, SW - 5.5, 4.1
panel(s, fx, fy, fw, fh, name="architecture panel")
text(s, fx + 0.4, fy + 0.3, 4, 0.22, "ONE ENGINE, TWO SURFACES", "kicker", size=9.5, spacing=1.4)


def node(x, y, w, h, kicker, title, sub, dark=False):
    rect(s, x, y, w, h, fill=FOREST if dark else WHITE, line=None if dark else LINE, line_w=0.75)
    text(s, x + 0.16, y + 0.14, w - 0.3, 0.2, kicker, "cap", size=8.5, spacing=1.0,
         color=WASH if dark else FOREST)
    text(s, x + 0.16, y + 0.38, w - 0.3, 0.3, title, "head_s", size=12, color=WHITE if dark else INK)
    text(s, x + 0.16, y + 0.7, w - 0.3, h - 0.75, sub, "cap", size=9, ls=1.35, color=WASH if dark else BODY)


nx = fx + 0.4
node(nx, fy + 0.75, 2.15, 1.35, "SURFACE 01", "사람 (브라우저)", ["Next.js App Router", "웹 UI + REST API /api/*"])
node(nx, fy + 2.4, 2.15, 1.35, "SURFACE 02", "AI 에이전트", ["MCP 서버, Streamable HTTP", "/mcp, /mcp/oauth"])
node(nx + 2.65, fy + 1.25, 2.3, 2.0, "SHARED CORE", "공용 서비스와 추천 엔진",
     ["src/lib/*", "recommend(), searchWorks(),", "createExhibition()", "Zod 스키마 공유"], dark=True)
node(nx + 5.45, fy + 1.5, 1.4, 1.5, "STORAGE", "PostgreSQL", ["Drizzle ORM"])
line(s, nx + 2.15, fy + 1.42, nx + 2.65, fy + 1.85, color=INK, w=1, arrow=True)
line(s, nx + 2.15, fy + 3.07, nx + 2.65, fy + 2.65, color=INK, w=1, arrow=True)
line(s, nx + 4.95, fy + 2.25, nx + 5.45, fy + 2.25, color=INK, w=1, arrow=True)
half = (R - fx - 0.4) / 2
for xx, hh, bb in ((fx, "동일 코드, 동일 근거", ["웹 API와 MCP 동일 서비스 함수, 스키마 공유", "사람과 AI 결과 및 근거 100% 일치"]),
                   (fx + half + 0.4, "양방향 취향 순환", ["Claude, ChatGPT, Cursor 한 번 연결", "대화 중 고른 작품 Lecta 자동 축적"])):
    line(s, xx, 5.38, xx + half, 5.38, color=INK, w=0.75)
    text(s, xx, 5.52, half, 0.28, hh, "head_s", size=13.5, face=F_SEMI)
    text(s, xx, 5.88, half, 0.8, bb, "body_s", size=11)

# =====================================================================
# 10 OT 7대 기준과 안전장치
# =====================================================================
s = new_slide()
chrome(s, "02 주제와의 연관성", "CHECKLIST & SAFETY", 10)
yb = heading(s, "SAFETY FIRST", ["화면 없는 실행,", "서버 강제 안전장치"], size=30, w=4.8)
text(s, M, yb + 0.3, 4.4, 0.3, "쓰기 기능 개방 전 불가 행위부터 차단", "body", size=12.5)
yy = block_head(s, M, yb + 0.95, 4.45, "서버 강제 4대 안전장치", size=13)
badge_rows(s, M, yy, 4.45, [
    ("1", "삭제, 공개 전환, 작품 제거 도구 미제공 (더하기 전용)"),
    ("2", "모든 쓰기 개인 인증 + 사람 승인 필수"),
    ("3", "AI 생성 선집 항상 비공개 초안 저장"),
    ("4", "버전 충돌 검사 + 외부 텍스트 인젝션 방어"),
], size=11, gap=0.12)
rows = [
    ["OT 체크리스트 기준", "Lecta 구현"],
    ["1. 화면 없이 사용 가능 여부", "MCP 도구 18개로 탐색~초안 전 과정 수행"],
    ["2. 기능 탐색 가능 여부", "tools/list에 역할, 입력, 제약 명시"],
    ["3. 입력과 결과 이해 여부", "공용 Zod 스키마, 실제 ID와 근거 구조화 반환"],
    ["4. 실제 행동 수행 여부", "초안 생성, 작품 추가, 외부 저장 등 쓰기 6종"],
    ["5. 상태와 결과 확인 여부", "조회 도구 즉시 재확인, 웹 My rooms 실시간 반영"],
    ["6. 위험 행동 제약 여부", "더하기 전용, 사람 승인, 비공개 초안, 호출 제한"],
    ["7. 실패 파악과 재시도 여부", "구조화 오류 코드, 멱등성 키, 버전 충돌 감지"],
]
table(s, 5.6, 1.0, [2.6, R - 5.6 - 2.6], rows, size=11, row_h=0.68)

# =====================================================================
# 11 OAuth 연결
# =====================================================================
s = new_slide()
chrome(s, "02 주제와의 연관성", "OAUTH", 11)
yb = heading(s, "YOUR TASTE, READABLE BY THE AI YOU CHOOSE", ["키 복사 제거,", "OAuth 링크 원클릭 연결"],
             size=30, w=4.5, ksize=8.5, kspacing=0.5)
badge_rows(s, M, yb + 0.45, 4.3, [
    ("Before", "개인 API 키 발급 후 수동 복사"),
    ("After", "OAuth 링크 1개 + 카카오 로그인"),
], size=12.5, gap=0.22, bsize=10)
panel(s, 5.2, 1.0, 3.3, 5.6)
shot(s, "screen-phone-mcp.png", 5.55, 1.3, h=5.0, alt="Lecta 홈 MCP 연결 안내 실제 화면", border=False)
numlist(s, 9.0, 1.0, R - 9.0, [
    ("01", "어디서든 내 취향 추천", ["주말 영화 질문 시 보관함과 이유 근거 제시"]),
    ("02", "대화 중 즉시 보관함 저장", ["\"보관함에 담아 줘\" 한마디로 바로 저장"]),
    ("03", "없는 작품 AI 검색 및 신청", ["외부 API 자동 가져오기, 미존재 시 팀 요청"]),
    ("04", "대화로 선집 초안 생성", ["테마 요청 → 사람 승인 → 비공개 초안 웹 편집"]),
], row_h=1.4, hsize=13.5, bsize=11, indent=0.5)

# =====================================================================
# 12 섹션: 개발 과정
# =====================================================================
section_cover(3, "DEVELOPMENT JOURNEY", "개발 과정",
              "피벗, 데이터, 표지 자유도, 배포 병목 해결",
              [(13, "피벗 과정과 4인 병렬 협업"), (14, "데이터 약관 대응과 추천 품질 검증"),
               (15, "표지 자유도와 배포 병목 해결")],
              [("screen-editor.png", "표지 편집기"), ("screen-phone-cover.png", "모바일 내지 표지")], 12)

# =====================================================================
# 13 타임라인과 협업
# =====================================================================
s = new_slide()
chrome(s, "03 개발 과정", "PIVOT & PROCESS", 13)
phases = [
    ("9/5 ~ 10/31", "LabRoute → Lecta 피벗",
     ["인터뷰 3건, 교수 면담 후 전면 피벗", "5일 만에 첫 MVP 구현 및 1차 UAT"]),
    ("11/1 ~ 11/14", "정체성 정비, 2차 UAT",
     ["11/9 SNS 제거 결정", "PostgreSQL, 카카오 로그인, 외부 API 5종 통합"]),
    ("11/16 ~ 12/13", "품질 개선, MCP 확장",
     ["피드백 26건 추적, 더미 300개 폐기", "폴더 보관함, 신청 창구, MCP 18도구, 배포 6분"]),
    ("12/14 ~ 12/19", "추천 v2, 최종 완성",
     ["계보와 문장 임베딩, 추천 검증, OAuth", "Terraform, 한글 표지 12종, SNS 공유"]),
]
g = 0.3
cw = (R - M - 3 * g) / 4
for i, (d, h, b) in enumerate(phases):
    xx = M + i * (cw + g)
    last = i == 3
    rect(s, xx, 1.0, cw, 0.07, fill=FOREST if last else INK, name="phase rule")
    text(s, xx, 1.25, cw, 0.4, d, "title", size=20, face=F_REG, bold=True, color=FOREST if last else INK,
         spacing=-0.3)
    text(s, xx, 1.78, cw, 0.3, h, "head", size=13.5, face=F_SEMI)
    text(s, xx, 2.16, cw, 1.0, b, "body_s", size=10)
panel(s, 0, 3.5, SW, 3.2, name="process band")
heading(s, "HOW WE WORKED", ["문제 범위 축소,", "계약 우선 병렬 협업"], size=28, y=3.85, w=4.9)
text(s, 5.9, 3.87, 3.2, 0.28, "데이터 계약 선행 (11/9)", "head_s", size=13.5, face=F_SEMI)
line(s, 5.9, 4.25, 9.1, 4.25, color=INK, w=0.75)
text(s, 5.9, 4.4, 3.2, 1.2,
     ["작품 타입, Zod 스키마 PR 우선 머지", "백엔드, 화면, MCP, 디자인 4트랙 동시 진행"],
     "body_s", size=11)
text(s, 9.5, 3.87, R - 9.5, 0.28, "선택과 집중", "head_s", size=13.5, face=F_SEMI)
line(s, 9.5, 4.25, R, 4.25, color=INK, w=0.75)
badge_rows(s, 9.5, 4.42, R - 9.5, [
    ("Hold", "친구 취향 궁합, 공동 전시, 자유 캔버스, 제목 AI"),
    ("Ship", "폴더 보관함, 작품 신청 창구, 영수증 호버"),
], size=11, gap=0.16, bsize=9)
line(s, M, 5.95, R, 5.95, color="DCDCD6")
text(s, M, 6.1, R - M, 0.3,
     "김예은(PM, 디자인, 편집기) / 배한준(백엔드, 추천, 인프라) / 홍순형(MCP, OAuth, 온보딩) / 서지안(추천, 보관함, UX)",
     "cap", size=10.5, color=INK)

# =====================================================================
# 14 데이터와 추천 검증
# =====================================================================
s = new_slide()
chrome(s, "03 개발 과정", "DATA & TRUST", 14)
yb = heading(s, "CHALLENGE 01 & 02", ["약관 준수 데이터 구조,", "시나리오 검증 기반 추천 개선"], size=27, w=6.0)
blocks = [
    ("영구 저장 vs 기한 캐시 분리", [("P", "카카오, TMDB 영구 저장 약관 충돌"),
                                ("S", "외부 ID와 사용자 글만 저장, 메타는 매일 갱신")]),
    ("자동 더미 300개 전량 폐기", [("P", "기계적 반복 제목으로 첫인상 저하"),
                               ("S", "직접 쓴 에디토리얼, 블로그 문체 30개 교체")]),
    ("블랙박스 추천 품질 검증", [("S", "소스코드 없이 5인 시나리오로 2라운드 테스트"),
                             ("R", "2라운드 \"조건부 즉시 연동 가능\" 판정")]),
]
yy = yb + 0.4
for h, rows_ in blocks:
    line(s, M, yy, M + 5.6, yy, color=INK, w=0.75)
    text(s, M, yy + 0.14, 5.6, 0.28, h, "head", size=13.5, face=F_SEMI)
    yy = badge_rows(s, M, yy + 0.52, 5.6, rows_, size=11.5, gap=0.08) + 0.14
tx, ty = 6.75, 1.0
panel(s, tx, ty, SW - tx, 5.6)
kick(s, tx + 0.4, ty + 0.35, "RECOMMENDATION QA", w=5, size=9.5, spacing=1.2)
text(s, tx + 0.4, ty + 0.68, 5.5, 0.4, "추천 품질 검증으로 고친 6건", "head", size=17, face=F_REG, bold=True)
c1 = 2.85
c2 = R - (tx + 0.4) - c1
hy = ty + 1.35
badge(s, tx + 0.4, hy, "P", size=9)
text(s, tx + 0.76, hy + 0.01, 2.2, 0.25, "발견 문제", "head_s", size=10.5, color=INK)
badge(s, tx + 0.4 + c1 + 0.08, hy, "S", size=9)
text(s, tx + 0.76 + c1 + 0.08, hy + 0.01, 2.2, 0.25, "적용 해결", "head_s", size=10.5, color=INK)
line(s, tx + 0.4, hy + 0.36, R, hy + 0.36, color=INK, w=1)
rows = [
    ["책 시드 시리즈 추천 시 각색작 누락", "Wikidata 계보 가산점으로 1위 배치"],
    ["이유 문장 점수 높은데 인용 부재", "점수 > 0 시 해당 문장 쌍 필수 인용"],
    ["인용문이 내 메모처럼 오인", "\"편집팀이\", \"다른 큐레이터가\" 출처 표기"],
    ["스핀오프가 \"각색\"으로 오표기", "동일 매체 연결 \"파생작\"으로 분리"],
    ["무관한 후보로 추천 개수 채움", "신호 없는 후보 제외, 짧은 결과 허용"],
    ["\"기억\"와 등 한국어 조사 오류", "받침 규칙 기반 josa() 유틸 적용"],
]
table(s, tx + 0.4, hy + 0.38, [c1, c2], rows, size=10.5, row_h=0.6, header=False)

# =====================================================================
# 15 표지 자유도, 편집기 통일, 배포 병목
# =====================================================================
s = new_slide()
chrome(s, "03 개발 과정", "CRAFT & OPS", 15)
yb = heading(s, "CHALLENGE 03 & 04", ["표지 자유도와 한글 정비,", "표지 색 추출 배포 병목 해결"], size=27, w=6.0)
yy = block_head(s, M, yb + 0.45, 5.6, "표지 UX와 직접 사진 첨부")
badge_rows(s, M, yy, 5.6, [
    ("P", "영문 폰트 한글 누락, 폭 늘리기로 자간 붕괴, 고정 템플릿 제약"),
    ("S", "폭 늘리기 제거, 한글 글꼴 15종 적용, 2~120자 극단값 검수"),
    ("S", "사용자 표지 사진 첨부(My cover), 사진만 보이기 옵션 추가"),
    ("R", "사진 미첨부 시 Search, Swatch 표지로 안정적 폴백"),
], size=11.5, gap=0.2)
rx = 6.75
rw = R - rx
yy = block_head(s, rx, 1.02, rw, "편집기와 카드 통일")
badge_rows(s, rx, yy, rw, [
    ("P", "템플릿별 지원 배치 불일치로 눌러도 반응 없는 버튼 발생"),
    ("S", "공용 코어(lecta-core) 통합, 선택 템플릿 지원 배치만 노출"),
    ("R", "홈, Curation, My rooms 전역 1:1 카드 및 영수증 호버 통일"),
], size=11.5, gap=0.14)
panel(s, rx - 0.3, 3.3, SW - rx + 0.3, 2.75, name="ops panel")
yy = block_head(s, rx, 3.55, rw, "표지 색 추출이 만든 배포 병목")
yy = badge_rows(s, rx, yy, rw, [
    ("P", "표지 색 자동 추출 도입 후 운영 서버 미응답 서울시 이미지 400개에 배포마다 8초 타임아웃 반복 "
          "(54분 소요, PR마다 1시간 대기)"),
    ("S", "실패 표지 30일 스킵, 색 추출 밤 배치 분리, Docker 빌드 CI 이전"),
    ("R", "배포 58분 → 6분 (10배 단축), 디스크 89% → 44% (실측 차트: Appendix A2)"),
], size=11.5, gap=0.14)

# =====================================================================
# 16 섹션: 기능 시연
# =====================================================================
section_cover(4, "LIVE DEMONSTRATION", "기능 시연",
              "웹 선집 제작 → Claude 승인 반영",
              [(17, "6단계 라이브 시연과 직접 체험"), (18, "마무리와 다음 단계")],
              [("png/2abdf1fca3.png", "Aftersun"), ("png/5e09a3bfd6.png", "Stoner"),
               ("png/b38fe3e709.png", "Never Let Me Go")], 16)

# =====================================================================
# 17 시연 흐름과 체험
# =====================================================================
s = new_slide()
chrome(s, "04 기능 시연", "TRY IT YOURSELF", 17)
steps = [
    ("홈 영수증 호버", "선집 인트로, 무드 목차, 카드 영수증"),
    ("외부 실시간 검색", "없는 작품 검색 후 + 즉시 저장"),
    ("표지, 내지 편집", "한 줄 이유, 표지 전환, 한글 안정성"),
    ("추천과 SNS 공유", "이유 인용 추천, 4:5 피드 이미지 저장"),
    ("Claude 취향 추천", "OAuth 연결, 내 기록 기반 영화 추천"),
    ("승인 후 웹 반영", "승인 → 작품 추가 → My rooms 새로고침"),
]
g = 0.2
cw = (R - M - 5 * g) / 6
for i, (h, b) in enumerate(steps):
    xx = M + i * (cw + g)
    ai = i >= 4
    rect(s, xx, 1.0, cw, 0.07, fill=FOREST if ai else INK, name="step rule")
    text(s, xx, 1.22, cw, 0.22, f"STEP {i + 1:02d}", "num", size=10, face=F_SEMI, color=FOREST if ai else MUTED,
         spacing=0.8)
    text(s, xx, 1.5, cw, 0.3, h, "head_s", size=13.5, face=F_SEMI)
    text(s, xx, 1.88, cw - 0.05, 0.8, b, "body_s", size=10.5)
text(s, M, 2.75, 4, 0.22, "STEP 01~04 사람 흐름 / STEP 05~06 Claude 흐름", "cap", size=9.5, color=MUTED)
panel(s, 0, 3.25, SW, 3.45, name="course band")
heading(s, "AFTER THE TALK", ["발표 후", "직접 체험 안내"], size=30, y=3.55, w=4.3)
text(s, M, 5.3, 4.2, 0.5, "어드민(/admin/requests, /agent-lab)은 Q&A 시 공개", "cap", size=10.5, color=BODY)
ax = 5.2
text(s, ax, 3.57, 2.6, 0.22, "COURSE A / 웹, 2분", "kicker", size=9.5, spacing=1.0)
text(s, ax, 3.86, 2.6, 0.3, "나만의 선집 만들기", "head", size=14.5, face=F_SEMI)
text(s, ax, 4.22, 2.6, 0.22, SITE, "cap", size=8.5, color=FOREST)
rect(s, ax + 2.62, 3.5, 1.06, 1.06, fill=WHITE, name="qr plate")
picture(s, "qr-site.png", ax + 2.65, 3.53, w=1.0, alt="Lecta 웹 QR 코드")
text(s, ax, 4.75, 3.7, 1.7,
     ["1. 카카오 로그인 (닉네임, 프로필만)", "2. 작품 공 3개 이상 선택",
      "3. Browse work에서 담아 큐레이션 생성", "4. 표지, 내지 선택 후 SNS 이미지 저장",
      "5. 없는 작품은 우측 하단 버튼 신청"],
     "body_s", size=10.5, ls=1.55, color=INK)
bx = 9.25
text(s, bx, 3.57, R - bx, 0.22, "COURSE B / CLAUDE MCP, 30초", "kicker", size=9.5, spacing=1.0)
text(s, bx, 3.86, R - bx, 0.3, "Claude에 Lecta 연결", "head", size=14.5, face=F_SEMI)
text(s, bx, 4.22, R - bx, 0.22, MCP_OAUTH, "cap", size=8.5, color=FOREST)
text(s, bx, 4.75, R - bx, 1.4,
     ["1. 설정 → 커넥터 → 커스텀 커넥터 추가", "2. 이름 Lecta, 위 URL 입력 후 추가", "3. 연결 → 카카오 로그인 및 허용",
      "ChatGPT, Claude Code: My rooms 키 발급 후 /mcp 연결"],
     "body_s", size=10.5, ls=1.55, color=INK)
text(s, bx, 6.2, R - bx, 0.3, "예시 질문: \"Lecta에서 내 취향 요약해 줘\"", "cap", size=10.5, color=FOREST,
     face=F_MED)

# =====================================================================
# 18 마무리 (전면 포레스트 그린)
# =====================================================================
s = new_slide(FOREST)
chrome(s, "04 기능 시연", "CLOSING", 18, dark=True)
heading(s, "NEXT STEPS", ["마음에 남은 것들을 엮어", "사람과 AI가 함께 읽는 선집"], size=28, w=6.6, color=WHITE)
nexts = ["실제 큐레이션과 사용 로그 축적 기반 추천 알고리즘 정교화",
         "현재 DB 중심 추천에서 더 넓은 작품군과 외부 작품으로 추천 범위 확장",
         "등록 작품 메타데이터 검증 및 트랙, 공연, 전시 태그 보강",
         "다양한 AI 클라이언트 MCP 연동 확대 및 실사용자 피드백 반영"]
yy = 2.65
for i, t in enumerate(nexts):
    line(s, M, yy, M + 6.6, yy, color=PINE, w=0.75)
    text(s, M, yy + 0.11, 0.5, 0.25, f"{i + 1:02d}", "num", size=10.5, face=F_SEMI, color=SAGE)
    text(s, M + 0.5, yy + 0.1, 6.1, 0.25, t, "body_s", size=11, color=WHITE)
    yy += 0.42
line(s, M, yy, M + 6.6, yy, color=PINE, w=0.75)
tx = 8.0
kick(s, tx, 1.02, "TRY LECTA NOW", w=3.0, color=WASH)
qx = R - 1.5
rect(s, qx, 1.02, 1.5, 1.5, fill=WHITE, name="qr plate")
picture(s, "qr-site-forest.png", qx + 0.08, 1.1, w=1.34, alt="Lecta 웹 QR 코드")
text(s, qx, 2.6, 1.5, 0.22, "웹 접속 QR", "cap", size=9, color=WASH, align=PP_ALIGN.CENTER)
text(s, tx, 1.45, 3.0, 0.22, "웹 서비스", "cap", size=9.5, color=SAGE)
text(s, tx, 1.69, 3.1, 0.28, SITE, "head_s", size=11, color=WHITE)
text(s, tx, 2.15, 3.0, 0.22, "Claude MCP OAuth 커넥터", "cap", size=9.5, color=SAGE)
text(s, tx, 2.39, 3.2, 0.28, MCP_OAUTH, "head_s", size=11, color=WHITE)
text(s, tx, 3.2, R - tx, 0.3, "세부 데이터, 인프라, MCP 명세: Appendix A1~A5", "cap", size=10, color=WASH)
tw_ = 7.6
picture(s, "serif-thank-you.png", M, 6.55 - tw_ * 283 / 1479, w=tw_, alt="Thank you.")
text(s, R - 4.5, 6.2, 4.5, 0.25, "THE GLEANERS / 2026.12.19 / 질문과 피드백 환영", "cap", size=10, color=WASH,
     align=PP_ALIGN.RIGHT)


# =====================================================================
# Appendix
# =====================================================================
def appendix(no, title, page):
    s = new_slide()
    chrome(s, "APPENDIX", f"A{no}", page)
    kick(s, M, 1.02, f"APPENDIX A{no}", w=3)
    text(s, M, 1.36, R - M, 0.55, title, "title", size=26, face=F_REG, bold=True, spacing=-0.3)
    return s


# 배포 시간 막대 차트 (실측 40회, A2에서 사용)
before = [("12/05", 22), ("12/05", 70), ("12/05", 58), ("12/06", 39), ("12/06", 59), ("12/11", 53), ("12/11", 63),
          ("12/12", 58), ("12/13", 59)]
after = [("12/13", 4), ("12/15", 4), ("12/15", 4), ("12/16", 4), ("12/16", 23), ("12/16", 5), ("12/16", 8),
         ("12/16", 6), ("12/16", 7), ("12/16", 6), ("12/16", 6), ("12/16", 6), ("12/16", 4), ("12/16", 6),
         ("12/18", 4), ("12/18", 5), ("12/18", 6), ("12/18", 6), ("12/18", 5), ("12/18", 10), ("12/18", 6),
         ("12/18", 7), ("12/18", 8), ("12/18", 7), ("12/18", 7), ("12/18", 6), ("12/18", 6), ("12/18", 10),
         ("12/18", 9), ("12/18", 6), ("12/18", 9)]
assert len(before) + len(after) == 40
assert statistics.median([m for _, m in before]) == 58
assert statistics.median([m for _, m in after]) == 6


def deploy_chart(s, left, right, top, base):
    vmax = 75
    cmaxh = base - top
    cx0 = left + 0.5
    pitch = (right - cx0) / 41  # 40개 + 기준선 자리 1
    bw = pitch * 0.62
    for v in (15, 30, 45, 60):
        yy = base - v / vmax * cmaxh
        line(s, cx0, yy, right, yy, color="DCDCD6", w=0.5)
        text(s, left, yy - 0.09, 0.42, 0.2, f"{v}분", "cap", size=8.5, align=PP_ALIGN.RIGHT)
    line(s, cx0, base, right, base, color=INK, w=0.75)
    idx = 0
    first_x = {}
    cut_x = None
    for seq, color in ((before, SAGE), (None, None), (after, FOREST)):
        if seq is None:
            cut_x = cx0 + idx * pitch + pitch / 2
            line(s, cut_x, top - 0.05, cut_x, base, color=FOREST, w=1, dash=True)
            idx += 1
            continue
        for d, m in seq:
            hh = m / vmax * cmaxh
            x = cx0 + idx * pitch + (pitch - bw) / 2
            r = rect(s, x, base - hh, bw, hh, fill=color)
            r.name = f"deploy {d} {m}분"
            first_x.setdefault(d, x)
            idx += 1
    text(s, cx0, top - 0.3, 1.2, 0.22, [[("개선 전 58분", {"face": F_SEMI, "color": INK})]], "cap", size=9.5)
    text(s, cut_x + 0.08, top - 0.3, 2.6, 0.22, "PR #30 색 추출 분리", "cap", size=9.5, color=FOREST)
    text(s, right - 1.6, base - 12 / vmax * cmaxh - 0.5, 1.6, 0.3,
         [[("개선 후 6분", {"face": F_SEMI, "color": FOREST, "size": 12})]], "cap", size=10, align=PP_ALIGN.RIGHT)
    for d in ("12/05", "12/11", "12/16", "12/18"):
        text(s, first_x[d] - 0.05, base + 0.07, 0.6, 0.2, d, "cap", size=8.5)


# A1
s = appendix(1, "공식 API, CC0 기반 7매체 카탈로그와 품질 수치", 19)
rows = [
    ["매체", "공식 소스", "약관 대응과 갱신"],
    ["영화, 시리즈", "TMDB", "로고와 고지문 표기, 기한 캐시 90일, 줄거리 임베딩과 외부 AI 전송 제외"],
    ["책", "카카오 책 검색", "기한 캐시 1일, 매일 03:00 갱신"],
    ["앨범, 곡", "MusicBrainz, Cover Art Archive, ListenBrainz", "CC0 소스, ListenBrainz 인기곡 300곡 적재"],
    ["공연", "KOPIS", "예매 순위 7개 장르 300개 적재"],
    ["전시", "서울시 문화행사", "포스터 복제 대신 공식 URL, 출처, 원 페이지 링크 표시"],
    ["작품 계보", "Wikidata (CC0)", "원작과 각색 P144, 파생작 P4969, 사운드트랙 P406"],
]
table(s, M, 2.25, [1.35, 2.55, 3.85], rows, size=10.5, row_h=0.56)
text(s, M, 6.3, 7.75, 0.45,
     "11/10 조사 제약: 멜론, 왓챠피디아, 예매처 공개 API 없음 / Spotify 5명 제한 / 네이버 책 API 2026-07-31 종료 / 알라딘 종료",
     "cap", size=9.5, color=BODY)
stats = [("513 / 900", "곡, 공연, 전시 태그 보유", "기존 144개에서 개선, 공연 31개에서 300개"),
         ("579 / 964", "앨범 태그 보유", "기존 146개에서 개선"),
         ("46쌍", "중복 작품 병합, 전수 확인 오탐 0", "시드 \"Parasite\"와 TMDB \"기생충\" 같은 경우"),
         ("30건", "한국어 소개문 태그 오탐 전부 제거", "\"하루키 → 일상\" 같은 부분 일치 차단")]
panel(s, 8.7, 2.25, SW - 8.7, 4.35, name="stats panel")
for i, (big, cap1, cap2) in enumerate(stats):
    yy = 2.42 + i * 1.03
    text(s, 9.0, yy, 3.7, 0.5, big, "title", size=26, face=F_REG, bold=True, color=FOREST, spacing=-0.3)
    text(s, 9.0, yy + 0.48, 3.7, 0.22, cap1, "head_s", size=11)
    text(s, 9.0, yy + 0.72, 3.7, 0.22, cap2, "cap", size=9.5, color=BODY)

# A2
s = appendix(2, "월 $9 크레딧 내에서 돌아가는 실서비스 운영 구조", 20)
text(s, M, 1.92, 11.8, 0.25, "Q&A 참고: 자동 배포, 일일 백업, 장애 알림과 40회 배포 실측",
     "cap", size=10.5, color=BODY)
text(s, M, 2.45, 5.9, 0.28, "운영 구조 3요소", "head", size=14, face=F_SEMI)
numlist(s, M, 2.87, 5.9, [
    ("01", "자동 배포 (CI/CD)", ["코드 머지 시 테스트 통과 후 서버 자동 반영", "보안 포트(SSH) 폐쇄, 시크릿 AWS 안전 보관"]),
    ("02", "매일 새벽 데이터 백업", ["매일 새벽 DB 백업 + 디스크 스냅샷 자동 저장", "실제 백업 데이터 복구 테스트 통과"]),
    ("03", "자동 장애 알림", ["5분마다 서비스 상태 자동 점검", "연속 실패 또는 야간 작업 누락 시 팀 메일 발송"]),
], row_h=1.2, hsize=13.5, bsize=11)
rx = 7.2
kick(s, rx, 2.45, "실제 배포 시간 40회 (GITHUB ACTIONS)", w=5.3, size=9.5, spacing=1.0)
deploy_chart(s, rx, R, 3.2, 4.85)
text(s, rx, 5.3, 5.3, 0.28, "비용 판단", "head", size=13.5, face=F_SEMI)
badge_rows(s, rx, 5.68, R - rx, [
    ("현재", "월 약 $9 (AWS 크레딧 상쇄, 실지출 $0)"),
    ("RDS", "별도 DB 도입 시 월 약 $30 (크레딧 4개월 소진)"),
    ("결정", "DB 분리 보류, 일일 백업과 복구 훈련으로 안정성 확보"),
], size=10.5, gap=0.08, bsize=9)

# A3
s = appendix(3, "MCP 도구 18개 전체 명세 (읽기 12, 쓰기 6)", 21)
groups = [
    ("탐색, 작품, 계보 / 읽기 7", [
        ("search_works", "카탈로그 작품 검색, 다른 도구에 넘길 실제 ID 반환"),
        ("find_related_works", "시드 작품이나 전시 기준 관련 작품 추천"),
        ("get_work_lineage", "원작, 각색, 파생작, 사운드트랙 연결 읽기"),
        ("get_exhibition", "전시 하나의 작품 순서와 큐레이터 노트"),
        ("recommend_for_exhibition", "전시에 맞는 작품 추천, 점수 내역과 근거"),
        ("search_curations", "공개 큐레이션 키워드 검색"),
        ("search_external_works", "TMDB, 카카오 책, MusicBrainz, KOPIS, 서울시 검색")]),
    ("내 취향, 내 기록 / 인증 읽기 5", [
        ("get_my_taste", "취향의 근거 작품, 강한 분위기 태그와 매체"),
        ("recommend_for_me", "내 취향 기준 작품과 큐레이션 추천"),
        ("get_my_library", "좋아요한 작품, 큐레이션과 보관함"),
        ("list_my_exhibitions", "내가 만든 큐레이션, 초안 포함 최신순"),
        ("list_my_work_requests", "작품 신청 내역과 팀 답변")]),
    ("행동 / 인증 + 사람 승인 쓰기 6", [
        ("create_exhibition_draft", "작품 2~8개로 비공개 초안, requestId 멱등"),
        ("import_external_work", "외부 검색 결과 카탈로그 추가"),
        ("save_to_library", "좋아요 또는 보관함 저장"),
        ("add_to_exhibition", "내 큐레이션 끝에 작품과 이유 한 줄 추가"),
        ("update_exhibition", "제목, 소개, 순서, 이유 수정, expectedVersion"),
        ("request_missing_work", "어디에도 없는 작품 팀 신청")]),
]
gw = (R - M - 2 * 0.35) / 3
for gi, (gh, tools) in enumerate(groups):
    gx = M + gi * (gw + 0.35)
    act = gi == 2
    rect(s, gx, 2.2, gw, 0.07, fill=FOREST if act else INK, name="group rule")
    text(s, gx, 2.38, gw, 0.25, gh, "kicker", size=10, spacing=0.8, color=FOREST if act else INK)
    for ti, (n, d) in enumerate(tools):
        yy = 2.78 + ti * 0.52
        text(s, gx, yy, gw, 0.22, n, "head_s", size=10.5, color=FOREST if act else INK)
        text(s, gx, yy + 0.23, gw, 0.22, d, "cap", size=9.5, color=BODY)
text(s, M, 6.5, R - M, 0.25,
     "모든 쓰기에 개인 인증과 approvedByHuman: true 필요 / 삭제, 공개 전환, 작품 제거, 좋아요 취소 도구 미제공 (출처: mcp/tools.ts)",
     "cap", size=9.5, color=BODY)

# A4
s = appendix(4, "학습 가중치, 매체별 장르 IDF, 임베딩 센터링 실측", 22)
gw = (R - M - 2 * 0.35) / 3
cols3 = [M + i * (gw + 0.35) for i in range(3)]
for i, lab in enumerate(("LEARNED WEIGHTS / weights:fit", "GENRE IDF / 66개 매체별 장르", "EMBEDDING CENTERING / R 신호")):
    rect(s, cols3[i], 2.2, gw, 0.07, fill=INK, name="group rule")
    text(s, cols3[i], 2.38, gw, 0.25, lab, "kicker", size=9.5, spacing=1.0)
text(s, cols3[0], 2.75, 1.8, 0.55, "0.836", "title", size=30, face=F_REG, bold=True, color=FOREST)
text(s, cols3[0], 3.33, 1.8, 0.22, "AUC, 합성 763표본", "cap", size=9.5)
text(s, cols3[0] + 1.9, 2.75, 1.8, 0.55, "0.387", "title", size=30, face=F_REG, bold=True, color=FOREST)
text(s, cols3[0] + 1.9, 3.33, 1.9, 0.22, "로그 손실, 기준선 0.508", "cap", size=9.5)
text(s, cols3[0], 3.8, gw, 2.6,
     ["노출, 클릭, 24시간 내 추가 로그로 로지스틱 회귀 학습", "실제 추가 30건 전까지 coldstart-v2 유지",
      "활성화 시에도 shrink=0.5로 기본 가중치와 혼합", "응답마다 modelVersion 기록"],
     "body_s", size=10.5)
text(s, cols3[1], 2.78, gw, 1.5,
     ["후보 매체 안 IDF 가중 Jaccard", "흔한 장르(영화의 드라마)는 작게, 드문 장르(SF, 미스터리)는 크게"],
     "body_s", size=10.5)
text(s, cols3[1], 3.95, gw, 0.22, "영화와 책 사이 교차 비교 6장르", "head_s", size=11)
gx = cols3[1]
for gname in ("SF", "판타지", "미스터리", "로맨스", "역사", "클래식"):
    gwd = 0.2 + 0.12 * len(gname)
    rect(s, gx, 4.3, gwd, 0.3, fill=WASH, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.5)
    text(s, gx, 4.34, gwd, 0.22, gname, "cap", size=9.5, color=FOREST, align=PP_ALIGN.CENTER)
    gx += gwd + 0.06
text(s, cols3[2], 2.78, gw, 0.22, "multilingual-e5-small, 384차원, 서버 안 ONNX", "head_s", size=11)
vy = 3.25
text(s, cols3[2], vy, 1.2, 0.22, "원시 코사인", "cap", size=9.5, color=BODY)
rect(s, cols3[2] + 1.25, vy + 0.06, 2.4, 0.1, fill=LINE)
rect(s, cols3[2] + 1.25 + 2.4 * 0.80, vy + 0.02, 2.4 * 0.10, 0.18, fill=SAGE)
text(s, cols3[2] + 1.25, vy + 0.25, 2.4, 0.2, "0.85 근처 밀집, 문장 구분 불가", "cap", size=8.5)
vy = 3.9
text(s, cols3[2], vy, 1.2, 0.22, "센터링 후", "cap", size=9.5, color=BODY)
rect(s, cols3[2] + 1.25, vy + 0.06, 2.4, 0.1, fill=LINE)
rect(s, cols3[2] + 1.25 + 2.4 * 0.33, vy + 0.02, 2.4 * 0.17, 0.18, fill=FOREST)
text(s, cols3[2] + 1.25, vy + 0.25, 2.4, 0.2, "0.33~0.50 구간 점수 스케일", "cap", size=8.5)
text(s, cols3[2], 4.6, gw, 2.0,
     ["편집 노트 131문장으로 실측", "평균 벡터 제거 후 최근접 문장 쌍 코사인 사용",
      "0.33 미만 0점, 점수 발생 시 두 문장과 작성자 인용", "비공개, 초안 노트 임베딩 제외"],
     "body_s", size=10.5)

# A5
s = appendix(5, "1차 UAT → 최종 발표 주요 지표 변화", 23)
rows = [
    ["지표", "10/31 1차 UAT", "11/14 2차 UAT", "12/19 최종 데모데이"],
    ["데이터베이스", "로컬 SQLite, 단일 데모 유저", "PostgreSQL + Drizzle + 카카오 로그인", "PostgreSQL + 일일 S3 백업, EBS 스냅샷, 복구 훈련 통과"],
    ["작품 데이터", "시드 46개에서 132개, 위키백과 이미지", "공식 API 5종, 담는 순간 저장", "API 5종 + 일일 갱신, 중복 46쌍 병합, 태그 513/900, 579/964"],
    ["태그와 장르", "분위기 태그 41개", "41개, 외부 작품 태그 부재", "8개 카테고리 102개 태그, 매체별 장르 66개"],
    ["시드 큐레이션", "에디토리얼 4개 고정", "태그 조합 더미 300개", "직접 쓴 에디토리얼, 블로그 페르소나 30개 + 기본 4개"],
    ["템플릿", "가로 벽 1종 고정", "템플릿 3종 + v5 편집기 초안", "표지 12종, 내지 4종, SNS 공유 슬라이드"],
    ["추천 엔진", "coldstart-v1, 고정 5신호", "큐레이션 추천 추가", "coldstart-v2, 7신호 + 계보 + 이유 문장 + 학습 가중치"],
    ["MCP와 연결", "5개 도구, 공용 Bearer 키", "개인 MCP 키 (해시 저장)", "18개 도구, OAuth 2.1 원클릭, 프롬프트 인젝션 방어"],
    ["자동 테스트", "15개", "93개", "373개 (52개 파일)"],
    ["배포와 운영", "로컬 노트북 시연", "EC2 수동 + 초기 CI, 배포 약 58분", "Terraform, ECR, SSM, 배포 6분, 헬스체크 알림, 월 약 $9"],
    ["누적 개발량", "초기 MVP", "PR #1~#11", "커밋 251개, PR #1~#66"],
]
table(s, M, 2.2, [1.55, 2.75, 3.2, R - M - 7.5], rows, size=9.5, row_h=0.4)

prs.save(OUT)
print("saved", OUT, len(prs.slides), "slides")
