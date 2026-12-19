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
    "title": (F_LIGHT, 30, INK, 1.22),
    "title_m": (F_LIGHT, 26, INK, 1.24),
    "title_s": (F_LIGHT, 23, INK, 1.25),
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
    text(s, 6.2, 0.47, SW - 0.62 - 6.2, 0.25, f"PART {no:02d}  /  {label_en}", "kicker", align=PP_ALIGN.RIGHT,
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
text(s, 0.62, 2.12, SW - 1.24, 0.5, "선집(選集), 취향의 원본", "title", align=PP_ALIGN.CENTER, size=24)
text(s, 2.6, 2.7, SW - 5.2, 0.7,
     ["좋아한 이유로 엮는 취향 선집,", "사람과 AI가 같은 엔진으로 읽고 쓰는 서비스"],
     "body", align=PP_ALIGN.CENTER, size=13)
aw = 5.7
ah = aw * 1180 / 1860
picture(s, "arch-01-cover.png", (SW - aw) / 2, SH - ah, w=aw, alt="Aftersun, Stoner, Pink Moon 표지")
script(s, "lecta", 4.35, 4.55, 3.6)
text(s, 1.05, 6.36, 2.8, 0.7, ["THE GLEANERS / 3조", "김예은, 배한준, 서지안, 홍순형"], "body_s",
     size=11, color=INK, ls=1.5)
text(s, SW - 1.05 - 2.6, 6.05, 2.6, 0.95, ["2026.12.19", "Aftersun 영화, Stoner 책,", "Pink Moon 앨범"], "body_s",
     size=11, color=INK, align=PP_ALIGN.RIGHT, ls=1.5)

# =====================================================================
# 02 문제 정의 (3단 여백형)
# =====================================================================
s = new_slide()
chrome(s, "OPENING", 2)
text(s, M, 1.45, 3.7, 0.25, "PROBLEM", "kicker", spacing=1.6)
text(s, M, 1.8, 3.9, 2.0, ["이어진 취향,", "흩어진 기록,", "나를 모르는 AI"], "title", size=29)
text(s, M, 4.15, 3.6, 0.35, [[("선집 ", {"face": F_MED, "size": 17, "color": INK}),
                               ("選集", {"face": F_LIGHT, "size": 17, "color": INK})]], "body")
text(s, M, 4.55, 3.6, 0.25, "명사  |  anthology; selected works", "cap", size=10.5)
px, py, pw = 5.42, 1.0, 2.5
ph = (pw - 0.22) * 1330 / 692 + 0.22
sx, sy, sw_, sh_ = phone(s, px, py, pw, ph)
picture(s, "screen-phone-home.png", sx, sy, w=sw_, h=sh_, alt="Lecta 모바일 홈 실제 화면")
script(s, "anthology", 4.55, 5.55, 4.3)
problems = [
    ("01", "흩어진 기록",
     ["영화는 왓챠피디아, 책은 독서 앱, 음악은 스트리밍 앱", "한 사람의 취향을 한눈에 볼 곳이 없음"]),
    ("02", "사라지는 이유",
     ["남는 건 별점과 시청 이력뿐", "왜 좋았는지는 금방 잊힘"]),
    ("03", "취향을 모르는 AI",
     ["AI는 내 실제 기록을 읽지 못함", "추천을 부탁할 때마다 취향을 처음부터 다시 설명"]),
]
for i, (n, h, b) in enumerate(problems):
    yy = 1.3 + i * 1.72
    text(s, 8.95, yy, 3.65, 0.22, n, "num")
    text(s, 8.95, yy + 0.28, 3.65, 0.3, h, "head", size=15)
    text(s, 8.95, yy + 0.68, 3.65, 0.9, b, "body_s", size=11.5)

# =====================================================================
# 03 섹션: 프로덕트 소개
# =====================================================================
section_cover(1, "PRODUCT", "프로덕트 소개",
              "차별점, 탐색, 편집과 공유, 추천 엔진",
              [(4, "블로그와 싸우지 않는 취향의 원본"), (5, "공으로 고르는 첫 취향"),
               (6, "누가 만들어도 잡지가 되는 표지"), (7, "LLM 없는 추천 엔진")],
              [("screen-discover.png", "작품 탐색"), ("screen-phone-home.png", "모바일 홈")], 3)

# =====================================================================
# 04 정체성 (좌측 블리드 필기체 + 표)
# =====================================================================
s = new_slide()
chrome(s, "01 프로덕트 소개  /  POSITIONING", 4)
text(s, M, 1.3, 4.0, 0.25, "IDENTITY", "kicker", spacing=1.6)
text(s, M, 1.62, 4.2, 1.2, ["블로그와 싸우지 않는", "취향의 원본"], "title", size=29)
text(s, M, 3.05, 3.95, 2.2,
     ["1차 UAT 지적: \"블로그와 무엇이 다른가\", \"아카이빙인지 SNS인지 모호\"",
      "11/9 결정: 팔로우, 댓글, 공동 전시 제거",
      "집중: 교차매체 아카이빙, 템플릿, 근거 있는 추천, 이미지와 MCP 내보내기"],
     "body", size=12.5, space_after=8)
script(s, "original", -0.3, 5.55, 4.4)
rows = [
    ["서비스", "중심 단위", "Lecta가 다른 점"],
    ["네이버 블로그, 브런치", "글", "작품이 1차 단위, 내 취향 전체가 한 화면에"],
    ["왓챠피디아, Letterboxd", "별점, 단일 또는 일부 매체", "별점 대신 좋아한 이유 문장, 여러 매체를 한 선집으로"],
    ["Are.na, Cosmos, Pinterest", "이미지, 링크 블록", "작품 메타데이터와 교차매체 추천, 템플릿으로 일정한 품질"],
    ["Qloo", "B2B 취향 API", "개인이 쓴 이유와 큐레이션 맥락을 본인 동의 하에 MCP로 연결"],
    ["Lecta", "작품, 이유, 선집", "교차매체 아카이빙, 템플릿 편집, 설명 가능한 추천, MCP 양방향 연결"],
]
table(s, 5.35, 1.35, [2.1, 1.75, 3.4], rows, size=11.5, row_h=0.82, highlight_last=True)
text(s, 5.35, 6.45, 7.2, 0.25, "블로그는 글을 쌓는 곳, Lecta는 취향을 쌓는 곳 (11/9 방향 회의)", "cap")

# =====================================================================
# 05 온보딩과 탐색 (우측 블리드 태블릿)
# =====================================================================
s = new_slide()
chrome(s, "01 프로덕트 소개  /  DISCOVER", 5)
text(s, M, 1.3, 5.0, 0.25, "ONBOARDING & BROWSE", "kicker", spacing=1.6)
text(s, M, 1.62, 5.4, 1.2, ["공으로 고르는 첫 취향,", "찾는 순간 불러오는 작품"], "title_m")
items = [
    ("공 떨어뜨리기 온보딩  /welcome",
     ["첫 가입 때 떨어지는 작품 공 중에서 선택", "고르는 즉시 취향 벡터와 첫 추천 생성"]),
    ("공식 API 실시간 검색  /discover",
     ["카탈로그에 없으면 매체별 공식 API에 동시 검색", "+를 누르는 순간 저장, 일부 소스가 실패해도 나머지 결과 표시"]),
    ("분위기 태그, 매체별 장르, 신청 창구",
     ["분위기 태그와 매체별 장르 필터", "그래도 없으면 신청 버튼, 운영진 답변은 My rooms로"]),
]
for i, (h, b) in enumerate(items):
    yy = 2.82 + i * 1.3
    text(s, M, yy, 5.0, 0.28, h, "head", size=13.5)
    text(s, M, yy + 0.34, 4.95, 0.9, b, "body_s", size=11.5)
# tablet
tx, ty, tw, th = 6.75, 1.1, 7.2, 5.25
rect(s, tx, ty, tw, th, fill=WHITE, line="D6D6D0", line_w=1, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.05,
     name="tablet frame")
vis_w = SW - (tx + 0.2)
picture(s, "screen-discover.png", tx + 0.2, ty + 0.2, w=vis_w, h=vis_w * 873 / (1258 * 0.91),
        alt="Lecta Browse work 실제 화면")
script(s, "discover", 5.8, 5.95, 3.5)

# =====================================================================
# 06 편집기, 템플릿, 공유 (우상단 노트북)
# =====================================================================
s = new_slide()
chrome(s, "01 프로덕트 소개  /  CURATION & EXPORT", 6)
lx, ly, lw_, lh = 6.0, 0.95, 6.6, 4.13
rect(s, lx, ly, lw_, lh, fill=FRAME, line="D6D6D0", line_w=1, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.03,
     name="laptop lid")
picture(s, "screen-editor.png", lx + 0.14, ly + 0.14, w=lw_ - 0.28, h=lh - 0.28, alt="Lecta 편집기 v5 화면")
rect(s, lx - 0.45, ly + lh, lw_ + 0.9, 0.13, fill="E0E0DA", shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.5,
     name="laptop base")
script(s, "curate", 0.95, 1.2, 3.6)
text(s, M, 3.3, 5.0, 0.25, "EDITOR & EXPORT", "kicker", spacing=1.6)
text(s, M, 3.62, 5.1, 1.2, ["누가 만들어도 잡지가 되는", "표지 12종과 내지 4종"], "title_m")
text(s, M, 4.95, 4.95, 1.0,
     ["편집기 v5, 고른 템플릿이 지원하는 배치만 노출"],
     "body_s", size=11.5)
cols = [
    ("표지", "Search, Swatch, Contents, My cover를 새로 만들고 기존 표지를 한글 1순위로 다시 정리"),
    ("내지", "The Spread, The Edit, Afterimage, 새로 만든 The Folio"),
    ("공유", "인스타 피드, 스토리, 블로그 비율에 맞춘 이미지와 표지가 뜨는 링크. 카드에 올리면 영수증 슬립"),
]
for i, (h, b) in enumerate(cols):
    xx = 6.0 + i * 2.25
    text(s, xx, 5.45, 2.05, 0.25, h, "head_s", size=12.5)
    text(s, xx, 5.78, 2.05, 1.2, b, "body_s", size=10.5)

# =====================================================================
# 07 추천 엔진 v2 (좌측 블리드 필기체 + 7신호 바)
# =====================================================================
s = new_slide()
chrome(s, "01 프로덕트 소개  /  TASTE ENGINE V2", 7)
text(s, M, 1.3, 4.0, 0.25, "EXPLAINABLE RECOMMENDATION", "kicker", spacing=1.6)
text(s, M, 1.62, 4.3, 1.2, ["LLM 없는 추천 엔진,", "점수가 곧 이유"], "title_m", size=27)
text(s, M, 2.95, 3.95, 2.4,
     ["요청 경로에 LLM, 외부 API 키 없음", "같은 입력에 항상 같은 결과"],
     "body", size=12.5, space_after=8)
script(s, "explain", -0.3, 5.6, 4.1)
text(s, 5.35, 1.3, 7.3, 0.3,
     "score = 0.28 S + 0.18 W + 0.14 C + 0.18 R + 0.08 G + 0.07 D + 0.07 N  (+ 0.3 × 계보 신뢰도)",
     "head_s", size=12, color=FOREST)
sig = [("S", "맥락", 28, "태그 벡터 코사인과 TF-IDF 코사인의 평균", False),
       ("W", "이유 단어", 18, "좋아한 이유에서 한영 동의어 사전으로 뽑은 태그 겹침", False),
       ("C", "주제", 14, "제목, 소개, 노트에서 뽑은 주제 태그 일치도", False),
       ("R", "이유 문장", 18, "multilingual-e5-small 임베딩, 센터링 후 인용", True),
       ("G", "공유 장르", 8, "후보 매체 안 IDF 가중 Jaccard", True),
       ("D", "다양성", 7, "Greedy MMR, 같은 창작자 감점", False),
       ("N", "확장", 7, "새 매체 가산점, 시드 창작자 반복 감점", False)]
bx0, by0, rh, unit = 6.55, 1.85, 0.43, 2.3 / 28
for i, (k, n, v, d, new) in enumerate(sig):
    yy = by0 + i * rh
    text(s, 5.35, yy + 0.05, 1.2, 0.25, [[(k + "  ", {"face": F_SEMI, "color": FOREST}), (n, {})]],
         "body_s", size=11, color=INK)
    rect(s, bx0, yy + 0.08, v * unit, 0.2, fill=FOREST if new else PINE)
    text(s, bx0 + v * unit + 0.08, yy + 0.05, 0.5, 0.25, f"{v}%", "body_s", size=10.5, color=INK)
    text(s, 9.45, yy + 0.06, 3.2, 0.25, d + ("  신규" if new else ""), "cap", size=9.5,
         color=BODY)
yb = by0 + 7 * rh + 0.25
line(s, 5.35, yb, 12.58, yb, color=LINE)
text(s, 5.35, yb + 0.2, 3.4, 0.25, "LINEAGE  /  WIKIDATA (CC0)", "kicker", size=9.5, spacing=1.2)
text(s, 5.35, yb + 0.5, 3.45, 1.2,
     ["책 『Pachinko』로 시리즈를 청하면 각색 시리즈가 1위", "원작, 각색, 파생작, 사운드트랙 연결"],
     "body_s", size=10.5)
text(s, 9.15, yb + 0.2, 3.4, 0.25, "REASON ECHO", "kicker", size=9.5, spacing=1.2)
text(s, 9.15, yb + 0.5, 3.45, 1.2,
     ["공개 노트만 서버 안 모델로 임베딩, 센터링", "점수가 있으면 두 문장과 작성자를 반드시 인용"],
     "body_s", size=10.5)

# =====================================================================
# 08 섹션: 주제와의 연관성
# =====================================================================
section_cover(2, "AGENT EXPERIENCE", "주제와의 연관성",
              "AI도 사용자로 쓰는 서비스",
              [(9, "하나의 엔진, 두 개의 입구"), (10, "위험한 일은 서버가 먼저 차단"),
               (11, "OAuth 링크 하나로 끝나는 연결")],
              [("screen-curations.png", "큐레이션 목록"), ("screen-phone-mcp.png", "MCP 연결 안내")], 8)

# =====================================================================
# 09 아키텍처 (우상단 다이어그램)
# =====================================================================
s = new_slide()
chrome(s, "02 주제와의 연관성  /  ARCHITECTURE", 9)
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
script(s, "shared", 1.0, 1.15, 3.3)
text(s, M, 3.35, 4.6, 0.25, "CORE PRINCIPLE", "kicker", spacing=1.6)
text(s, M, 3.67, 4.6, 1.2, ["하나의 엔진,", "두 개의 입구"], "title_m")
text(s, M, 5.0, 4.5, 1.9,
     ["추천용 LLM, 사이트 안 챗봇 없음", "탐색, 큐레이션, 추천, 보관함, 작품 신청을 웹과 MCP에 똑같이 개방"],
     "body_s", size=11.5)
text(s, 5.55, 5.3, 3.35, 0.25, "같은 함수, 같은 근거", "head_s")
text(s, 5.55, 5.62, 3.35, 1.2,
     ["웹 API와 같은 서비스 함수, 같은 Zod 검증기", "사람과 AI가 받는 결과와 근거가 동일"],
     "body_s", size=10.5)
text(s, 9.25, 5.3, 3.35, 0.25, "한 번 연결하면 따라다니는 취향", "head_s")
text(s, 9.25, 5.62, 3.35, 1.2,
     ["Claude, ChatGPT, Cursor 어디서든 한 번 연결", "대화 중 고른 작품이 다시 Lecta로"],
     "body_s", size=10.5)

# =====================================================================
# 10 OT 7대 기준과 안전장치 (좌측 블리드 필기체 + 표)
# =====================================================================
s = new_slide()
chrome(s, "02 주제와의 연관성  /  CHECKLIST & SAFETY", 10)
text(s, M, 1.3, 4.0, 0.25, "SAFETY FIRST", "kicker", spacing=1.6)
text(s, M, 1.62, 4.1, 1.7, ["화면 없이도 쓰는 서비스,", "위험한 일은", "서버가 먼저 차단"], "title_m")
text(s, M, 3.45, 3.85, 0.8,
     "AI가 할 수 있는 일보다 할 수 없는 일을 먼저 설계",
     "body_s", size=11.5)
text(s, M, 4.25, 3.9, 0.25, "서버에서 막는 4중 안전장치", "head_s")
text(s, M, 4.57, 3.9, 1.5,
     ["1  삭제, 공개 전환, 작품 제거 도구 없음 (더하기 전용)",
      "2  모든 쓰기에 인증 + approvedByHuman: true",
      "3  초안은 항상 비공개 DRAFT로 생성",
      "4  expectedVersion 충돌 검사, untrustedText 마킹"],
     "body_s", size=10.5, ls=1.6)
script(s, "safety", -0.3, 5.95, 3.4)
rows = [
    ["OT 체크리스트 질문", "Lecta의 구현"],
    ["1  화면 없이 쓸 수 있는가", "MCP 도구 18개로 전 과정 수행"],
    ["2  어떤 기능이 있는지 아는가", "tools/list에 역할과 제약 공개"],
    ["3  입력과 결과를 이해하는가", "웹과 같은 Zod 스키마, 근거까지 구조화된 응답"],
    ["4  실제 행동을 하는가", "쓰기 도구 6개, 초안부터 작품 신청까지"],
    ["5  결과와 상태를 확인하는가", "재조회 도구, 웹 My rooms 즉시 반영"],
    ["6  위험한 행동에 제약이 있는가", "더하기 전용, 사람 승인, 비공개 초안, 호출 제한"],
    ["7  실패를 알고 다시 하는가", "구조화 오류, 멱등성, 낙관적 잠금"],
]
table(s, 4.95, 1.2, [2.45, 5.18], rows, size=10.5, row_h=0.68)

# =====================================================================
# 11 OAuth와 4가지 장면 (3단 여백형)
# =====================================================================
s = new_slide()
chrome(s, "02 주제와의 연관성  /  OAUTH", 11)
text(s, M, 1.3, 3.6, 0.25, "ZERO FRICTION", "kicker", spacing=1.6)
text(s, M, 1.62, 3.9, 1.7, ["키 복사 대신", "OAuth 링크 하나로", "끝나는 연결"], "title_m")
text(s, M, 3.45, 3.6, 3.0,
     ["이전: 개인 키 복사, 비개발자에게는 벽", "지금: 링크 하나, 카카오 로그인으로 끝"],
     "body_s", size=11, space_after=8)
px, py, pw = 5.35, 1.0, 2.6
ph = (pw - 0.22) * 1330 / 692 + 0.22
sx, sy, sw_, sh_ = phone(s, px, py, pw, ph)
picture(s, "screen-phone-mcp.png", sx, sy, w=sw_, h=sh_, alt="Lecta 홈 MCP 연결 안내 실제 화면")
script(s, "oauth", 4.85, 5.6, 3.4)
scenes = [
    ("어디서나 따라오는 내 취향", "주말 영화를 물으면 get_my_taste, recommend_for_me로 내 기록을 근거로 답변"),
    ("대화하다 바로 담기", "\"내 보관함에 담아 줘\" 한마디로 save_to_library 저장"),
    ("없는 작품 찾아오기", "search_external_works, import_external_work로 가져오기, 외부에도 없으면 request_missing_work로 신청"),
    ("대화로 짓는 큐레이션 초안", "사람 승인 후 create_exhibition_draft, add_to_exhibition 실행, 웹 My rooms에서 이어 편집"),
]
for i, (h, b) in enumerate(scenes):
    yy = 1.3 + i * 1.32
    text(s, 8.85, yy, 0.4, 0.25, f"{i + 1:02d}", "num")
    text(s, 9.3, yy - 0.02, 3.3, 0.28, h, "head_s", size=12.5)
    text(s, 9.3, yy + 0.32, 3.3, 0.95, b, "body_s", size=10.5)

# =====================================================================
# 12 섹션: 개발 과정
# =====================================================================
section_cover(3, "DEVELOPMENT JOURNEY", "개발 과정",
              "피벗, 데이터와 신뢰, 한글 표지, 배포 속도",
              [(13, "좁힌 문제, 먼저 정한 계약"), (14, "약관에 맞춘 데이터"),
               (15, "한글 1순위 표지와 배포 속도")],
              [("screen-editor.png", "표지 편집기"), ("screen-phone-cover.png", "모바일 내지 표지")], 12)

# =====================================================================
# 13 피벗과 협업 (상단 타임라인 + 하단 2단)
# =====================================================================
s = new_slide()
chrome(s, "03 개발 과정  /  PIVOT & PROCESS", 13)
phases = [
    ("10/26 ~ 10/31", "Lecta 전면 피벗",
     "우리가 매일 겪는 취향 문제로 전환. 5일 만에 첫 MVP를 띄워 1차 UAT"),
    ("11/1 ~ 11/14", "정체성 재정립",
     "11/9 SNS 기능 제거. 실제 DB, 카카오 로그인, 외부 API, 온보딩, 새 편집기로 2차 UAT"),
    ("11/16 ~ 12/13", "품질과 AI 확장",
     "UAT 피드백 추적, 자동 더미 폐기, 태그 확충, MCP 도구 확장, 배포 시간 단축"),
    ("12/14 ~ 12/19", "엔진 v2와 완성",
     "추천 엔진 v2, 페르소나 UAT, OAuth 연동, 인프라 정비, 한글 표지와 SNS 공유"),
]
g = 0.3
cw = (SW - 2 * M - 3 * g) / 4
line(s, M, 1.32, SW - M, 1.32, color=LINE, w=1)
for i, (d, h, b) in enumerate(phases):
    xx = M + i * (cw + g)
    rect(s, xx, 1.25, 0.14, 0.14, fill=FOREST if i == 0 else INK, shape=MSO_SHAPE.OVAL)
    text(s, xx, 1.58, cw, 0.22, d, "num", size=10.5)
    text(s, xx, 1.86, cw, 0.3, h, "head", size=13.5)
    text(s, xx, 2.22, cw - 0.1, 1.0, b, "body_s", size=10.5)
text(s, M, 3.65, 4.2, 0.25, "HOW WE WORKED", "kicker", spacing=1.6)
text(s, M, 3.97, 4.4, 1.5, ["좁힌 문제, 먼저 정한 계약,", "나란히 만든 네 사람"], "title_s")
text(s, 5.55, 3.7, 3.3, 0.28, "계약 먼저, 4인 병렬 개발 (11/9)", "head_s")
text(s, 5.55, 4.05, 3.3, 1.9,
     ["결정, 계약, 병렬 개발, 연결, 리허설 순서", "타입과 Zod 스키마 PR부터 머지", "백엔드, 화면, MCP 도구, 디자인 시안을 동시에 진행"],
     "body_s", size=10.5)
text(s, 9.25, 3.7, 3.3, 0.28, "의도적인 덜어내기", "head_s")
text(s, 9.25, 4.05, 3.3, 1.9,
     ["보류: 취향 궁합, 공동 전시, 자유 캔버스, 제목 추천 AI", "완성: 폴더 보관함, 작품 신청 창구, 영수증 호버"],
     "body_s", size=10.5)
line(s, 5.55, 6.0, SW - M, 6.0, color=LINE)
text(s, 5.55, 6.12, 7.05, 0.5,
     [[("김예은 PM, 디자인 / 배한준 백엔드, 추천, 인프라 / 홍순형 MCP, OAuth / 서지안 추천, 큐레이션 UX", {})]],
     "cap", size=9.5, color=BODY)

# =====================================================================
# 14 데이터 약관, 더미 폐기, 페르소나 UAT (우측 블리드 태블릿)
# =====================================================================
s = new_slide()
chrome(s, "03 개발 과정  /  DATA & TRUST", 14)
text(s, M, 1.3, 5.0, 0.25, "CHALLENGE 01 & 02", "kicker", spacing=1.6)
text(s, M, 1.62, 5.3, 1.2, ["약관에 맞춘 데이터,", "점수와 설명이 맞는 추천"], "title_m")
blocks = [
    ("영구 저장과 기한 캐시 분리",
     ["\"담는 순간 영구 저장\"이 카카오, TMDB 약관과 충돌", "영구 저장은 외부 ID와 사용자 글만, 메타데이터는 기한 캐시로 매일 갱신"]),
    ("자동 더미 큐레이션 폐기",
     ["반복 제목 더미가 첫인상을 해쳐 전량 삭제", "직접 쓴 에디토리얼, 블로그 페르소나 큐레이션으로 교체"]),
    ("소스코드 없이 페르소나 UAT",
     ["가상 사용자들이 REST와 MCP만으로 검증", "에이전트 개발자 페르소나 판정: \"조건부로 지금 붙일 수 있다\""]),
]
for i, (h, b) in enumerate(blocks):
    yy = 2.8 + i * 1.27
    text(s, M, yy, 4.9, 0.28, h, "head", size=13)
    text(s, M, yy + 0.33, 4.85, 0.85, b, "body_s", size=11)
tx, ty, tw, th = 6.35, 0.95, 7.3, 5.7
rect(s, tx, ty, tw, th, fill=WHITE, line="D6D6D0", line_w=1, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.05,
     name="tablet frame")
rect(s, tx + 0.2, ty + 0.2, tw - 0.2, th - 0.4, fill=WHITE, line=LINE, line_w=0.5, name="tablet screen")
text(s, tx + 0.5, ty + 0.5, 5, 0.22, "PERSONA UAT", "kicker", size=9.5, spacing=1.2)
text(s, tx + 0.5, ty + 0.78, 6, 0.35, "페르소나가 짚은 문제와 고친 내용", "head", size=14)
rows = [
    ["현장 지적", "고친 내용"],
    ["책 시드로 시리즈를 청했는데 각색 시리즈가 안 나온다", "Wikidata 계보 가산점으로 1위 배치"],
    ["이유 문장 점수는 높은데 인용이 없다", "점수가 0보다 크면 그 문장 쌍을 반드시 인용"],
    ["인용문이 내 메모처럼 보인다", "\"편집팀이\", \"다른 큐레이터가\"로 작성자 표시"],
    ["스핀오프가 \"각색\"으로 표기된다", "같은 매체 연결은 \"파생작\"으로 구분"],
    ["무관한 후보가 개수만 채운다", "신호 없는 후보는 제외, 결과가 요청 수보다 짧을 수 있음"],
    ["\"기억\"와 같은 조사 오류", "받침 규칙으로 고르는 josa() 유틸"],
]
table(s, tx + 0.5, ty + 1.3, [3.05, 2.95], rows, size=10.5, row_h=0.56)
script(s, "trust", 4.95, 6.2, 2.3)

# =====================================================================
# 15 한글 표지와 배포 58분 → 6분 (좌측 블리드 필기체 + 막대 차트)
# =====================================================================
s = new_slide()
chrome(s, "03 개발 과정  /  CRAFT & OPS", 15)
text(s, M, 1.3, 4.0, 0.25, "CHALLENGE 03 & 04", "kicker", spacing=1.6)
text(s, M, 1.62, 4.3, 1.7, ["한글 1순위 표지,", "58분에서 6분으로", "줄인 배포"], "title_s")
text(s, M, 3.4, 4.05, 0.28, "영문 기준 디자인에서 한글 1순위로", "head_s")
text(s, M, 3.73, 4.0, 2.2,
     ["문제: 영문 폰트에 없는 한글, 무너지는 자간", "해결: 폭 대신 크기, 줄바꿈, 그리드로 채우기"],
     "body_s", size=10.5)
script(s, "craft", -0.3, 5.95, 3.0)
# chart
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
text(s, 5.35, 1.25, 7.25, 0.25, "실제 배포 시간 기록  (GITHUB ACTIONS)", "kicker", size=9.5,
     spacing=1.2)
cx0, cbase, cmaxh, vmax = 5.85, 4.55, 2.75, 75
cw_total = 12.58 - cx0
slots = 41  # 40개 + 기준선 자리 1
pitch = cw_total / slots
bw = pitch * 0.62
for v in (15, 30, 45, 60):
    yy = cbase - v / vmax * cmaxh
    line(s, cx0, yy, 12.58, yy, color=LINE, w=0.5)
    text(s, 5.35, yy - 0.09, 0.45, 0.2, f"{v}분", "cap", size=8.5, align=PP_ALIGN.RIGHT)
line(s, cx0, cbase, 12.58, cbase, color=INK, w=0.75)
idx = 0
first_x = {}
for seq, color in ((before, SAGE), (None, None), (after, FOREST)):
    if seq is None:
        cut_x = cx0 + idx * pitch + pitch / 2
        line(s, cut_x, cbase - cmaxh - 0.05, cut_x, cbase, color=FOREST, w=1, dash=True)
        idx += 1
        continue
    for d, m in seq:
        hh = m / vmax * cmaxh
        x = cx0 + idx * pitch + (pitch - bw) / 2
        r = rect(s, x, cbase - hh, bw, hh, fill=color)
        r.name = f"deploy {d} {m}분"
        first_x.setdefault(d, x)
        idx += 1
text(s, cx0, cbase - cmaxh - 0.28, 2.0, 0.22, [[("개선 전", {"face": F_SEMI, "color": INK})]],
     "cap", size=10)
text(s, cut_x + 0.08, cbase - cmaxh - 0.28, 2.2, 0.22, "색 추출 분리", "cap", size=9.5, color=FOREST)
text(s, 10.3, cbase - 12 / vmax * cmaxh - 0.62, 2.28, 0.3,
     [[("개선 후", {"face": F_SEMI, "color": FOREST, "size": 13})]], "cap", size=10,
     align=PP_ALIGN.RIGHT)
for d in ("12/05", "12/11", "12/16", "12/18"):
    text(s, first_x[d] - 0.05, cbase + 0.07, 0.6, 0.2, d, "cap", size=8.5)
line(s, 5.35, 5.08, 12.58, 5.08, color=LINE)
text(s, 5.35, 5.25, 3.45, 0.26, "원인: 표지 색 추출", "head_s", size=12)
text(s, 5.35, 5.57, 3.45, 1.2,
     ["운영 서버에서만 응답 없는 외부 이미지", "배포마다 타임아웃 반복, 배포 시간 대부분 차지"],
     "body_s", size=10.5)
text(s, 9.15, 5.25, 3.45, 0.26, "해결: 밤 배치로 분리", "head_s", size=12)
text(s, 9.15, 5.57, 3.45, 1.2,
     ["읽지 못한 표지는 건너뛰고 색 추출은 밤 배치로", "Docker 빌드는 CI로 이전, 서버 디스크 여유 확보"],
     "body_s", size=10.5)

# =====================================================================
# 16 섹션: 기능 시연
# =====================================================================
section_cover(4, "LIVE DEMONSTRATION", "기능 시연",
              "사람이 만들고, Claude가 이어 담는 선집",
              [(17, "발표 뒤 바로 해 보는 Lecta"), (18, "다음 단계")],
              [("png/2abdf1fca3.png", "Aftersun"), ("png/5e09a3bfd6.png", "Stoner"), ("png/b38fe3e709.png", "Never Let Me Go")], 16)

# =====================================================================
# 17 시연 흐름과 체험 코스 (상단 스트립 + 하단 2단)
# =====================================================================
s = new_slide()
chrome(s, "04 기능 시연  /  TRY IT YOURSELF", 17)
steps = [
    ("홈 영수증 호버", "선집 인트로, 무드 목차, 카드에 올리면 내려오는 영수증"),
    ("외부 실시간 검색", "카탈로그에 없는 작품을 검색하고 +로 바로 담기"),
    ("표지, 내지 편집", "한 줄 이유 입력, Search, Swatch, Contents 표지 전환"),
    ("추천과 SNS 공유", "이유 문장 인용과 계보 근거, 4:5와 9:16 이미지"),
    ("Claude 연결", "OAuth 커넥터로 get_my_taste, recommend_for_me 호출"),
    ("승인 후 방 반영", "승인, add_to_exhibition, 웹 My rooms 새로고침"),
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
    text(s, xx, 2.1, cw - 0.08, 0.8, b, "body_s", size=10)
text(s, M, 3.45, 4.2, 0.25, "AFTER THE TALK", "kicker", spacing=1.6)
text(s, M, 3.77, 4.3, 1.2, ["발표 뒤", "바로 해 보는 Lecta"], "title_s")
text(s, M, 4.95, 4.1, 0.6, "어드민 화면(/admin/requests, /agent-lab)은 질의응답 때 요청 시 공개",
     "cap", size=9.5, color=BODY)
script(s, "try it", 0.95, 5.35, 2.4)
ax = 5.4
text(s, ax, 3.5, 2.4, 0.22, "COURSE A  /  웹, 2분", "kicker", size=9.5, spacing=1.0)
text(s, ax, 3.78, 2.4, 0.3, "나만의 선집 만들기", "head", size=13.5)
text(s, ax, 4.12, 2.4, 0.22, SITE, "cap", size=8.5, color=FOREST)
picture(s, "qr-site.png", ax + 2.35, 3.45, w=1.0, alt="Lecta 웹 QR 코드")
text(s, ax, 4.6, 3.4, 1.6,
     ["1  카카오 로그인, 닉네임과 프로필만", "2  떨어지는 공에서 작품 3개 이상 고르기",
      "3  Browse work에서 담아 큐레이션 1개 만들기", "4  표지와 내지 바꾸고 SNS 이미지 저장",
      "5  없는 작품은 우측 하단 신청 버튼"],
     "body_s", size=10, ls=1.55)
bx = 9.15
text(s, bx, 3.5, 3.4, 0.22, "COURSE B  /  CLAUDE MCP, 30초", "kicker", size=9.5, spacing=1.0)
text(s, bx, 3.78, 3.4, 0.3, "내 Claude에 Lecta 연결하기", "head", size=13.5)
text(s, bx, 4.12, 3.45, 0.22, MCP_OAUTH, "cap", size=8.5, color=FOREST)
text(s, bx, 4.6, 3.45, 1.6,
     ["1  설정, 커넥터, 커스텀 커넥터 추가", "2  이름 Lecta, 위 URL 입력 후 추가", "3  연결, 카카오 로그인, 권한 허용",
      "ChatGPT, Claude Code는 My rooms에서 개인 키를 받아 /mcp에 Bearer로 연결"],
     "body_s", size=10, ls=1.55)
text(s, bx, 6.15, 3.45, 0.5, "\"Lecta에서 내 취향 요약해 줘\"", "cap", size=9.5, color=INK)

# =====================================================================
# 18 마무리 thanks (전면 포레스트 그린)
# =====================================================================
s = new_slide(FOREST)
picture(s, "logo-lecta-white.png", M, 0.55, h=0.32, alt="Lecta 로고")
text(s, M, 1.2, 5.8, 0.22, "NEXT STEPS", "kicker", color=WASH, spacing=1.6)
text(s, M, 1.5, 6.0, 1.0, ["흩어진 취향을 한 권의 선집으로,", "사람과 AI가 함께 읽는 공간으로"],
     "title_s", size=19, color=WHITE)
text(s, M, 2.6, 5.9, 1.4,
     ["실제 사용 로그가 쌓이면 학습 가중치 활성화", "한국어 제목 기반 Wikidata 계보 매칭 확장",
      "Claude 책 장르 분류기 운영 배치 연결", "앨범 안 트랙 선택 UI와 첫 큐레이션 가이드"],
     "body_s", size=11, color=WASH, ls=1.65)
qx = SW - M - 1.35
text(s, 7.3, 1.2, 4.0, 0.22, "TRY LECTA NOW", "kicker", color=WASH, spacing=1.6)
text(s, 7.3, 1.52, 4.1, 0.22, "웹 서비스", "cap", size=9.5, color=WASH)
text(s, 7.3, 1.76, 4.1, 0.28, SITE, "head_s", size=12, color=WHITE)
text(s, 7.3, 2.2, 4.1, 0.22, "Claude MCP OAuth 커넥터", "cap", size=9.5, color=WASH)
text(s, 7.3, 2.44, 4.1, 0.28, MCP_OAUTH, "head_s", size=12, color=WHITE)
text(s, 7.3, 2.95, 3.9, 0.5, "세부 데이터, 인프라, MCP 도구 명세: Appendix A1~A5", "cap", size=9.5,
     color=WASH)
rect(s, qx - 0.08, 1.2 - 0.08, 1.51, 1.51, fill=WHITE)
picture(s, "qr-site-forest.png", qx, 1.2, w=1.35, alt="Lecta 웹 QR 코드")
text(s, qx - 0.08, 2.72, 1.51, 0.22, "웹 접속 QR", "cap", size=9, color=WASH, align=PP_ALIGN.CENTER)
script(s, "thanks", 2.2, 3.85, 8.6)
text(s, M, SH - 0.55, 5, 0.25, "THE GLEANERS / 2026.12.19   질문과 피드백 환영", "cap", size=9.5,
     color=WASH)
text(s, SW - M - 1, SH - 0.55, 1, 0.25, "18", "cap", size=9, color=WASH, align=PP_ALIGN.RIGHT)


# =====================================================================
# Appendix
# =====================================================================
def appendix(no, title, page):
    s = new_slide()
    chrome(s, f"APPENDIX  A{no}", page)
    text(s, M, 1.0, 3, 0.25, f"APPENDIX A{no}", "kicker", spacing=1.6)
    text(s, M, 1.3, 11.8, 0.5, title, "title_s", size=22)
    return s


# A1
s = appendix(1, "공식 API와 CC0 소스로만 채운 7매체 카탈로그와 품질 수치", 19)
rows = [
    ["매체", "공식 소스", "약관 대응과 갱신"],
    ["영화, 시리즈", "TMDB", "로고와 고지문 표기, 기한 캐시 90일, 줄거리는 임베딩과 외부 AI에 보내지 않음"],
    ["책", "카카오 책 검색", "기한 캐시 1일, 매일 03:00 갱신"],
    ["앨범, 곡", "MusicBrainz, Cover Art Archive, ListenBrainz", "CC0 소스, ListenBrainz 인기곡 300곡 적재"],
    ["공연", "KOPIS", "예매 순위 7개 장르 300개 적재"],
    ["전시", "서울시 문화행사", "포스터는 복제하지 않고 공식 URL, 출처, 원 페이지 링크로 표시"],
    ["작품 계보", "Wikidata (CC0)", "원작/각색 P144, 파생작 P4969, 사운드트랙 P406"],
]
table(s, M, 2.2, [1.35, 2.55, 3.65], rows, size=10.5, row_h=0.58)
text(s, M, 6.4, 7.5, 0.45,
     "11/10 조사에서 확인한 제약: 멜론, 왓챠피디아, 예매처는 공개 API 없음, Spotify 개발 모드 5명 제한, 네이버 책 API 2026-07-31 종료, 알라딘 종료.",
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
s = appendix(2, "사람이 지켜보지 않아도 돌아가는 배포, 백업, 감시", 20)
text(s, M, 1.85, 11.8, 0.25, "15장 배포 시간 단축의 바탕, 발표 뒤 체험할 서비스도 이 구조 위에서 동작",
     "cap", size=10.5, color=BODY)
infra = [
    ("배포는 머지하면 자동으로",
     ["서버 설정을 코드(Terraform)로 관리", "머지하면 GitHub Actions가 이미지를 만들어 서버에 배포", "SSH 포트 폐쇄, 비밀값은 AWS Parameter Store로"]),
    ("데이터는 매일 새벽 백업",
     ["매일 새벽 DB 백업과 디스크 스냅샷", "백업에서 실제로 복구하는 훈련 통과"]),
    ("장애는 메일로 먼저 알림",
     ["몇 분마다 서비스 상태 확인, 연속 실패 시 팀 메일 알림", "밤사이 작업 완료 여부도 매일 확인"]),
]
for i, (h, b) in enumerate(infra):
    yy = 2.45 + i * 1.4
    text(s, M, yy, 6.5, 0.28, h, "head", size=13)
    text(s, M, yy + 0.36, 6.5, 0.9, b, "body_s", size=11)
text(s, 7.95, 2.45, 4.6, 0.25, "월 인프라 비용", "kicker", spacing=1.2)
bwid = 4.6
text(s, 7.95, 2.85, 2.5, 0.25, "지금", "body_s", size=10.5, color=INK)
rect(s, 7.95, 3.15, bwid * 9 / 30, 0.32, fill=FOREST)
text(s, 7.95 + bwid * 9 / 30 + 0.1, 3.17, 1.5, 0.28, "약 $9", "head_s", size=12, color=FOREST)
text(s, 7.95, 3.65, 3.5, 0.25, "DB 서버를 따로 떼었다면", "body_s", size=10.5, color=INK)
rect(s, 7.95, 3.95, bwid * 9 / 30, 0.32, fill=SAGE)
rect(s, 7.95 + bwid * 9 / 30, 3.95, bwid * 21 / 30, 0.32, fill=WASH, line=SAGE, line_w=0.5)
text(s, 7.95 + bwid * 9 / 30 + 0.1, 3.98, 3.1, 0.28, "약 $30", "head_s", size=11, color=PINE)
text(s, 7.95, 4.6, 4.6, 0.28, "DB 서버 분리는 의도적으로 보류", "head", size=13)
text(s, 7.95, 4.97, 4.6, 1.6,
     ["별도 DB 서버(RDS)를 쓰면 월 약 30달러, 크레딧 4개월 만에 소진", "대신 매일 백업과 복구 훈련으로 데이터 보호"],
     "body_s", size=11)

# A3
s = appendix(3, "에이전트가 쓰는 MCP 도구 18개: 읽기 12, 쓰기 6", 21)
groups = [
    ("탐색, 작품, 계보  /  읽기 7", [
        ("search_works", "카탈로그 작품 검색, 다른 도구에 넘길 실제 ID 반환"),
        ("find_related_works", "시드 작품이나 전시 기준 관련 작품 추천"),
        ("get_work_lineage", "원작, 각색, 파생작, 사운드트랙 연결 읽기"),
        ("get_exhibition", "전시 하나의 작품 순서와 큐레이터 노트"),
        ("recommend_for_exhibition", "전시에 맞는 작품 추천, 점수 내역과 근거"),
        ("search_curations", "공개 큐레이션 키워드 검색"),
        ("search_external_works", "TMDB, 카카오 책, MusicBrainz, KOPIS, 서울시 검색")]),
    ("내 취향, 내 기록  /  인증 읽기 5", [
        ("get_my_taste", "취향의 근거 작품, 강한 분위기 태그와 매체"),
        ("recommend_for_me", "내 취향 기준 작품과 큐레이션 추천"),
        ("get_my_library", "좋아요한 작품, 큐레이션과 보관함"),
        ("list_my_exhibitions", "내가 만든 큐레이션, 초안 포함 최신순"),
        ("list_my_work_requests", "작품 신청 내역과 팀 답변")]),
    ("행동  /  인증 + 사람 승인 쓰기 6", [
        ("create_exhibition_draft", "작품 2~8개로 비공개 초안, requestId 멱등"),
        ("import_external_work", "외부 검색 결과를 카탈로그에 추가"),
        ("save_to_library", "좋아요 또는 보관함 저장"),
        ("add_to_exhibition", "내 큐레이션 끝에 작품과 이유 한 줄 추가"),
        ("update_exhibition", "제목, 소개, 순서, 이유 수정, expectedVersion"),
        ("request_missing_work", "어디에도 없는 작품을 팀에 신청")]),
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
     "모든 쓰기에 개인 인증과 approvedByHuman: true 필요, 삭제, 공개 전환, 작품 제거, 좋아요 취소 도구는 미제공 (출처: mcp/tools.ts)",
     "cap", size=9.5, color=BODY)

# A4
s = appendix(4, "안전장치를 둔 학습 가중치, 실측으로 고른 장르와 문장 신호", 22)
cols3 = [M, M + 4.0, M + 8.0]
text(s, cols3[0], 2.15, 3.7, 0.25, "LEARNED WEIGHTS  /  weights:fit", "kicker", size=9.5, spacing=1.0)
text(s, cols3[0], 2.5, 1.8, 0.55, "0.836", "title", size=30, color=FOREST)
text(s, cols3[0], 3.1, 1.8, 0.22, "AUC, 합성 763표본", "cap", size=9.5)
text(s, cols3[0] + 1.9, 2.5, 1.8, 0.55, "0.387", "title", size=30, color=FOREST)
text(s, cols3[0] + 1.9, 3.1, 1.8, 0.22, "로그 손실, 기준선 0.508", "cap", size=9.5)
text(s, cols3[0], 3.6, 3.7, 2.6,
     ["노출, 클릭, 24시간 내 추가 로그로 로지스틱 회귀 학습", "실제 추가 30건 전까지는 coldstart-v2 유지", "켤 때도 shrink=0.5로 기본 가중치와 혼합", "응답마다 modelVersion 기록"],
     "body_s", size=10.5)
text(s, cols3[1], 2.15, 3.7, 0.25, "GENRE IDF  /  66개 매체별 장르", "kicker", size=9.5, spacing=1.0)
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
text(s, cols3[2], 2.15, 3.7, 0.25, "EMBEDDING CENTERING  /  R 신호", "kicker", size=9.5, spacing=1.0)
text(s, cols3[2], 2.5, 3.7, 0.22, "multilingual-e5-small, 384차원, 서버 안 ONNX", "head_s", size=11)
# centering visual
vy = 3.0
text(s, cols3[2], vy, 1.2, 0.22, "원시 코사인", "cap", size=9.5, color=BODY)
rect(s, cols3[2] + 1.25, vy + 0.06, 2.4, 0.1, fill=LINE)
rect(s, cols3[2] + 1.25 + 2.4 * 0.80, vy + 0.02, 2.4 * 0.10, 0.18, fill=SAGE)
text(s, cols3[2] + 1.25, vy + 0.25, 2.4, 0.2, "0.85 근처에 몰려 문장 구분이 안 됨", "cap", size=8.5)
vy = 3.65
text(s, cols3[2], vy, 1.2, 0.22, "센터링 후", "cap", size=9.5, color=BODY)
rect(s, cols3[2] + 1.25, vy + 0.06, 2.4, 0.1, fill=LINE)
rect(s, cols3[2] + 1.25 + 2.4 * 0.33, vy + 0.02, 2.4 * 0.17, 0.18, fill=FOREST)
text(s, cols3[2] + 1.25, vy + 0.25, 2.4, 0.2, "0.33~0.50 구간을 점수로 스케일", "cap", size=8.5)
text(s, cols3[2], 4.35, 3.7, 2.0,
     ["편집 노트 131문장으로 실측", "평균 벡터를 뺀 뒤 가장 가까운 문장 쌍의 코사인 사용", "0.33 아래는 0점, 점수가 있으면 두 문장과 작성자 인용", "비공개, 초안 노트는 임베딩 제외"],
     "body_s", size=10.5)

# A5
s = appendix(5, "1차 UAT에서 최종 발표까지의 지표 변화", 23)
rows = [
    ["지표", "10/31  1차 UAT", "11/14  2차 UAT", "12/19  최종 데모데이"],
    ["데이터베이스", "로컬 SQLite, 단일 데모 유저", "PostgreSQL + Drizzle + 카카오 로그인", "PostgreSQL + 일일 S3 백업, EBS 스냅샷, 복구 훈련 통과"],
    ["작품 데이터", "시드 46개에서 132개, 위키백과 이미지", "공식 API 5종, 담는 순간 저장", "API 5종 + 일일 갱신, 중복 46쌍 병합, 태그 513/900, 579/964"],
    ["태그와 장르", "분위기 태그 41개", "41개, 외부 작품 태그 부재", "8개 카테고리 102개 태그, 매체별 장르 66개"],
    ["시드 큐레이션", "에디토리얼 4개 고정", "태그 조합 더미 300개", "직접 쓴 에디토리얼, 블로그 페르소나 30개 + 기본 4개"],
    ["템플릿", "가로 벽 1종 고정", "템플릿 3종 + v5 편집기 초안", "표지 12종, 내지 4종, SNS 공유 슬라이드"],
    ["추천 엔진", "coldstart-v1, 고정 5신호", "큐레이션 추천 추가", "coldstart-v2, 7신호 + 계보 + 이유 문장 + 학습 가중치"],
    ["MCP와 연결", "5개 도구, 공용 Bearer 키", "개인 MCP 키 (해시 저장)", "18개 도구, OAuth 2.1 원클릭, 프롬프트 인젝션 방어"],
    ["자동 테스트", "15개", "93개", "373개 (52개 파일)"],
    ["배포와 운영", "로컬 노트북 시연", "EC2 수동 + 초기 CI, 배포 ~58분", "Terraform, ECR, SSM, 배포 6분, 헬스체크 알림, 월 ~$9"],
    ["누적 개발량", "초기 MVP", "PR #1 ~ #11", "커밋 251개, PR #1 ~ #66"],
]
table(s, M, 2.0, [1.55, 2.75, 3.1, 4.43], rows, size=9.5, row_h=0.44)

prs.save(OUT)
print("saved", OUT, len(prs.slides), "slides")
