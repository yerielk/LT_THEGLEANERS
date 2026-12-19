"""Lecta 최종 발표 PowerPoint 빌드 스크립트 (python-pptx).

먼저 assets.py 로 docs/img/final-deck/*.png 를 만든 뒤 실행한다.
  python3 scripts/final-deck/build.py
결과: docs/Lecta_최종발표.pptx (16:9, 13.333 x 7.5 in, 본편 18장 + Appendix 5장)

모든 숫자와 사실은 docs/Lecta_최종발표_통합맥락.md 를 기준으로 한다.
필기체 단어, 로고, 사진, QR만 이미지이고 나머지는 편집 가능한 텍스트, 표, 도형이다.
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
M = 0.75  # 좌우 여백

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
                     spacing=o.get("spacing", spacing))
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


def script(slide, word, x, y, w):
    # 초록 필기체 장식은 사용하지 않음 (마지막 thanks만 유지)
    if word != "thanks":
        return None
    fname = "script-" + word.replace(" ", "-") + ".png"
    p = picture(slide, fname, x, y, w=w, alt=word)
    p.name = "script " + word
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
            cell.margin_left = Inches(pad if c else 0.02)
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
                    set_font(run, o.get("face", F_MED), size, o.get("color", INK))
                else:
                    set_font(run, o.get("face", F_REG), size, o.get("color", INK if is_hl else BODY))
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
            fill = WASH if is_hl else (head_fill if is_head and head_fill else None)
            if fill:
                sf = etree.SubElement(tcPr, qn("a:solidFill"))
                etree.SubElement(sf, qn("a:srgbClr")).set("val", fill)
            else:
                etree.SubElement(tcPr, qn("a:noFill"))
    return gf


# ---------- page furniture ----------
def chrome(slide, label, page, dark=False, footer=True):
    picture(slide, "logo-lecta-white.png" if dark else "logo-lecta-ink.png", M, 0.42, h=0.27, alt="Lecta 로고")
    text(slide, SW - M - 5, 0.47, 5, 0.25, label, "cap", align=PP_ALIGN.RIGHT, spacing=0.4,
         color=WASH if dark else MUTED)
    if footer:
        text(slide, M, SH - 0.5, 4, 0.22, "THE GLEANERS 최종 발표", "cap", size=9, spacing=0.4,
             color=WASH if dark else MUTED)
    text(slide, SW - M - 1, SH - 0.5, 1, 0.22, f"{page:02d}", "cap", align=PP_ALIGN.RIGHT, size=9,
         color=WASH if dark else INK)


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


def kick(slide, x, y, label, w=5.0, color=FOREST, size=10.5, spacing=1.6, align=PP_ALIGN.LEFT):
    """작은 포레스트 정사각형이 붙은 키커."""
    rect(slide, x, y + 0.045, 0.085, 0.085, fill=color, name="kicker mark")
    text(slide, x + 0.17, y, w - 0.17, 0.25, label, "kicker", spacing=spacing, color=color, size=size,
         align=align)


def new_slide(bg=WHITE):
    s = prs.slides.add_slide(BLANK)
    s.background.fill.solid()
    s.background.fill.fore_color.rgb = rgb(bg)
    return s


def phone(slide, x, y, w, h):
    """세로 미니멀 화이트 폰 목업. 화면 영역 좌표를 돌려준다."""
    rect(slide, x, y, w, h, fill=WHITE, line="D6D6D0", line_w=1, shape=MSO_SHAPE.ROUNDED_RECTANGLE,
         radius=0.13, name="phone frame")
    inset = 0.11
    sx, sy, sw, sh = x + inset, y + inset, w - 2 * inset, h - 2 * inset
    return sx, sy, sw, sh


def phone_notch(slide, x, y, w):
    rect(slide, x + w / 2 - 0.32, y + 0.2, 0.64, 0.12, fill=INK, shape=MSO_SHAPE.ROUNDED_RECTANGLE,
         radius=0.5, name="phone notch")


def section_cover(no, label_en, title, sub, index, tiles, page):
    """섹션 표지: 포레스트 전면 배경, 큰 번호, 섹션 목차, Lecta 실제 화면 타일 3장."""
    s = new_slide(FOREST)
    picture(s, "logo-lecta-white.png", 0.62, 0.42, h=0.27, alt="Lecta 로고")
    text(s, 6.2, 0.47, SW - 0.62 - 6.2, 0.25, f"PART {no:02d} / {label_en}", "kicker", align=PP_ALIGN.RIGHT,
         spacing=2.2, color=SAGE)
    text(s, 0.55, 0.95, 5.2, 2.4, f"{no:02d}", "title", size=170, color=WHITE, ls=1.0, face=F_LIGHT)
    text(s, 0.62, 3.45, 5.2, 0.7, title, "title", size=36, color=WHITE, face=F_SEMI)
    text(s, 0.62, 4.2, 5.2, 0.4, sub, "body", size=13.5, color=SAGE)
    # 목차: 쪽 번호와 짧은 제목, 헤어라인 구분
    y = 4.95
    line(s, 0.62, y, 5.75, y, color=PINE, w=0.75)
    for pg, t in index:
        text(s, 0.62, y + 0.12, 0.6, 0.3, f"{pg:02d}", "num", color=SAGE, size=11)
        text(s, 1.22, y + 0.11, 4.5, 0.3, t, "body", size=12.5, color=WHITE, ls=1.2)
        y += 0.46
        line(s, 0.62, y, 5.75, y, color=PINE, w=0.75)
    # 이미지: Lecta 화면과 카탈로그 작품을 원래 비율 그대로, 높이를 맞춰 한 줄로
    from PIL import Image as _I
    tx0, gap = 6.4, 0.22
    avail = SW - 0.62 - tx0
    ratios = [(lambda im: im.width / im.height)(_I.open(img(n))) for n, _ in tiles]
    th = min((avail - gap * (len(tiles) - 1)) / sum(ratios), 4.6)
    ty = 6.35 - th
    x = tx0 + (avail - (th * sum(ratios) + gap * (len(tiles) - 1)))
    for (n, cap), r in zip(tiles, ratios):
        picture(s, n, x, ty, w=th * r, h=th, alt=cap)
        text(s, x, ty + th + 0.14, th * r, 0.3, cap, "cap", size=10, color=SAGE)
        x += th * r + gap
    text(s, SW - 0.62 - 1.3, SH - 0.5, 1.3, 0.22, f"{page:02d}", "cap", align=PP_ALIGN.RIGHT, size=9,
         color=SAGE)
    return s


# =====================================================================
# 01 표지
# =====================================================================
s = new_slide()
rect(s, 0.62, 0, SW - 1.24, SH, fill=FRAME, name="cover frame")
text(s, 0.62, 0.62, SW - 1.24, 0.25, "LIKELION SNU 2026 2학기 장기 프로젝트 최종 발표회", "kicker",
     align=PP_ALIGN.CENTER, spacing=1.6)
lw = 2.55
picture(s, "logo-lecta-ink.png", (SW - lw) / 2, 1.02, w=lw, alt="Lecta 로고")
text(s, 0.62, 2.12, SW - 1.24, 0.5, "선집(選集) / The things we keep.", "title", align=PP_ALIGN.CENTER,
     size=23, face=F_LIGHT)
text(s, 2.4, 2.72, SW - 4.8, 0.7,
     ["마음에 남은 것들을 골라 엮은 기록에서 시작되는 새로운 취향의 발견",
      "사람과 AI가 함께 읽고 쓰는 취향 큐레이션 플랫폼"],
     "body", align=PP_ALIGN.CENTER, size=13)
aw = 5.7
ah = aw * 1180 / 1860
picture(s, "arch-01-cover.png", (SW - aw) / 2, SH - ah, w=aw, alt="Aftersun, Stoner, Pink Moon 표지")
text(s, 1.05, 6.36, 3.0, 0.7, ["THE GLEANERS (3조)", "김예은, 배한준, 서지안, 홍순형"], "body_s",
     size=11, color=INK, ls=1.5)
text(s, SW - 1.05 - 3.0, 6.36, 3.0, 0.7, ["2026.12.19", "Aftersun / Stoner / Pink Moon"], "body_s",
     size=11, color=INK, align=PP_ALIGN.RIGHT, ls=1.5)

# =====================================================================
# 02 문제 정의
# =====================================================================
s = new_slide()
chrome(s, "OPENING", 2)
kick(s, M, 1.45, "PROBLEM", w=3.7)
text(s, M, 1.82, 4.2, 1.4, ["이어진 취향,", "흩어진 기록"], "title", size=34)
text(s, M, 4.15, 4.0, 0.35, [[("선집", {"face": F_SEMI, "size": 17, "color": INK}),
                               ("(選集)", {"face": F_LIGHT, "size": 17, "color": INK})]], "body")
text(s, M, 4.58, 4.0, 0.25, "마음에 남은 것들을 골라 엮은 기록", "body_s", size=11.5)
px, py, pw = 5.42, 1.0, 2.5
ph = (pw - 0.22) * 1330 / 692 + 0.22
sx, sy, sw_, sh_ = phone(s, px, py, pw, ph)
picture(s, "screen-phone-home.png", sx, sy, w=sw_, h=sh_, alt="Lecta 모바일 홈 실제 화면")
problems = [
    ("01", "흩어진 기록", ["영화, 책, 음악 앱 파편화", "취향 통합 아카이브 부재"]),
    ("02", "사라지는 이유", ["별점과 시청 이력만 잔존", "좋아한 맥락과 이유 유실"]),
    ("03", "나를 모르는 AI", ["실제 감상 기록 접근 불가", "추천 요청마다 취향 반복 설명"]),
]
for i, (n, h, b) in enumerate(problems):
    yy = 1.2 + i * 1.78
    text(s, 8.95, yy, 1.0, 0.45, n, "title", size=24, color=FOREST, face=F_SEMI, ls=1.0)
    text(s, 8.95, yy + 0.5, 3.7, 0.32, h, "head", size=15)
    text(s, 8.95, yy + 0.9, 3.7, 0.7, b, "body_s", size=11.5)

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
chrome(s, "01 프로덕트 소개 / POSITIONING", 4)
kick(s, M, 1.3, "IDENTITY", w=4.0)
text(s, M, 1.65, 4.3, 1.2, ["글이 아니라", "작품 단위의 취향 공간"], "title_m")
badge_rows(s, M, 3.05, 4.1, [
    ("P", "1차 UAT 피드백: 블로그와 차별점 부족, SNS vs 아카이빙 모호"),
    ("S", "11/9 방향 확정: 팔로우, 댓글, 공동 전시 등 SNS 기능 제거"),
    ("R", "교차매체 아카이빙, 템플릿, 추천, 외부 공유에 집중"),
], size=12, gap=0.26)
rows = [
    ["서비스", "중심 단위", "Lecta가 다른 점"],
    ["네이버 블로그, 브런치", "글", "작품 정보 분산, Lecta는 작품이 기본 단위"],
    ["왓챠피디아, Letterboxd", "별점", "별점 대신 좋아한 이유 기록, 매체 통합 선집"],
    ["Are.na, Pinterest", "이미지, 링크", "작품 정보와 추천 결합, 템플릿 품질 유지"],
    ["Qloo", "B2B 데이터", "개인 이유 문장과 선집을 동의 하에 AI 연동"],
    ["Lecta", "작품과 이유", "아카이빙, 템플릿 편집, 근거형 추천, MCP 연동"],
]
table(s, 5.35, 1.35, [2.2, 1.35, 3.7], rows, size=11.5, row_h=0.8, highlight_last=True)
text(s, 5.35, 6.4, 7.2, 0.25, "블로그와 경쟁 대신 이미지와 링크로 내보내는 취향 원본 지향", "cap")

# =====================================================================
# 05 온보딩과 탐색
# =====================================================================
s = new_slide()
chrome(s, "01 프로덕트 소개 / DISCOVER", 5)
kick(s, M, 1.3, "BROWSE WHAT STAYS", w=5.0)
text(s, M, 1.65, 5.4, 1.2, ["가벼운 첫 선택,", "실시간 작품 확장"], "title_m")
items = [
    ("첫 가입 온보딩 (/welcome)", ["떨어지는 작품 공 3~16개 선택", "즉시 취향 태그와 초기 추천 생성"]),
    ("외부 API 실시간 검색 (/discover)", ["DB 미등록 작품 5개 공식 API 동시 검색", "+ 클릭 순간 저장, 일부 장애 시 나머지 노출"]),
    ("태그, 장르, 신청 창구", ["분위기 태그 102개, 매체별 장르 66개 필터", "없는 작품 바로 신청, My rooms에서 답변 확인"]),
]
for i, (h, b) in enumerate(items):
    yy = 2.85 + i * 1.3
    text(s, M, yy, 5.3, 0.28, h, "head", size=13.5)
    text(s, M, yy + 0.36, 5.3, 0.8, b, "body_s", size=11.5)
tx, ty, tw, th = 6.75, 1.1, 7.2, 5.25
rect(s, tx, ty, tw, th, fill=WHITE, line="D6D6D0", line_w=1, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.05,
     name="tablet frame")
vis_w = SW - (tx + 0.2)
picture(s, "screen-discover.png", tx + 0.2, ty + 0.2, w=vis_w, h=vis_w * 873 / (1258 * 0.91),
        alt="Lecta Browse work 실제 화면")

# =====================================================================
# 06 편집기, 템플릿, 공유
# =====================================================================
s = new_slide()
chrome(s, "01 프로덕트 소개 / CURATION & EXPORT", 6)
lx, ly, lw_, lh = 6.0, 0.95, 6.6, 4.13
rect(s, lx, ly, lw_, lh, fill=FRAME, line="D6D6D0", line_w=1, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.03,
     name="laptop lid")
picture(s, "screen-editor.png", lx + 0.14, ly + 0.14, w=lw_ - 0.28, h=lh - 0.28, alt="Lecta 편집기 v5 화면")
rect(s, lx - 0.45, ly + lh, lw_ + 0.9, 0.13, fill="E0E0DA", shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.5,
     name="laptop base")
kick(s, M, 1.3, "EDITOR & EXPORT", w=4.8)
text(s, M, 1.65, 4.9, 1.2, ["표지 12종과 내지 4종,", "완성형 선집 편집"], "title_m")
text(s, M, 3.0, 4.8, 0.8,
     ["다른 이의 선집에서 마주하는 뜻밖의 발견", "편집기 v5, 선택 템플릿 지원 배치만 노출"],
     "body_s", size=12)
cols = [
    ("표지", "Search, Swatch, Contents, My cover 신설, 기존 표지 한글 기준 정비"),
    ("내지", "The Spread, The Edit, Afterimage + 신규 The Folio"),
    ("공유", "인스타 피드, 스토리, 블로그 비율 이미지, 표지 OG 링크, 카드 호버 영수증"),
]
widths = [3.6, 3.55, SW - 2 * M - 3.6 - 3.55 - 2 * 0.4]
line(s, M, 5.6, SW - M, 5.6, color=LINE)
xx = M
for (h, b), cw3 in zip(cols, widths):
    text(s, xx, 5.78, cw3, 0.28, h, "head_s", size=13)
    text(s, xx, 6.12, cw3, 0.7, b, "body_s", size=11)
    xx += cw3 + 0.4

# =====================================================================
# 07 추천 엔진 v2
# =====================================================================
s = new_slide()
chrome(s, "01 프로덕트 소개 / TASTE ENGINE V2", 7)
kick(s, M, 1.3, "EXPLAINABLE RECOMMENDATION", w=4.3)
text(s, M, 1.65, 4.3, 1.2, ["LLM 없는 추천 엔진,", "근거 문장 직접 인용"], "title_m")
text(s, M, 3.0, 4.0, 0.9, ["요청 경로 외부 LLM, API 키 미사용", "동일 입력, 동일 결과와 근거 보장"],
     "body", size=12.5)
text(s, 5.35, 1.3, 7.3, 0.3,
     "score = 0.28 S + 0.18 W + 0.14 C + 0.18 R + 0.08 G + 0.07 D + 0.07 N (+ 0.3 × 계보)",
     "head_s", size=12, color=FOREST)
sig = [("S", "맥락", 28, "태그 벡터 + 작품 텍스트 유사도 평균", False),
       ("W", "이유 단어", 18, "좋아한 이유 텍스트 기반 태그 일치", False),
       ("C", "주제", 14, "큐레이션 제목, 소개 분위기 일치", False),
       ("R", "이유 문장", 18, "다른 큐레이터 이유 문장 유사도 (신규)", True),
       ("G", "공유 장르", 8, "희소 장르 가중 매체별 장르 점수 (신규)", True),
       ("D", "다양성", 7, "추천 결과 중복 방지, 동일 창작자 감점", False),
       ("N", "확장", 7, "큐레이션 미포함 신규 매체 가산점", False)]
bx0, by0, rh, unit = 6.65, 1.85, 0.43, 2.2 / 28
for i, (k, n, v, d, new) in enumerate(sig):
    yy = by0 + i * rh
    text(s, 5.35, yy + 0.05, 0.25, 0.25, k, "body_s", size=11, color=FOREST, face=F_SEMI)
    text(s, 5.6, yy + 0.05, 1.05, 0.25, n, "body_s", size=11, color=INK)
    rect(s, bx0, yy + 0.08, v * unit, 0.2, fill=FOREST if new else PINE)
    text(s, bx0 + v * unit + 0.08, yy + 0.05, 0.5, 0.25, f"{v}%", "body_s", size=10.5, color=INK)
    text(s, 9.45, yy + 0.06, 3.2, 0.25, d, "cap", size=9.5, color=FOREST if new else BODY)
yb = by0 + 7 * rh + 0.25
line(s, 5.35, yb, 12.58, yb, color=LINE)
kick(s, 5.35, yb + 0.2, "LINEAGE / WIKIDATA", w=3.6, size=9.5, spacing=1.2)
text(s, 5.35, yb + 0.52, 3.55, 1.2,
     ["책 『Pachinko』 기준 시리즈 추천 시 각색작 1위", "원작, 각색, 파생작, 사운드트랙 연결"],
     "body_s", size=10.5)
kick(s, 9.15, yb + 0.2, "REASON ECHO", w=3.4, size=9.5, spacing=1.2)
text(s, 9.15, yb + 0.52, 3.45, 1.2,
     ["공개 노트 서버 내부 임베딩 및 센터링", "점수 발생 시 근거 두 문장과 출처 필수 인용"],
     "body_s", size=10.5)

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
chrome(s, "02 주제와의 연관성 / ARCHITECTURE", 9)
fx, fy, fw, fh = 5.55, 0.95, 7.05, 4.05
rect(s, fx, fy, fw, fh, fill=FRAME, name="architecture frame")
text(s, fx + 0.3, fy + 0.25, 4, 0.22, "ONE ENGINE, TWO SURFACES", "kicker", size=9.5, spacing=1.4)


def node(x, y, w, h, kicker, title, sub, dark=False):
    rect(s, x, y, w, h, fill=FOREST if dark else WHITE, line=None if dark else LINE, line_w=0.75)
    text(s, x + 0.16, y + 0.14, w - 0.3, 0.2, kicker, "cap", size=8.5, spacing=1.0,
         color=WASH if dark else FOREST)
    text(s, x + 0.16, y + 0.38, w - 0.3, 0.3, title, "head_s", size=12, color=WHITE if dark else INK)
    text(s, x + 0.16, y + 0.7, w - 0.3, h - 0.75, sub, "cap", size=9, ls=1.35, color=WASH if dark else BODY)


node(fx + 0.3, fy + 0.65, 2.1, 1.35, "SURFACE 01", "사람 (브라우저)", ["Next.js App Router", "웹 UI + REST API /api/*"])
node(fx + 0.3, fy + 2.3, 2.1, 1.35, "SURFACE 02", "AI 에이전트", ["MCP 서버, Streamable HTTP", "/mcp, /mcp/oauth"])
node(fx + 2.85, fy + 1.15, 2.25, 2.0, "SHARED CORE", "공용 서비스와 추천 엔진",
     ["src/lib/*", "recommend(), searchWorks(),", "createExhibition()", "Zod 스키마 공유"], dark=True)
node(fx + 5.5, fy + 1.4, 1.3, 1.5, "STORAGE", "PostgreSQL", ["Drizzle ORM"])
line(s, fx + 2.4, fy + 1.32, fx + 2.85, fy + 1.75, color=INK, w=1, arrow=True)
line(s, fx + 2.4, fy + 2.97, fx + 2.85, fy + 2.55, color=INK, w=1, arrow=True)
line(s, fx + 5.1, fy + 2.15, fx + 5.5, fy + 2.15, color=INK, w=1, arrow=True)
kick(s, M, 1.3, "CORE PRINCIPLE", w=4.4)
text(s, M, 1.65, 4.6, 1.2, ["하나의 엔진,", "사람과 AI의 두 입구"], "title_m")
text(s, M, 3.0, 4.5, 1.3,
     ["추천용 LLM, 사이트 내 챗봇 미포함", "탐색, 선집, 추천, 보관함, 신청", "웹과 MCP 동일 기능 개방"],
     "body", size=12.5)
text(s, 5.55, 5.3, 3.35, 0.25, "동일 코드, 동일 근거", "head_s", size=13)
text(s, 5.55, 5.64, 3.45, 1.2,
     ["웹 API와 MCP 동일 서비스 함수, 스키마 공유", "사람과 AI 결과 및 근거 100% 일치"],
     "body_s", size=10.5)
text(s, 9.25, 5.3, 3.35, 0.25, "양방향 취향 순환", "head_s", size=13)
text(s, 9.25, 5.64, 3.35, 1.2,
     ["Claude, ChatGPT, Cursor 한 번 연결", "대화 중 고른 작품 Lecta 자동 축적"],
     "body_s", size=10.5)

# =====================================================================
# 10 OT 7대 기준과 안전장치
# =====================================================================
s = new_slide()
chrome(s, "02 주제와의 연관성 / CHECKLIST & SAFETY", 10)
kick(s, M, 1.3, "SAFETY FIRST", w=4.0)
text(s, M, 1.65, 4.0, 1.2, ["화면 없는 실행,", "서버 강제 안전장치"], "title_m")
text(s, M, 3.0, 3.9, 0.3, "쓰기 기능 개방 전 불가 행위부터 차단", "body", size=12)
text(s, M, 3.65, 3.9, 0.28, "서버 강제 4대 안전장치", "head_s", size=13)
badge_rows(s, M, 4.05, 4.1, [
    ("1", "삭제, 공개 전환, 작품 제거 도구 미제공 (더하기 전용)"),
    ("2", "모든 쓰기 개인 인증 + 사람 승인 필수"),
    ("3", "AI 생성 선집 항상 비공개 초안 저장"),
    ("4", "버전 충돌 검사 + 외부 텍스트 인젝션 방어"),
], size=11, gap=0.14)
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
table(s, 4.95, 1.2, [2.55, 5.08], rows, size=10.5, row_h=0.68)

# =====================================================================
# 11 OAuth 연결
# =====================================================================
s = new_slide()
chrome(s, "02 주제와의 연관성 / OAUTH", 11)
kick(s, M, 1.3, "YOUR TASTE, READABLE BY THE AI YOU CHOOSE", w=4.5, size=9, spacing=0.6)
text(s, M, 1.65, 4.5, 1.2, ["키 복사 제거,", "OAuth 링크 원클릭 연결"], "title_s", size=23)
badge_rows(s, M, 3.0, 4.4, [
    ("Before", "개인 API 키 발급 후 수동 복사"),
    ("After", "OAuth 링크 1개 + 카카오 로그인"),
], size=12, gap=0.22)
px, py, pw = 5.35, 1.0, 2.6
ph = (pw - 0.22) * 1330 / 692 + 0.22
sx, sy, sw_, sh_ = phone(s, px, py, pw, ph)
picture(s, "screen-phone-mcp.png", sx, sy, w=sw_, h=sh_, alt="Lecta 홈 MCP 연결 안내 실제 화면")
scenes = [
    ("어디서든 내 취향 추천", "주말 영화 질문 시 보관함과 이유 근거 제시"),
    ("대화 중 즉시 보관함 저장", "\"보관함에 담아 줘\" 한마디로 바로 저장"),
    ("없는 작품 AI 검색 및 신청", "외부 API 자동 가져오기, 미존재 시 팀 요청"),
    ("대화로 선집 초안 생성", "테마 요청 → 사람 승인 → 비공개 초안 웹 편집"),
]
for i, (h, b) in enumerate(scenes):
    yy = 1.3 + i * 1.32
    text(s, 8.6, yy - 0.04, 0.6, 0.35, f"{i + 1:02d}", "title", size=17, color=FOREST, face=F_SEMI, ls=1.0)
    text(s, 9.25, yy, 3.4, 0.28, h, "head_s", size=12.5)
    text(s, 9.25, yy + 0.34, 3.4, 0.7, b, "body_s", size=10.5)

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
chrome(s, "03 개발 과정 / PIVOT & PROCESS", 13)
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
cw = (SW - 2 * M - 3 * g) / 4
line(s, M, 1.32, SW - M, 1.32, color=LINE, w=1)
for i, (d, h, b) in enumerate(phases):
    xx = M + i * (cw + g)
    rect(s, xx, 1.25, 0.14, 0.14, fill=FOREST if i == 0 else INK, shape=MSO_SHAPE.OVAL)
    text(s, xx, 1.58, cw, 0.22, d, "num", size=10.5)
    text(s, xx, 1.86, cw, 0.3, h, "head", size=13.5)
    text(s, xx, 2.24, cw - 0.05, 1.0, b, "body_s", size=10.5)
kick(s, M, 3.7, "HOW WE WORKED", w=4.2)
text(s, M, 4.05, 4.4, 1.2, ["문제 범위 축소,", "계약 우선 병렬 협업"], "title_s")
text(s, 5.55, 3.72, 3.3, 0.28, "데이터 계약 선행 (11/9)", "head_s", size=13)
text(s, 5.55, 4.08, 3.35, 1.4,
     ["작품 타입, Zod 스키마 PR 우선 머지", "백엔드, 화면, MCP, 디자인 4트랙 동시 진행"],
     "body_s", size=10.5)
text(s, 9.25, 3.72, 3.3, 0.28, "선택과 집중", "head_s", size=13)
badge_rows(s, 9.25, 4.08, 3.35, [
    ("Hold", "친구 취향 궁합, 공동 전시, 자유 캔버스, 제목 AI"),
    ("Ship", "폴더 보관함, 작품 신청 창구, 영수증 호버"),
], size=10.5, gap=0.16, bsize=9)
line(s, M, 6.0, SW - M, 6.0, color=LINE)
text(s, M, 6.14, SW - 2 * M, 0.3,
     "김예은(PM, 디자인, 편집기) / 배한준(백엔드, 추천, 인프라) / 홍순형(MCP, OAuth, 온보딩) / 서지안(추천, 보관함, UX)",
     "cap", size=10, color=BODY)

# =====================================================================
# 14 데이터와 추천 검증
# =====================================================================
s = new_slide()
chrome(s, "03 개발 과정 / DATA & TRUST", 14)
kick(s, M, 1.3, "CHALLENGE 01 & 02", w=5.0)
text(s, M, 1.65, 5.4, 1.2, ["약관 준수 데이터 구조,", "시나리오 검증 기반 추천 개선"], "title_s")
blocks = [
    ("영구 저장 vs 기한 캐시 분리", [("P", "카카오, TMDB 영구 저장 약관 충돌"),
                                ("S", "외부 ID와 사용자 글만 저장, 메타는 매일 갱신")]),
    ("자동 더미 300개 전량 폐기", [("P", "기계적 반복 제목으로 첫인상 저하"),
                               ("S", "직접 쓴 에디토리얼, 블로그 문체 30개 교체")]),
    ("블랙박스 추천 품질 검증", [("S", "소스코드 없이 5인 시나리오로 2라운드 테스트"),
                             ("R", "2라운드 \"조건부 즉시 연동 가능\" 판정")]),
]
yy = 2.85
for h, rows_ in blocks:
    text(s, M, yy, 5.2, 0.28, h, "head", size=13)
    yy = badge_rows(s, M, yy + 0.38, 5.2, rows_, size=11, gap=0.1) + 0.22
tx, ty, tw, th = 6.35, 0.95, 7.3, 5.7
rect(s, tx, ty, tw, th, fill=WHITE, line="D6D6D0", line_w=1, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.05,
     name="tablet frame")
rect(s, tx + 0.2, ty + 0.2, tw - 0.2, th - 0.4, fill=WHITE, line=LINE, line_w=0.5, name="tablet screen")
kick(s, tx + 0.5, ty + 0.5, "RECOMMENDATION QA", w=5, size=9.5, spacing=1.2)
text(s, tx + 0.5, ty + 0.8, 6, 0.35, "추천 품질 검증으로 고친 6건", "head", size=14)
c1, c2 = 3.05, 2.95
hy = ty + 1.35
badge(s, tx + 0.5, hy, "P", size=9)
text(s, tx + 0.86, hy + 0.01, 2.5, 0.25, "발견 문제", "head_s", size=10.5, color=INK)
badge(s, tx + 0.5 + c1 + 0.1, hy, "S", size=9)
text(s, tx + 0.86 + c1 + 0.1, hy + 0.01, 2.5, 0.25, "적용 해결", "head_s", size=10.5, color=INK)
line(s, tx + 0.5, hy + 0.36, tx + 0.5 + c1 + c2, hy + 0.36, color=INK, w=1)
rows = [
    ["책 시드 시리즈 추천 시 각색작 누락", "Wikidata 계보 가산점으로 1위 배치"],
    ["이유 문장 점수 높은데 인용 부재", "점수 > 0 시 해당 문장 쌍 필수 인용"],
    ["인용문이 내 메모처럼 오인", "\"편집팀이\", \"다른 큐레이터가\" 출처 표기"],
    ["스핀오프가 \"각색\"으로 오표기", "동일 매체 연결 \"파생작\"으로 분리"],
    ["무관한 후보로 추천 개수 채움", "신호 없는 후보 제외, 짧은 결과 허용"],
    ["\"기억\"와 등 한국어 조사 오류", "받침 규칙 기반 josa() 유틸 적용"],
]
table(s, tx + 0.5, hy + 0.38, [c1, c2], rows, size=10.5, row_h=0.6, header=False)

# =====================================================================
# 15 표지 자유도, 편집기 통일, 배포 병목
# =====================================================================
s = new_slide()
chrome(s, "03 개발 과정 / CRAFT & OPS", 15)
kick(s, M, 1.3, "CHALLENGE 03 & 04", w=5.0)
text(s, M, 1.65, 5.6, 1.2, ["표지 자유도와 한글 정비,", "표지 색 추출 배포 병목 해결"], "title_s")
text(s, M, 3.0, 5.4, 0.3, "표지 UX와 직접 사진 첨부", "head", size=14)
line(s, M, 3.4, M + 5.4, 3.4, color=INK, w=1)
badge_rows(s, M, 3.6, 5.4, [
    ("P", "영문 폰트 한글 누락, 폭 늘리기로 자간 붕괴, 고정 템플릿 제약"),
    ("S", "폭 늘리기 제거, 한글 글꼴 15종 적용, 2~120자 극단값 검수"),
    ("S", "사용자 표지 사진 첨부(My cover), 사진만 보이기 옵션 추가"),
    ("R", "사진 미첨부 시 Search, Swatch 표지로 안정적 폴백"),
], size=11.5, gap=0.2)
rx, rw = 6.85, SW - M - 6.85
text(s, rx, 1.3, rw, 0.3, "편집기와 카드 통일", "head", size=14)
line(s, rx, 1.7, rx + rw, 1.7, color=INK, w=1)
badge_rows(s, rx, 1.88, rw, [
    ("P", "템플릿별 지원 배치 불일치로 눌러도 반응 없는 버튼 발생"),
    ("S", "공용 코어(lecta-core) 통합, 선택 템플릿 지원 배치만 노출"),
    ("R", "홈, Curation, My rooms 전역 1:1 카드 및 영수증 호버 통일"),
], size=11, gap=0.14)
text(s, rx, 3.6, rw, 0.3, "표지 색 추출이 만든 배포 병목", "head", size=14)
line(s, rx, 4.0, rx + rw, 4.0, color=INK, w=1)
badge_rows(s, rx, 4.18, rw, [
    ("P", "표지 색 자동 추출 도입 후 운영 서버 미응답 서울시 이미지 400개에 배포마다 8초 타임아웃 반복 "
          "(54분 소요, PR마다 1시간 대기)"),
    ("S", "실패 표지 30일 스킵, 색 추출 밤 배치 분리, Docker 빌드 CI 이전"),
    ("R", "배포 58분 → 6분 (10배 단축), 디스크 89% → 44% (실측 차트: Appendix A2)"),
], size=11, gap=0.14)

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
chrome(s, "04 기능 시연 / TRY IT YOURSELF", 17)
steps = [
    ("홈 영수증 호버", "선집 인트로, 무드 목차, 카드 영수증"),
    ("외부 실시간 검색", "없는 작품 검색 후 + 즉시 저장"),
    ("표지, 내지 편집", "한 줄 이유, 표지 전환, 한글 안정성"),
    ("추천과 SNS 공유", "이유 인용 추천, 4:5 피드 이미지 저장"),
    ("Claude 취향 추천", "OAuth 연결, 내 기록 기반 영화 추천"),
    ("승인 후 웹 반영", "승인 → 작품 추가 → My rooms 새로고침"),
]
cw, g = 1.85, 0.146
text(s, M, 1.0, 4, 0.22, "사람 흐름", "cap", size=9.5, color=BODY)
text(s, M + 4 * (cw + g), 1.0, 3, 0.22, "Claude 흐름", "cap", size=9.5, color=FOREST)
line(s, M, 1.32, M + 4 * (cw + g) - g, 1.32, color=INK, w=1)
line(s, M + 4 * (cw + g), 1.32, SW - M, 1.32, color=FOREST, w=1.5)
for i, (h, b) in enumerate(steps):
    xx = M + i * (cw + g)
    text(s, xx, 1.5, cw, 0.22, f"STEP {i + 1:02d}", "num", size=10, color=FOREST if i >= 4 else MUTED)
    text(s, xx, 1.77, cw, 0.3, h, "head_s", size=12.5)
    text(s, xx, 2.1, cw - 0.05, 0.8, b, "body_s", size=10.5)
kick(s, M, 3.5, "AFTER THE TALK", w=4.2)
text(s, M, 3.85, 4.3, 1.2, ["발표 후", "직접 체험 안내"], "title_s")
text(s, M, 5.0, 4.1, 0.6, "어드민(/admin/requests, /agent-lab)은 Q&A 시 공개", "cap", size=10, color=BODY)
ax = 5.4
text(s, ax, 3.5, 2.4, 0.22, "COURSE A / 웹, 2분", "kicker", size=9.5, spacing=1.0)
text(s, ax, 3.78, 2.4, 0.3, "나만의 선집 만들기", "head", size=13.5)
text(s, ax, 4.12, 2.4, 0.22, SITE, "cap", size=8.5, color=FOREST)
picture(s, "qr-site.png", ax + 2.35, 3.45, w=1.0, alt="Lecta 웹 QR 코드")
text(s, ax, 4.6, 3.45, 1.7,
     ["1. 카카오 로그인 (닉네임, 프로필만)", "2. 작품 공 3개 이상 선택",
      "3. Browse work에서 담아 큐레이션 생성", "4. 표지, 내지 선택 후 SNS 이미지 저장",
      "5. 없는 작품은 우측 하단 버튼 신청"],
     "body_s", size=10.5, ls=1.55)
bx = 9.15
text(s, bx, 3.5, 3.4, 0.22, "COURSE B / CLAUDE MCP, 30초", "kicker", size=9.5, spacing=1.0)
text(s, bx, 3.78, 3.4, 0.3, "Claude에 Lecta 연결", "head", size=13.5)
text(s, bx, 4.12, 3.45, 0.22, MCP_OAUTH, "cap", size=8.5, color=FOREST)
text(s, bx, 4.6, 3.5, 1.9,
     ["1. 설정 → 커넥터 → 커스텀 커넥터 추가", "2. 이름 Lecta, 위 URL 입력 후 추가", "3. 연결 → 카카오 로그인 및 허용",
      "ChatGPT, Claude Code: My rooms 키 발급 후 /mcp 연결"],
     "body_s", size=10.5, ls=1.55)
text(s, bx, 6.3, 3.5, 0.3, "예시 질문: \"Lecta에서 내 취향 요약해 줘\"", "cap", size=10, color=INK)

# =====================================================================
# 18 마무리 (전면 포레스트 그린)
# =====================================================================
s = new_slide(FOREST)
picture(s, "logo-lecta-white.png", M, 0.55, h=0.32, alt="Lecta 로고")
kick(s, M, 1.2, "NEXT STEPS", w=5.8, color=WASH)
text(s, M, 1.52, 6.2, 1.0, ["마음에 남은 것들을 엮어", "사람과 AI가 함께 읽는 선집"],
     "title_s", size=20, color=WHITE)
text(s, M, 2.62, 6.3, 1.5,
     ["실제 큐레이션과 사용 로그 축적 기반 추천 알고리즘 정교화",
      "현재 DB 중심 추천에서 더 넓은 작품군과 외부 작품으로 추천 범위 확장",
      "등록 작품 메타데이터 검증 및 트랙, 공연, 전시 태그 보강",
      "다양한 AI 클라이언트 MCP 연동 확대 및 실사용자 피드백 반영"],
     "body_s", size=10.5, color=WASH, ls=1.6)
qx = SW - M - 1.35
kick(s, 7.45, 1.2, "TRY LECTA NOW", w=3.6, color=WASH)
text(s, 7.45, 1.52, 3.6, 0.22, "웹 서비스", "cap", size=9.5, color=WASH)
text(s, 7.45, 1.76, 3.6, 0.28, SITE, "head_s", size=11.5, color=WHITE)
text(s, 7.45, 2.2, 3.6, 0.22, "Claude MCP OAuth 커넥터", "cap", size=9.5, color=WASH)
text(s, 7.45, 2.44, 3.6, 0.28, MCP_OAUTH, "head_s", size=11.5, color=WHITE)
text(s, 7.45, 2.95, 3.6, 0.5, "세부 데이터, 인프라, MCP 명세: Appendix A1~A5", "cap", size=9.5, color=WASH)
rect(s, qx - 0.08, 1.2 - 0.08, 1.51, 1.51, fill=WHITE)
picture(s, "qr-site-forest.png", qx, 1.2, w=1.35, alt="Lecta 웹 QR 코드")
text(s, qx - 0.08, 2.72, 1.51, 0.22, "웹 접속 QR", "cap", size=9, color=WASH, align=PP_ALIGN.CENTER)
script(s, "thanks", 3.0, 3.75, 7.0)
text(s, M, SH - 0.55, 5, 0.25, "THE GLEANERS / 2026.12.19 / 질문과 피드백 환영", "cap", size=9.5, color=WASH)
text(s, SW - M - 1, SH - 0.55, 1, 0.25, "18", "cap", size=9, color=WASH, align=PP_ALIGN.RIGHT)


# =====================================================================
# Appendix
# =====================================================================
def appendix(no, title, page):
    s = new_slide()
    chrome(s, f"APPENDIX A{no}", page)
    kick(s, M, 1.0, f"APPENDIX A{no}", w=3)
    text(s, M, 1.3, 11.8, 0.5, title, "title_s", size=22)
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
        line(s, cx0, yy, right, yy, color=LINE, w=0.5)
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
table(s, M, 2.2, [1.35, 2.55, 3.75], rows, size=10.5, row_h=0.58)
text(s, M, 6.4, 7.7, 0.45,
     "11/10 조사 제약: 멜론, 왓챠피디아, 예매처 공개 API 없음 / Spotify 5명 제한 / 네이버 책 API 2026-07-31 종료 / 알라딘 종료",
     "cap", size=9.5, color=BODY)
stats = [("513 / 900", "곡, 공연, 전시 태그 보유", "기존 144개에서 개선, 공연 31개에서 300개"),
         ("579 / 964", "앨범 태그 보유", "기존 146개에서 개선"),
         ("46쌍", "중복 작품 병합, 전수 확인 오탐 0", "시드 \"Parasite\"와 TMDB \"기생충\" 같은 경우"),
         ("30건", "한국어 소개문 태그 오탐 전부 제거", "\"하루키 → 일상\" 같은 부분 일치 차단")]
for i, (big, cap1, cap2) in enumerate(stats):
    yy = 2.2 + i * 1.1
    text(s, 8.85, yy, 3.75, 0.5, big, "title", size=28, color=FOREST)
    text(s, 8.85, yy + 0.52, 3.75, 0.22, cap1, "head_s", size=11)
    text(s, 8.85, yy + 0.77, 3.75, 0.22, cap2, "cap", size=9.5)

# A2
s = appendix(2, "월 $9 크레딧 내에서 돌아가는 실서비스 운영 구조", 20)
text(s, M, 1.85, 11.8, 0.25, "Q&A 참고: 자동 배포, 일일 백업, 장애 알림과 40회 배포 실측",
     "cap", size=10.5, color=BODY)
infra = [
    ("01", "자동 배포 (CI/CD)",
     ["코드 머지 시 테스트 통과 후 서버 자동 반영", "보안 포트(SSH) 폐쇄, 시크릿 AWS 안전 보관"]),
    ("02", "매일 새벽 데이터 백업",
     ["매일 새벽 DB 백업 + 디스크 스냅샷 자동 저장", "실제 백업 데이터 복구 테스트 통과"]),
    ("03", "자동 장애 알림",
     ["5분마다 서비스 상태 자동 점검", "연속 실패 또는 야간 작업 누락 시 팀 메일 발송"]),
]
text(s, M, 2.42, 5.6, 0.28, "운영 구조 3요소", "head", size=14)
line(s, M, 2.82, M + 5.6, 2.82, color=INK, w=1)
for i, (n, h, b) in enumerate(infra):
    yy = 3.02 + i * 1.22
    text(s, M, yy, 0.6, 0.3, n, "title", size=15, color=FOREST, face=F_SEMI, ls=1.0)
    text(s, M + 0.6, yy, 5.0, 0.3, h, "head", size=13)
    text(s, M + 0.6, yy + 0.36, 5.0, 0.8, b, "body_s", size=11)
rx = 7.25
kick(s, rx, 2.42, "실제 배포 시간 40회 (GITHUB ACTIONS)", w=5.3, size=9.5, spacing=1.0)
deploy_chart(s, rx, SW - M, 3.2, 4.85)
text(s, rx, 5.35, 5.3, 0.28, "비용 판단", "head", size=13)
badge_rows(s, rx, 5.72, SW - M - rx, [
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
for gi, (gh, tools) in enumerate(groups):
    gx = M + gi * 4.0
    text(s, gx, 2.15, 3.8, 0.25, gh, "kicker", size=10, spacing=0.8, color=FOREST if gi == 2 else INK)
    line(s, gx, 2.48, gx + 3.75, 2.48, color=INK, w=1)
    for ti, (n, d) in enumerate(tools):
        yy = 2.62 + ti * 0.56
        text(s, gx, yy, 3.75, 0.22, n, "head_s", size=10.5, color=FOREST if gi == 2 else INK)
        text(s, gx, yy + 0.24, 3.75, 0.22, d, "cap", size=9.5, color=BODY)
text(s, M, 6.55, 11.8, 0.25,
     "모든 쓰기에 개인 인증과 approvedByHuman: true 필요 / 삭제, 공개 전환, 작품 제거, 좋아요 취소 도구 미제공 (출처: mcp/tools.ts)",
     "cap", size=9.5, color=BODY)

# A4
s = appendix(4, "학습 가중치, 매체별 장르 IDF, 임베딩 센터링 실측", 22)
cols3 = [M, M + 4.0, M + 8.0]
text(s, cols3[0], 2.15, 3.7, 0.25, "LEARNED WEIGHTS / weights:fit", "kicker", size=9.5, spacing=1.0)
text(s, cols3[0], 2.5, 1.8, 0.55, "0.836", "title", size=30, color=FOREST)
text(s, cols3[0], 3.1, 1.8, 0.22, "AUC, 합성 763표본", "cap", size=9.5)
text(s, cols3[0] + 1.9, 2.5, 1.8, 0.55, "0.387", "title", size=30, color=FOREST)
text(s, cols3[0] + 1.9, 3.1, 1.8, 0.22, "로그 손실, 기준선 0.508", "cap", size=9.5)
text(s, cols3[0], 3.6, 3.7, 2.6,
     ["노출, 클릭, 24시간 내 추가 로그로 로지스틱 회귀 학습", "실제 추가 30건 전까지 coldstart-v2 유지",
      "활성화 시에도 shrink=0.5로 기본 가중치와 혼합", "응답마다 modelVersion 기록"],
     "body_s", size=10.5)
text(s, cols3[1], 2.15, 3.7, 0.25, "GENRE IDF / 66개 매체별 장르", "kicker", size=9.5, spacing=1.0)
text(s, cols3[1], 2.5, 3.7, 1.5,
     ["후보 매체 안 IDF 가중 Jaccard", "흔한 장르(영화의 드라마)는 작게, 드문 장르(SF, 미스터리)는 크게"],
     "body_s", size=10.5)
text(s, cols3[1], 3.75, 3.7, 0.22, "영화와 책 사이 교차 비교 6장르", "head_s", size=11)
gx = cols3[1]
for gname in ("SF", "판타지", "미스터리", "로맨스", "역사", "클래식"):
    gw = 0.2 + 0.12 * len(gname)
    rect(s, gx, 4.1, gw, 0.3, fill=WASH, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.5)
    text(s, gx, 4.14, gw, 0.22, gname, "cap", size=9.5, color=FOREST, align=PP_ALIGN.CENTER)
    gx += gw + 0.06
text(s, cols3[2], 2.15, 3.7, 0.25, "EMBEDDING CENTERING / R 신호", "kicker", size=9.5, spacing=1.0)
text(s, cols3[2], 2.5, 3.7, 0.22, "multilingual-e5-small, 384차원, 서버 안 ONNX", "head_s", size=11)
vy = 3.0
text(s, cols3[2], vy, 1.2, 0.22, "원시 코사인", "cap", size=9.5, color=BODY)
rect(s, cols3[2] + 1.25, vy + 0.06, 2.4, 0.1, fill=LINE)
rect(s, cols3[2] + 1.25 + 2.4 * 0.80, vy + 0.02, 2.4 * 0.10, 0.18, fill=SAGE)
text(s, cols3[2] + 1.25, vy + 0.25, 2.4, 0.2, "0.85 근처 밀집, 문장 구분 불가", "cap", size=8.5)
vy = 3.65
text(s, cols3[2], vy, 1.2, 0.22, "센터링 후", "cap", size=9.5, color=BODY)
rect(s, cols3[2] + 1.25, vy + 0.06, 2.4, 0.1, fill=LINE)
rect(s, cols3[2] + 1.25 + 2.4 * 0.33, vy + 0.02, 2.4 * 0.17, 0.18, fill=FOREST)
text(s, cols3[2] + 1.25, vy + 0.25, 2.4, 0.2, "0.33~0.50 구간 점수 스케일", "cap", size=8.5)
text(s, cols3[2], 4.35, 3.7, 2.0,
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
table(s, M, 2.0, [1.55, 2.75, 3.1, 4.43], rows, size=9.5, row_h=0.44)

prs.save(OUT)
print("saved", OUT, len(prs.slides), "slides")
