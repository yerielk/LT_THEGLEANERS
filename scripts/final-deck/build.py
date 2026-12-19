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
F_BLACK = "Pretendard Black"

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
    "body": (F_MED, 13, FOREST, 1.5),
    "body_s": (F_MED, 11.5, FOREST, 1.45),
    "head": (F_REG, 14, FOREST, 1.3),
    "head_s": (F_REG, 12.5, FOREST, 1.3),
    "cap": (F_MED, 10, PINE, 1.35),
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
                    set_font(run, F_SEMI, size - 0.5, FOREST)
                elif c == 0 and first_col_bold:
                    set_font(run, o.get("face", F_SEMI), size, o.get("color", FOREST))
                else:
                    set_font(run, o.get("face", F_SEMI if is_hl else F_REG), size, o.get("color", FOREST if is_hl else INK))
            # 테두리: 아래 헤어라인만
            tcPr = cell._tc.get_or_add_tcPr()
            for child in list(tcPr):
                tcPr.remove(child)
            for side in ("a:lnL", "a:lnR", "a:lnT", "a:lnB"):
                ln = etree.SubElement(tcPr, qn(side))
                if side == "a:lnB" or (side == "a:lnT" and r == 0):
                    ln.set("w", str(Pt(1.5 if (is_head and side == "a:lnB") else 0.75)))
                    sf = etree.SubElement(ln, qn("a:solidFill"))
                    clr = etree.SubElement(sf, qn("a:srgbClr"))
                    clr.set("val", FOREST if (is_head and side == "a:lnB") else LINE)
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


def badge_rows(slide, x, y, w, items, size=11.5, gap=0.16, bsize=9.5, color=FOREST, ls=1.38):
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
# 레이아웃 체계 (TRIPFIT 발표 자료 방식)
# 초대형 영문 제목, 포레스트 단색 글자, 큰 기기 목업, 괄호 쪽 번호, 장식 없음
# =====================================================================
X0 = 0.5          # 왼쪽 여백
R = SW - 0.5      # 오른쪽 여백선
DEVICE = "1D1D1B"


def new_slide(bg=WHITE):
    s = prs.slides.add_slide(BLANK)
    s.background.fill.solid()
    s.background.fill.fore_color.rgb = rgb(bg)
    return s


def notes(slide, lines):
    """발표 대본 (발표자 노트)."""
    slide.notes_slide.notes_text_frame.text = "\n".join(lines)


def giant(slide, lines, size=66, x=X0, y=0.3, color=FOREST, w=12.4):
    """초대형 영문 제목. 아래쪽 y를 돌려준다."""
    lh = size / 72 * 0.9
    text(slide, x, y, w, lh * len(lines) + 0.15, lines, "title", size=size, face=F_BLACK, color=color, ls=0.86,
         spacing=-size / 26)
    return y + lh * len(lines) + 0.08


def ko(slide, lines, x, y, size=22, w=6.0, color=FOREST):
    """확정본 한글 제목. 아래쪽 y를 돌려준다."""
    lh = size / 72 * 1.25
    text(slide, x, y, w, lh * len(lines) + 0.1, lines, "title", size=size, face=F_REG, bold=True, color=color,
         ls=1.25, spacing=-0.3)
    return y + lh * len(lines)


def mark(slide, page, pos="bl", color=FOREST):
    if pos == "bl":
        text(slide, X0, 6.62, 2, 0.5, f"({page:02d})", "title", size=24, face=F_BLACK, color=color, ls=1.0)
    else:
        text(slide, R - 2, 0.38, 2, 0.5, f"({page:02d})", "title", size=24, face=F_BLACK, color=color, ls=1.0,
             align=PP_ALIGN.RIGHT)


def hd(slide, x, y, w, t, size=14, color=FOREST):
    text(slide, x, y, w, size / 72 * 1.5, t, "head", size=size, face=F_REG, bold=True, color=color)


def block(slide, x, y, w, head, lines, hsize=14, bsize=11.5, color=FOREST):
    """굵은 소제목 + 본문 줄. 아래쪽 y를 돌려준다."""
    hd(slide, x, y, w, head, hsize, color)
    yy = y + hsize / 72 * 1.55
    text(slide, x, yy, w, 1.2, lines, "body_s", size=bsize, color=color)
    return yy + bsize / 72 * 1.45 * len(lines)


def laptop(slide, name, x, y, w, ratio=1.6, alt=""):
    """검은 노트북 목업. 화면 비율에 맞춰 캡처 아래쪽을 잘라 넣는다. 아래쪽 y를 돌려준다."""
    from PIL import Image as _I
    im = _I.open(img(name))
    bz = 0.11
    sw_, sh_ = w - 2 * bz, (w - 2 * bz) / ratio
    lid_h = sh_ + bz + 0.16
    rect(slide, x, y, w, lid_h, fill=DEVICE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.035, name="laptop lid")
    p = picture(slide, name, x + bz, y + 0.16, w=sw_, alt=alt)
    keep = (im.width / ratio) / im.height
    if keep < 1:
        p.crop_bottom = 1 - keep
    p.height = Inches(sh_)
    rect(slide, x + w / 2 - 0.04, y + 0.05, 0.08, 0.06, fill="4A4A45", shape=MSO_SHAPE.OVAL, name="laptop camera")
    bw = w * 1.14
    rect(slide, x - (bw - w) / 2, y + lid_h, bw, 0.2, fill=DEVICE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.5,
         name="laptop base")
    rect(slide, x + w / 2 - 0.6, y + lid_h + 0.07, 1.2, 0.04, fill="F5F5F2", shape=MSO_SHAPE.ROUNDED_RECTANGLE,
         radius=0.5, name="laptop notch")
    return y + lid_h + 0.2


def phone(slide, name, x, y, h, alt=""):
    """검은 폰 목업. 오른쪽 x를 돌려준다."""
    from PIL import Image as _I
    im = _I.open(img(name))
    bz = 0.1
    sh_ = h - 2 * bz
    sw_ = sh_ * im.width / im.height
    rect(slide, x, y, sw_ + 2 * bz, h, fill=DEVICE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.11,
         name="phone body")
    picture(slide, name, x + bz, y + bz, w=sw_, h=sh_, alt=alt)
    return x + sw_ + 2 * bz


def section_cover(no, en_lines, title, sub, index, visual, page):
    s = new_slide()
    yb = giant(s, en_lines, size=80 if len(en_lines) == 1 else 66)
    text(s, R - 3, 0.38, 3, 0.5, f"PART {no:02d}", "title", size=24, face=F_BLACK, ls=1.0, align=PP_ALIGN.RIGHT,
         color=FOREST)
    y0 = max(yb + 0.5, 2.45)
    yk = ko(s, [title], X0, y0, size=40, w=5.6)
    text(s, X0, yk + 0.12, 5.6, 0.4, sub, "body", size=14)
    y = yk + 0.95
    for pg, t in index:
        text(s, X0, y, 0.6, 0.3, f"{pg:02d}", "body", size=14, face=F_BLACK)
        text(s, X0 + 0.6, y, 5.2, 0.3, t, "body", size=14, face=F_REG, bold=True)
        y += 0.42
    visual(s)
    mark(s, page)
    return s


# =====================================================================
# 01 표지
# =====================================================================
s = new_slide()
text(s, X0, 0.5, 8, 0.3, "LIKELION SNU 2026 2학기 장기 프로젝트 최종 발표회", "body", size=12, face=F_REG, bold=True)
lw = 6.2
picture(s, "logo-lecta-ink.png", X0, 1.25, w=lw, alt="Lecta 로고")
ly = 1.25 + lw * 244 / 863
ko(s, ["선집(選集) / The things we keep."], X0, ly + 0.35, size=24, w=6.5)
text(s, X0, ly + 1.05, 6.4, 0.8,
     ["마음에 남은 것들을 골라 엮은 기록에서 시작되는 새로운 취향의 발견",
      "사람과 AI가 함께 읽고 쓰는 취향 큐레이션 플랫폼"],
     "body", size=12.5, ls=1.6)
text(s, X0, 6.2, 5, 0.8, [[("THE GLEANERS (3조)", {"face": F_BLACK})], "김예은, 배한준, 서지안, 홍순형"],
     "body", size=12.5, ls=1.5)
laptop(s, "screen-discover.png", 7.25, 1.6, 5.3, alt="Lecta Browse work 실제 화면")
text(s, R - 4.5, 6.2, 4.5, 0.8, [[("2026.12.19", {"face": F_BLACK})], "Aftersun / Stoner / Pink Moon"],
     "body", size=12.5, ls=1.5, align=PP_ALIGN.RIGHT)

# =====================================================================
# 02 문제 정의
# =====================================================================
s = new_slide()
giant(s, ["PROBLEM"], size=80)
phone(s, "screen-phone-home.png", 1.7, 1.75, 4.75, alt="Lecta 모바일 홈 실제 화면")
ko(s, ["이어진 취향,", "흩어진 기록"], 5.3, 1.7, size=40, w=7)
cols = [("01", "흩어진 기록", "취향 통합 아카이브 부재"),
        ("02", "사라지는 이유", "좋아한 맥락과 이유 유실"),
        ("03", "나를 모르는 AI", "추천 요청마다 취향 반복 설명")]
for i, (n, h, b) in enumerate(cols):
    xx = 5.3 + i * 2.55
    text(s, xx, 3.55, 1.5, 0.5, n, "title", size=32, face=F_BLACK, ls=1.0)
    block(s, xx, 4.2, 2.45, h, [b], hsize=18, bsize=12.5)
text(s, 5.3, 5.62, 1.9, 0.4, "선집(選集)", "body", size=18, face=F_REG, bold=True)
text(s, 7.05, 5.7, 5.5, 0.4, "마음에 남은 것들을 골라 엮은 기록", "body", size=13.5)
mark(s, 2)
notes(s, [
    "영화, 책, 음악 기록은 앱마다 파편화되어 있고, 취향을 한곳에 모은 아카이브가 없습니다.",
    "남는 것은 별점과 시청 이력뿐이라 좋아한 맥락과 이유는 사라집니다.",
    "AI는 실제 감상 기록에 접근할 수 없어서 추천을 요청할 때마다 취향을 다시 설명해야 합니다.",
    "그래서 마음에 남은 것들을 골라 엮은 기록, 선집을 만들었습니다.",
])

# =====================================================================
# 03 섹션: 프로덕트 소개
# =====================================================================
section_cover(1, ["PRODUCT"], "프로덕트 소개", "차별점, 탐색, 편집과 공유, 추천 엔진",
              [(4, "블로그와 다른 Lecta의 자리"), (5, "온보딩과 실시간 작품 검색"),
               (6, "편집기, 템플릿, SNS 공유"), (7, "LLM 없는 설명형 추천 엔진")],
              lambda s: laptop(s, "screen-discover.png", 6.55, 1.9, 5.9, alt="Lecta Browse work 실제 화면"), 3)

# =====================================================================
# 04 정체성
# =====================================================================
s = new_slide()
yb = giant(s, ["IDENTITY"], size=80)
yk = ko(s, ["글이 아니라", "작품 단위의 취향 공간"], X0, yb + 0.25, size=28, w=5)
badge_rows(s, X0, yk + 0.5, 4.7, [
    ("P", "1차 UAT 피드백: 블로그와 차별점 부족, SNS vs 아카이빙 모호"),
    ("S", "11/9 방향 확정: 팔로우, 댓글, 공동 전시 등 SNS 기능 제거"),
    ("R", "교차매체 아카이빙, 템플릿, 추천, 외부 공유에 집중"),
], size=13.5, gap=0.3, bsize=10.5)
rows = [
    ["서비스", "중심 단위", "Lecta가 다른 점"],
    ["네이버 블로그, 브런치", "글", "Lecta는 작품이 기본 단위"],
    ["왓챠피디아, Letterboxd", "별점", "별점 대신 좋아한 이유 기록"],
    ["Are.na, Pinterest", "이미지, 링크", "작품 정보와 추천 결합"],
    ["Qloo", "B2B 데이터", "개인 이유 문장과 선집"],
    ["Lecta", "작품과 이유", "아카이빙, 템플릿 편집, 근거형 추천, MCP 연동"],
]
table(s, 5.85, 1.55, [2.45, 1.45, R - 5.85 - 3.9], rows, size=13, row_h=0.78, highlight_last=True, pad=0.12)
mark(s, 4)
notes(s, [
    "1차 UAT에서 블로그와 차별점이 부족하고 SNS인지 아카이빙인지 모호하다는 피드백을 받았습니다.",
    "11월 9일에 팔로우, 댓글, 공동 전시 같은 SNS 기능을 제거하기로 방향을 확정했습니다.",
    "블로그와 브런치는 작품 정보가 글 안에 분산되지만 Lecta는 작품이 기본 단위입니다.",
    "왓챠피디아와 Letterboxd는 별점 중심이고, Lecta는 좋아한 이유를 기록하며 매체를 통합한 선집을 만듭니다.",
    "Are.na와 Pinterest와 달리 작품 정보와 추천을 결합하고 템플릿으로 품질을 유지합니다.",
    "Qloo는 B2B 데이터이고, Lecta는 개인의 이유 문장과 선집을 동의 하에 AI와 연동합니다.",
    "블로그와 경쟁하는 대신 이미지와 링크로 내보내는 취향 원본을 지향합니다.",
])

# =====================================================================
# 05 온보딩과 탐색
# =====================================================================
s = new_slide()
yb = giant(s, ["BROWSE", "WHAT STAYS"])
yk = ko(s, ["가벼운 첫 선택,", "실시간 작품 확장"], X0, yb + 0.2, size=28, w=5.6)
yy = yk + 0.45
for n, h, b in [("01", "첫 가입 온보딩 (/welcome)", "떨어지는 작품 공 3~16개 선택"),
                ("02", "외부 API 실시간 검색 (/discover)", "DB 미등록 작품 5개 공식 API 동시 검색"),
                ("03", "태그, 장르, 신청 창구", "분위기 태그 102개, 매체별 장르 66개 필터")]:
    text(s, X0, yy - 0.03, 0.8, 0.5, n, "title", size=24, face=F_BLACK, ls=1.0)
    yy = block(s, X0 + 0.75, yy, 4.9, h, [b], hsize=16, bsize=12.5) + 0.3
laptop(s, "screen-discover.png", 6.55, 2.2, 5.9, alt="Lecta Browse work 실제 화면")
mark(s, 5, "tr")
notes(s, [
    "첫 가입 시 떨어지는 작품 공을 3개에서 16개까지 고르면 즉시 취향 태그와 초기 추천이 생성됩니다.",
    "DB에 없는 작품은 5개 공식 API를 동시에 검색하고, 더하기 버튼을 누르는 순간 저장됩니다. 일부 API에 장애가 나도 나머지 결과는 노출됩니다.",
    "분위기 태그 102개와 매체별 장르 66개로 필터링할 수 있습니다.",
    "없는 작품은 바로 신청하고 My rooms에서 답변을 확인합니다.",
])

# =====================================================================
# 06 편집기, 템플릿, 공유
# =====================================================================
s = new_slide()
yb = giant(s, ["EDITOR", "& EXPORT"])
yk = ko(s, ["표지 12종과 내지 4종,", "완성형 선집 편집"], X0, yb + 0.2, size=28, w=5.8)
yy = yk + 0.5
for h, b in [("표지", "Search, Swatch, Contents, My cover 신설"),
             ("내지", "The Spread, The Edit, Afterimage + 신규 The Folio"),
             ("공유", "인스타 피드, 스토리, 블로그 비율 이미지")]:
    hd(s, X0, yy, 0.9, h, 17)
    text(s, X0 + 0.9, yy + 0.06, 4.9, 0.4, b, "body", size=13)
    yy += 0.72
laptop(s, "screen-editor.png", 6.55, 2.2, 5.9, alt="Lecta 편집기 v5 화면")
mark(s, 6, "tr")
notes(s, [
    "다른 사람의 선집에서 뜻밖의 발견을 마주하도록 완성형 편집을 목표로 했습니다.",
    "편집기 v5는 선택한 템플릿이 지원하는 배치만 노출합니다.",
    "표지는 Search, Swatch, Contents, My cover를 신설했고 기존 표지는 한글 기준으로 정비했습니다.",
    "내지는 The Spread, The Edit, Afterimage에 The Folio를 새로 더했습니다.",
    "공유는 인스타 피드, 스토리, 블로그 비율 이미지와 표지 OG 링크, 카드 호버 영수증을 지원합니다.",
])

# =====================================================================
# 07 추천 엔진 v2
# =====================================================================
s = new_slide()
yb = giant(s, ["EXPLAINABLE", "RECOMMENDATION"], size=54)
yk = ko(s, ["LLM 없는 추천 엔진,", "근거 문장 직접 인용"], X0, yb + 0.3, size=28, w=5.2)
text(s, X0, yk + 0.35, 5, 0.8, ["요청 경로 외부 LLM, API 키 미사용", "동일 입력, 동일 결과와 근거 보장"],
     "body", size=14)
fx0 = 6.3
text(s, fx0, 2.05, R - fx0, 0.3,
     "score = 0.28 S + 0.18 W + 0.14 C + 0.18 R + 0.08 G + 0.07 D + 0.07 N (+ 0.3 × 계보)",
     "body", size=12, face=F_REG, bold=True)
sig = [("S", "맥락", 28, False), ("W", "이유 단어", 18, False), ("C", "주제", 14, False),
       ("R", "이유 문장 (신규)", 18, True), ("G", "공유 장르 (신규)", 8, True),
       ("D", "다양성", 7, False), ("N", "확장", 7, False)]
bx0, by0, rh, unit = fx0 + 2.45, 2.75, 0.5, 3.1 / 28
for i, (k, n, v, new) in enumerate(sig):
    yy = by0 + i * rh
    text(s, fx0, yy - 0.02, 0.4, 0.35, k, "body", size=18, face=F_BLACK)
    text(s, fx0 + 0.42, yy + 0.03, 2.0, 0.3, n, "body", size=13, face=F_REG, bold=True)
    rect(s, bx0, yy + 0.03, v * unit, 0.3, fill=FOREST if new else SAGE)
    text(s, bx0 + v * unit + 0.1, yy + 0.02, 0.8, 0.3, f"{v}%", "body", size=14, face=F_BLACK)
mark(s, 7)
notes(s, [
    "요청 경로에 외부 LLM과 API 키를 쓰지 않아서 같은 입력에는 같은 결과와 근거가 나옵니다.",
    "S 맥락은 태그 벡터와 작품 텍스트 유사도의 평균입니다. W 이유 단어는 좋아한 이유 텍스트 기반 태그 일치, C 주제는 큐레이션 제목과 소개의 분위기 일치입니다.",
    "신규 신호 R은 다른 큐레이터의 이유 문장 유사도, G는 희소 장르에 가중치를 준 매체별 장르 점수입니다.",
    "D 다양성은 추천 결과 중복을 막고 동일 창작자를 감점하며, N 확장은 큐레이션에 없는 신규 매체에 가산점을 줍니다.",
    "계보는 Wikidata 기반입니다. 책 Pachinko 기준으로 시리즈를 추천하면 각색작이 1위로 나오고, 원작, 각색, 파생작, 사운드트랙을 연결합니다.",
    "이유 문장은 공개 노트를 서버 내부에서 임베딩하고 센터링합니다. 점수가 발생하면 근거 두 문장과 출처를 반드시 인용합니다.",
])

# =====================================================================
# 08 섹션: 주제와의 연관성
# =====================================================================
section_cover(2, ["AGENT", "EXPERIENCE"], "주제와의 연관성", "AI 에이전트도 사용자로 쓰는 프로덕트",
              [(9, "사람과 AI의 공용 엔진 구조"), (10, "OT 7대 기준과 서버 안전장치"),
               (11, "OAuth 링크 원클릭 연결")],
              lambda s: (laptop(s, "screen-curations.png", 6.3, 2.25, 4.75, alt="Lecta 큐레이션 목록 실제 화면"),
                         phone(s, "screen-phone-mcp.png", 11.0, 2.75, 3.6, alt="Lecta MCP 연결 안내 실제 화면")), 8)

# =====================================================================
# 09 아키텍처
# =====================================================================
s = new_slide()
yb = giant(s, ["CORE", "PRINCIPLE"])
yk = ko(s, ["하나의 엔진,", "사람과 AI의 두 입구"], X0, yb + 0.2, size=28, w=5)
text(s, X0, yk + 0.35, 5, 1.3,
     ["추천용 LLM, 사이트 내 챗봇 미포함", "탐색, 선집, 추천, 보관함, 신청", "웹과 MCP 동일 기능 개방"],
     "body", size=14)


def node(x, y, w, h, kicker, title, sub, dark=False):
    rect(s, x, y, w, h, fill=FOREST if dark else WHITE, line=FOREST, line_w=1.5)
    fg = WHITE if dark else FOREST
    text(s, x + 0.16, y + 0.14, w - 0.3, 0.2, kicker, "cap", size=8.5, spacing=1.0, face=F_BLACK, color=fg)
    text(s, x + 0.16, y + 0.4, w - 0.3, 0.3, title, "head_s", size=12.5, bold=True, color=fg)
    text(s, x + 0.16, y + 0.74, w - 0.3, h - 0.75, sub, "cap", size=9.5, ls=1.35, color=fg)


nx, ny = 6.15, 1.1
hd(s, nx, ny - 0.1, 5, "ONE ENGINE, TWO SURFACES", size=13)
node(nx, ny + 0.45, 2.15, 1.4, "SURFACE 01", "사람 (브라우저)", ["Next.js App Router", "웹 UI + REST API /api/*"])
node(nx, ny + 2.15, 2.15, 1.4, "SURFACE 02", "AI 에이전트", ["MCP 서버, Streamable HTTP", "/mcp, /mcp/oauth"])
node(nx + 2.6, ny + 0.95, 2.3, 2.1, "SHARED CORE", "공용 서비스와 추천 엔진",
     ["src/lib/*", "recommend(), searchWorks(),", "createExhibition()", "Zod 스키마 공유"], dark=True)
node(nx + 5.35, ny + 1.25, 1.33, 1.5, "STORAGE", "PostgreSQL", ["Drizzle ORM"])
line(s, nx + 2.15, ny + 1.15, nx + 2.6, ny + 1.6, color=FOREST, w=1.5, arrow=True)
line(s, nx + 2.15, ny + 2.85, nx + 2.6, ny + 2.4, color=FOREST, w=1.5, arrow=True)
line(s, nx + 4.9, ny + 2.0, nx + 5.35, ny + 2.0, color=FOREST, w=1.5, arrow=True)
block(s, nx, 5.25, 3.3, "동일 코드, 동일 근거", ["사람과 AI 결과 및 근거 100% 일치"], hsize=17, bsize=12.5)
block(s, nx + 3.5, 5.25, 3.2, "양방향 취향 순환", ["대화 중 고른 작품 Lecta 자동 축적"], hsize=17, bsize=12.5)
mark(s, 9)
notes(s, [
    "추천용 LLM이나 사이트 내 챗봇은 넣지 않았습니다. 탐색, 선집, 추천, 보관함, 신청을 웹과 MCP에 똑같이 열었습니다.",
    "웹 API와 MCP가 같은 서비스 함수와 스키마를 공유하기 때문에 사람과 AI가 받는 결과와 근거가 100% 일치합니다.",
    "Claude, ChatGPT, Cursor를 한 번 연결하면 대화 중에 고른 작품이 Lecta에 자동으로 쌓입니다.",
])

# =====================================================================
# 10 OT 7대 기준과 안전장치
# =====================================================================
s = new_slide()
yb = giant(s, ["SAFETY", "FIRST"])
yk = ko(s, ["화면 없는 실행,", "서버 강제 안전장치"], X0, yb + 0.2, size=28, w=5.2)
hd(s, X0, yk + 0.5, 5, "서버 강제 4대 안전장치", size=15)
badge_rows(s, X0, yk + 1.0, 5.2, [
    ("1", "삭제, 공개 전환, 작품 제거 도구 미제공"),
    ("2", "모든 쓰기 개인 인증 + 사람 승인 필수"),
    ("3", "AI 생성 선집 항상 비공개 초안 저장"),
    ("4", "버전 충돌 검사 + 외부 텍스트 인젝션 방어"),
], size=13, gap=0.17, bsize=10.5)
rows = [
    ["OT 체크리스트 기준", "Lecta 구현"],
    ["1. 화면 없이 사용 가능 여부", "MCP 도구 18개"],
    ["2. 기능 탐색 가능 여부", "tools/list에 역할, 입력, 제약 명시"],
    ["3. 입력과 결과 이해 여부", "공용 Zod 스키마"],
    ["4. 실제 행동 수행 여부", "쓰기 6종"],
    ["5. 상태와 결과 확인 여부", "조회 도구 즉시 재확인"],
    ["6. 위험 행동 제약 여부", "더하기 전용, 사람 승인, 비공개 초안"],
    ["7. 실패 파악과 재시도 여부", "구조화 오류 코드, 멱등성 키"],
]
table(s, 6.3, 1.15, [3.0, R - 6.3 - 3.0], rows, size=13, row_h=0.68)
mark(s, 10, "tr")
notes(s, [
    "쓰기 기능을 열기 전에 할 수 없는 행위부터 서버에서 차단했습니다. 삭제, 공개 전환, 작품 제거 도구는 제공하지 않는 더하기 전용 구조입니다.",
    "1번 기준, 화면 없이 MCP 도구 18개로 탐색부터 초안까지 전 과정을 수행합니다.",
    "2번, tools/list에 역할, 입력, 제약을 명시했습니다.",
    "3번, 공용 Zod 스키마를 쓰고 실제 ID와 근거를 구조화해서 반환합니다.",
    "4번, 초안 생성, 작품 추가, 외부 저장 등 쓰기 6종을 지원합니다.",
    "5번, 조회 도구로 즉시 재확인할 수 있고 웹 My rooms에 실시간 반영됩니다.",
    "6번, 더하기 전용, 사람 승인, 비공개 초안, 호출 제한으로 위험 행동을 제약합니다.",
    "7번, 구조화 오류 코드, 멱등성 키, 버전 충돌 감지로 실패를 파악하고 재시도합니다.",
])

# =====================================================================
# 11 OAuth 연결
# =====================================================================
s = new_slide()
yb = giant(s, ["YOUR TASTE, READABLE", "BY THE AI YOU CHOOSE"], size=42)
yk = ko(s, ["키 복사 제거,", "OAuth 링크 원클릭 연결"], X0, yb + 0.35, size=28, w=5)
badge_rows(s, X0, yk + 0.55, 4.8, [
    ("Before", "개인 API 키 발급 후 수동 복사"),
    ("After", "OAuth 링크 1개 + 카카오 로그인"),
], size=14.5, gap=0.26, bsize=11)
phone(s, "screen-phone-mcp.png", 5.75, 1.85, 4.75, alt="Lecta 홈 MCP 연결 안내 실제 화면")
for i, h in enumerate(["어디서든 내 취향 추천", "대화 중 즉시 보관함 저장",
                       "없는 작품 AI 검색 및 신청", "대화로 선집 초안 생성"]):
    yy = 2.1 + i * 1.1
    text(s, 8.75, yy - 0.1, 0.9, 0.5, f"{i + 1:02d}", "title", size=30, face=F_BLACK, ls=1.0)
    hd(s, 9.65, yy, R - 9.65, h, size=18)
mark(s, 11)
notes(s, [
    "예전에는 개인 API 키를 발급받아 직접 복사해야 했습니다. 지금은 OAuth 링크 하나와 카카오 로그인으로 연결됩니다.",
    "첫째, 주말에 볼 영화를 물으면 보관함과 좋아한 이유를 근거로 추천합니다.",
    "둘째, 대화 중에 보관함에 담아 달라고 한마디 하면 바로 저장됩니다.",
    "셋째, 없는 작품은 외부 API에서 자동으로 가져오고, 어디에도 없으면 팀에 요청합니다.",
    "넷째, 테마를 요청하면 사람 승인을 거쳐 비공개 초안이 만들어지고 웹에서 편집합니다.",
])

# =====================================================================
# 12 섹션: 개발 과정
# =====================================================================
section_cover(3, ["DEVELOPMENT", "JOURNEY"], "개발 과정", "피벗, 데이터, 표지 자유도, 배포 병목 해결",
              [(13, "피벗 과정과 4인 병렬 협업"), (14, "데이터 약관 대응과 추천 품질 검증"),
               (15, "표지 자유도와 배포 병목 해결")],
              lambda s: laptop(s, "screen-editor.png", 6.75, 2.25, 5.7, alt="Lecta 편집기 v5 화면"), 12)

# =====================================================================
# 13 타임라인과 협업
# =====================================================================
s = new_slide()
yb = giant(s, ["HOW WE", "WORKED"])
ko(s, ["문제 범위 축소,", "계약 우선 병렬 협업"], X0, yb + 0.2, size=28, w=5.4)
block(s, 6.3, 0.75, 3.0, "데이터 계약 선행 (11/9)", ["작품 타입, Zod 스키마 PR 우선 머지"], hsize=16, bsize=12)
hd(s, 9.6, 0.75, R - 9.6, "선택과 집중", size=16)
badge_rows(s, 9.6, 1.2, R - 9.6, [
    ("Hold", "친구 취향 궁합, 공동 전시"),
    ("Ship", "폴더 보관함, 작품 신청 창구"),
], size=12, gap=0.16, bsize=10)
phases = [("9/5 ~ 10/31", "LabRoute → Lecta 피벗"), ("11/1 ~ 11/14", "정체성 정비, 2차 UAT"),
          ("11/16 ~ 12/13", "품질 개선, MCP 확장"), ("12/14 ~ 12/19", "추천 v2, 최종 완성")]
g = 0.3
cw = (R - X0 - 3 * g) / 4
for i, (d, h) in enumerate(phases):
    xx = X0 + i * (cw + g)
    text(s, xx, 4.0, cw, 0.5, d, "title", size=28, face=F_BLACK, ls=1.0, spacing=-0.8)
    hd(s, xx, 4.7, cw, h, size=16)
text(s, X0, 5.75, R - X0, 0.3,
     "김예은(PM, 디자인, 편집기) / 배한준(백엔드, 추천, 인프라) / 홍순형(MCP, OAuth, 온보딩) / 서지안(추천, 보관함, UX)",
     "body_s", size=12.5, face=F_REG, bold=True)
mark(s, 13)
notes(s, [
    "9월 5일부터 10월 31일까지는 LabRoute에서 Lecta로 피벗한 시기입니다. 인터뷰 3건과 교수 면담 후 전면 피벗했고, 5일 만에 첫 MVP를 구현해 1차 UAT를 진행했습니다.",
    "11월 1일부터 14일까지 정체성을 정비했습니다. 11월 9일에 SNS 제거를 결정했고 PostgreSQL, 카카오 로그인, 외부 API 5종을 통합해 2차 UAT를 했습니다.",
    "11월 16일부터 12월 13일까지 피드백 26건을 추적하고 더미 300개를 폐기했습니다. 폴더 보관함, 신청 창구, MCP 18도구를 만들고 배포를 6분으로 줄였습니다.",
    "12월 14일부터 19일까지 계보와 문장 임베딩, 추천 검증, OAuth, Terraform, 한글 표지 12종, SNS 공유를 마무리했습니다.",
    "11월 9일에 작품 타입과 Zod 스키마 PR을 먼저 머지해서 백엔드, 화면, MCP, 디자인 4트랙을 동시에 진행했습니다.",
    "친구 취향 궁합, 공동 전시, 자유 캔버스, 제목 AI는 보류했고 폴더 보관함, 작품 신청 창구, 영수증 호버를 출시했습니다.",
])

# =====================================================================
# 14 데이터와 추천 검증
# =====================================================================
s = new_slide()
yb = giant(s, ["CHALLENGE", "01 & 02"], size=60)
yk = ko(s, ["약관 준수 데이터 구조,", "시나리오 검증 기반 추천 개선"], X0, yb + 0.2, size=22, w=6.2)
yy = yk + 0.35
for h, rows_ in [
    ("영구 저장 vs 기한 캐시 분리", [("P", "카카오, TMDB 영구 저장 약관 충돌"),
                                ("S", "외부 ID와 사용자 글만 저장, 메타는 매일 갱신")]),
    ("자동 더미 300개 전량 폐기", [("P", "기계적 반복 제목으로 첫인상 저하"),
                               ("S", "직접 쓴 에디토리얼, 블로그 문체 30개 교체")]),
    ("블랙박스 추천 품질 검증", [("S", "소스코드 없이 5인 시나리오로 2라운드 테스트"),
                             ("R", "2라운드 \"조건부 즉시 연동 가능\" 판정")])]:
    hd(s, X0, yy, 5.8, h, 13.5)
    yy = badge_rows(s, X0, yy + 0.36, 5.8, rows_, size=11.5, gap=0.07) + 0.16
tx = 7.0
hd(s, tx, 0.95, 5, "RECOMMENDATION QA", size=12)
ko(s, ["추천 품질 검증으로 고친 6건"], tx, 1.25, size=20, w=R - tx)
c1 = 2.9
c2 = R - tx - c1
hy = 1.95
badge(s, tx, hy, "P", size=9.5)
hd(s, tx + 0.4, hy + 0.01, 2.2, "발견 문제", size=11.5)
badge(s, tx + c1 + 0.08, hy, "S", size=9.5)
hd(s, tx + c1 + 0.48, hy + 0.01, 2.2, "적용 해결", size=11.5)
line(s, tx, hy + 0.38, R, hy + 0.38, color=FOREST, w=1.5)
rows = [
    ["책 시드 시리즈 추천 시 각색작 누락", "Wikidata 계보 가산점으로 1위 배치"],
    ["이유 문장 점수 높은데 인용 부재", "점수 > 0 시 해당 문장 쌍 필수 인용"],
    ["인용문이 내 메모처럼 오인", "\"편집팀이\", \"다른 큐레이터가\" 출처 표기"],
    ["스핀오프가 \"각색\"으로 오표기", "동일 매체 연결 \"파생작\"으로 분리"],
    ["무관한 후보로 추천 개수 채움", "신호 없는 후보 제외, 짧은 결과 허용"],
    ["\"기억\"와 등 한국어 조사 오류", "받침 규칙 기반 josa() 유틸 적용"],
]
table(s, tx, hy + 0.4, [c1, c2], rows, size=11, row_h=0.62, header=False)
mark(s, 14, "tr")
notes(s, [
    "카카오와 TMDB는 영구 저장이 약관과 충돌합니다. 그래서 외부 ID와 사용자가 쓴 글만 저장하고 메타데이터는 매일 갱신합니다.",
    "자동 생성한 더미 300개는 기계적으로 반복되는 제목이 첫인상을 떨어뜨려 전량 폐기했고, 직접 쓴 에디토리얼과 블로그 문체 30개로 교체했습니다.",
    "추천 품질은 소스코드 없이 5인 시나리오로 2라운드 블랙박스 테스트를 했고, 2라운드에서 조건부 즉시 연동 가능 판정을 받았습니다.",
    "그 과정에서 오른쪽 6건을 고쳤습니다. 각색작 누락은 Wikidata 계보 가산점으로, 인용 부재는 점수가 있으면 문장 쌍을 반드시 인용하도록 해결했습니다.",
])

# =====================================================================
# 15 표지 자유도, 편집기 통일, 배포 병목
# =====================================================================
s = new_slide()
yb = giant(s, ["CHALLENGE", "03 & 04"], size=60)
yk = ko(s, ["표지 자유도와 한글 정비,", "표지 색 추출 배포 병목 해결"], X0, yb + 0.2, size=26, w=6.4)
text(s, X0, yk + 0.6, 6, 1.1, "58분 → 6분", "title", size=64, face=F_BLACK, ls=1.0, spacing=-2)
text(s, X0, yk + 1.75, 6, 0.4, "배포 58분 → 6분 (10배 단축), 디스크 89% → 44%", "body", size=14, face=F_REG,
     bold=True)
rx = 7.0
rw = R - rx
yy = 1.0
for h, rows_ in [
    ("표지 UX와 직접 사진 첨부", [("P", "영문 폰트 한글 누락, 폭 늘리기로 자간 붕괴"),
                              ("S", "한글 글꼴 15종 적용, 2~120자 극단값 검수"),
                              ("S", "사용자 표지 사진 첨부(My cover)")]),
    ("편집기와 카드 통일", [("P", "눌러도 반응 없는 버튼 발생"),
                        ("S", "공용 코어(lecta-core) 통합")]),
    ("표지 색 추출이 만든 배포 병목", [("P", "배포마다 8초 타임아웃 반복"),
                                 ("S", "색 추출 밤 배치 분리, Docker 빌드 CI 이전")])]:
    hd(s, rx, yy, rw, h, size=16)
    yy = badge_rows(s, rx, yy + 0.45, rw, rows_, size=13, gap=0.13, bsize=10.5) + 0.3
mark(s, 15, "tr")
notes(s, [
    "표지는 영문 폰트에 한글이 빠지고, 폭 늘리기로 자간이 무너지고, 고정 템플릿의 제약이 있었습니다.",
    "폭 늘리기를 제거하고 한글 글꼴 15종을 적용했으며 2자에서 120자까지 극단값을 검수했습니다.",
    "사용자가 표지 사진을 첨부하는 My cover와 사진만 보이기 옵션을 추가했습니다. 사진이 없으면 Search, Swatch 표지로 폴백합니다.",
    "편집기는 템플릿별 지원 배치가 달라서 눌러도 반응 없는 버튼이 있었습니다. 공용 코어 lecta-core로 통합하고 선택한 템플릿이 지원하는 배치만 노출합니다.",
    "홈, Curation, My rooms 전역의 카드를 1:1 비율과 영수증 호버로 통일했습니다.",
    "표지 색 자동 추출을 도입한 뒤, 응답하지 않는 서울시 이미지 400개에 배포마다 8초 타임아웃이 반복되어 54분이 걸렸고 PR마다 1시간을 기다렸습니다.",
    "실패한 표지는 30일간 건너뛰고, 색 추출을 밤 배치로 분리하고, Docker 빌드를 CI로 옮겼습니다.",
    "배포는 58분에서 6분으로 10배 단축됐고 디스크는 89%에서 44%로 내려갔습니다. 실측 차트는 Appendix A2에 있습니다.",
])

# =====================================================================
# 16 섹션: 기능 시연
# =====================================================================
def posters(s):
    x = 6.9
    for n, r, cap in (("png/2abdf1fca3.png", 253 / 375, "Aftersun"), ("png/5e09a3bfd6.png", 167 / 255, "Stoner"),
                      ("png/b38fe3e709.png", 248 / 400, "Never Let Me Go")):
        h = 2.75
        picture(s, n, x, 2.6, w=h * r, h=h, alt=cap)
        hd(s, x, 2.6 + h + 0.1, 2.2, cap, size=11)
        x += h * r + 0.22


section_cover(4, ["LIVE", "DEMONSTRATION"], "기능 시연", "웹 선집 제작 → Claude 승인 반영",
              [(17, "6단계 라이브 시연과 직접 체험"), (18, "마무리와 다음 단계")], posters, 16)

# =====================================================================
# 17 시연 흐름과 체험
# =====================================================================
s = new_slide()
yb = giant(s, ["AFTER", "THE TALK"])
ko(s, ["발표 후", "직접 체험 안내"], X0, yb + 0.2, size=28, w=4.3)
steps = ["홈 영수증 호버", "외부 실시간 검색", "표지, 내지 편집", "추천과 SNS 공유", "Claude 취향 추천", "승인 후 웹 반영"]
sx0 = 5.4
g = 0.25
cw = (R - sx0 - 2 * g) / 3
for i, h in enumerate(steps):
    xx = sx0 + (i % 3) * (cw + g)
    yy = 0.6 + (i // 3) * 1.15
    text(s, xx, yy, cw, 0.3, f"STEP {i + 1:02d}", "body", size=12, face=F_BLACK, spacing=0.4,
         color=FOREST if i >= 4 else PINE)
    hd(s, xx, yy + 0.32, cw, h, size=17)
ax = 5.4
hd(s, ax, 3.4, 2.6, "COURSE A / 웹, 2분", size=12)
ko(s, ["나만의 선집 만들기"], ax, 3.72, size=20, w=2.9)
picture(s, "qr-site-forest.png", ax + 2.65, 3.35, w=1.05, alt="Lecta 웹 QR 코드")
text(s, ax, 4.6, 3.75, 2.0,
     ["1. 카카오 로그인 (닉네임, 프로필만)", "2. 작품 공 3개 이상 선택",
      "3. Browse work에서 담아 큐레이션 생성", "4. 표지, 내지 선택 후 SNS 이미지 저장"],
     "body", size=12.5, ls=1.6)
bx = 9.35
hd(s, bx, 3.4, R - bx, "COURSE B / CLAUDE MCP, 30초", size=12)
ko(s, ["Claude에 Lecta 연결"], bx, 3.72, size=20, w=R - bx)
text(s, bx, 4.25, R - bx, 0.22, MCP_OAUTH, "cap", size=9.5)
text(s, bx, 4.6, R - bx, 1.4,
     ["1. 설정 → 커넥터 → 커스텀 커넥터 추가", "2. 이름 Lecta, 위 URL 입력 후 추가", "3. 연결 → 카카오 로그인 및 허용"],
     "body", size=12.5, ls=1.6)
hd(s, bx, 6.2, R - bx, "예시 질문: \"Lecta에서 내 취향 요약해 줘\"", size=12.5)
mark(s, 17)
notes(s, [
    "시연은 6단계입니다. 1단계 홈에서 선집 인트로, 무드 목차, 카드 영수증을 봅니다.",
    "2단계 없는 작품을 검색하고 더하기로 즉시 저장합니다.",
    "3단계 한 줄 이유를 쓰고 표지를 전환하며 한글 안정성을 확인합니다.",
    "4단계 이유를 인용한 추천을 보고 4:5 피드 이미지를 저장합니다.",
    "5단계 OAuth로 연결한 Claude에서 내 기록 기반 영화 추천을 받습니다.",
    "6단계 승인하면 작품이 추가되고 My rooms를 새로고침해 확인합니다.",
    "코스 A 마지막으로, 없는 작품은 우측 하단 버튼으로 신청할 수 있습니다.",
    "ChatGPT와 Claude Code는 My rooms에서 키를 발급한 뒤 /mcp로 연결합니다.",
    "어드민 화면 /admin/requests와 /agent-lab은 Q&A 때 공개합니다.",
])

# =====================================================================
# 18 마무리 (전면 포레스트 그린)
# =====================================================================
s = new_slide(FOREST)
yb = giant(s, ["NEXT", "STEPS"], color=WHITE)
yk = ko(s, ["마음에 남은 것들을 엮어", "사람과 AI가 함께 읽는 선집"], X0, yb + 0.25, size=26, w=6.5, color=WHITE)
text(s, X0, yk + 0.4, 6.9, 1.8,
     ["실제 큐레이션과 사용 로그 축적 기반 추천 알고리즘 정교화",
      "현재 DB 중심 추천에서 더 넓은 작품군과 외부 작품으로 추천 범위 확장",
      "등록 작품 메타데이터 검증 및 트랙, 공연, 전시 태그 보강",
      "다양한 AI 클라이언트 MCP 연동 확대 및 실사용자 피드백 반영"],
     "body", size=12, color=WHITE, ls=1.75)
tx = 8.1
text(s, tx, 0.42, R - tx, 0.6, "TRY LECTA NOW", "title", size=30, face=F_BLACK, color=WHITE, ls=1.0, spacing=-1)
rect(s, tx, 1.35, 2.3, 2.3, fill=WHITE, name="qr plate")
picture(s, "qr-site-forest.png", tx + 0.12, 1.47, w=2.06, alt="Lecta 웹 QR 코드")
hd(s, tx, 3.95, 4, "웹 서비스", size=11, color=SAGE)
hd(s, tx, 4.2, R - tx, SITE, size=13, color=WHITE)
hd(s, tx, 4.75, 4, "Claude MCP OAuth 커넥터", size=11, color=SAGE)
hd(s, tx, 5.0, R - tx, MCP_OAUTH, size=13, color=WHITE)
text(s, tx, 5.6, R - tx, 0.3, "세부 데이터, 인프라, MCP 명세: Appendix A1~A5", "body_s", size=11, color=WASH)
picture(s, "logo-lecta-white.png", R - 2.3, 6.35, w=2.3, alt="Lecta 로고")
mark(s, 18, color=WHITE)


# =====================================================================
# Appendix
# =====================================================================
def appendix(no, title, page):
    s = new_slide()
    yb = giant(s, [f"APPENDIX A{no}"], size=44)
    ko(s, [title], X0, yb + 0.12, size=22, w=R - X0)
    mark(s, page, "tr")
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
    line(s, cx0, base, right, base, color=FOREST, w=1)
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
    text(s, cx0, top - 0.42, 1.6, 0.3, "개선 전 58분", "title", size=14, face=F_BLACK, color=PINE, ls=1.0)
    text(s, cut_x + 0.08, top - 0.36, 2.6, 0.22, "PR #30 색 추출 분리", "cap", size=10, color=FOREST)
    text(s, right - 2.2, base - 12 / vmax * cmaxh - 0.62, 2.2, 0.4, "개선 후 6분", "title", size=20, face=F_BLACK,
         ls=1.0, align=PP_ALIGN.RIGHT)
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
table(s, X0, 2.05, [1.35, 2.55, 3.95], rows, size=10.5, row_h=0.58)
text(s, X0, 6.3, 7.85, 0.45,
     "11/10 조사 제약: 멜론, 왓챠피디아, 예매처 공개 API 없음 / Spotify 5명 제한 / 네이버 책 API 2026-07-31 종료 / 알라딘 종료",
     "body_s", size=10)
stats = [("513 / 900", "곡, 공연, 전시 태그 보유", "기존 144개에서 개선, 공연 31개에서 300개"),
         ("579 / 964", "앨범 태그 보유", "기존 146개에서 개선"),
         ("46쌍", "중복 작품 병합, 전수 확인 오탐 0", "시드 \"Parasite\"와 TMDB \"기생충\" 같은 경우"),
         ("30건", "한국어 소개문 태그 오탐 전부 제거", "\"하루키 → 일상\" 같은 부분 일치 차단")]
for i, (big, cap1, cap2) in enumerate(stats):
    yy = 2.0 + i * 1.12
    text(s, 8.9, yy, 3.9, 0.6, big, "title", size=32, face=F_BLACK, ls=1.0, spacing=-1)
    hd(s, 8.9, yy + 0.55, 3.9, cap1, size=12)
    text(s, 8.9, yy + 0.8, 3.9, 0.22, cap2, "cap", size=10)

# A2
s = appendix(2, "월 $9 크레딧 내에서 돌아가는 실서비스 운영 구조", 20)
text(s, X0, 1.62, 11.8, 0.25, "Q&A 참고: 자동 배포, 일일 백업, 장애 알림과 40회 배포 실측", "body_s", size=11.5)
hd(s, X0, 2.3, 5.9, "운영 구조 3요소", size=16)
for i, (n, h, b) in enumerate([
        ("01", "자동 배포 (CI/CD)", ["코드 머지 시 테스트 통과 후 서버 자동 반영", "보안 포트(SSH) 폐쇄, 시크릿 AWS 안전 보관"]),
        ("02", "매일 새벽 데이터 백업", ["매일 새벽 DB 백업 + 디스크 스냅샷 자동 저장", "실제 백업 데이터 복구 테스트 통과"]),
        ("03", "자동 장애 알림", ["5분마다 서비스 상태 자동 점검", "연속 실패 또는 야간 작업 누락 시 팀 메일 발송"])]):
    yy = 2.9 + i * 1.22
    text(s, X0, yy - 0.04, 0.8, 0.5, n, "title", size=24, face=F_BLACK, ls=1.0)
    block(s, X0 + 0.8, yy, 5.2, h, b, hsize=14, bsize=11)
rx = 7.2
hd(s, rx, 2.3, 5.5, "실제 배포 시간 40회 (GITHUB ACTIONS)", size=12)
deploy_chart(s, rx, R, 3.25, 4.85)
hd(s, rx, 5.3, 5.3, "비용 판단", size=15)
badge_rows(s, rx, 5.72, R - rx, [
    ("현재", "월 약 $9 (AWS 크레딧 상쇄, 실지출 $0)"),
    ("RDS", "별도 DB 도입 시 월 약 $30 (크레딧 4개월 소진)"),
    ("결정", "DB 분리 보류, 일일 백업과 복구 훈련으로 안정성 확보"),
], size=11, gap=0.08, bsize=9)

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
gw = (R - X0 - 2 * 0.35) / 3
for gi, (gh, tools) in enumerate(groups):
    gx = X0 + gi * (gw + 0.35)
    hd(s, gx, 2.05, gw, gh, size=14.5)
    for ti, (n, d) in enumerate(tools):
        yy = 2.6 + ti * 0.54
        hd(s, gx, yy, gw, n, size=11)
        text(s, gx, yy + 0.24, gw, 0.22, d, "cap", size=9.5)
text(s, X0, 6.55, R - X0 - 1.2, 0.25,
     "모든 쓰기에 개인 인증과 approvedByHuman: true 필요 / 삭제, 공개 전환, 작품 제거, 좋아요 취소 도구 미제공 (출처: mcp/tools.ts)",
     "body_s", size=10)

# A4
s = appendix(4, "학습 가중치, 매체별 장르 IDF, 임베딩 센터링 실측", 22)
gw = (R - X0 - 2 * 0.35) / 3
cols3 = [X0 + i * (gw + 0.35) for i in range(3)]
for i, lab in enumerate(("LEARNED WEIGHTS / weights:fit", "GENRE IDF / 66개 매체별 장르", "EMBEDDING CENTERING / R 신호")):
    hd(s, cols3[i], 2.05, gw, lab, size=12.5)
text(s, cols3[0], 2.5, 1.9, 0.6, "0.836", "title", size=36, face=F_BLACK, ls=1.0, spacing=-1)
text(s, cols3[0], 3.12, 1.9, 0.22, "AUC, 합성 763표본", "cap", size=10)
text(s, cols3[0] + 1.95, 2.5, 1.9, 0.6, "0.387", "title", size=36, face=F_BLACK, ls=1.0, spacing=-1)
text(s, cols3[0] + 1.95, 3.12, 2.0, 0.22, "로그 손실, 기준선 0.508", "cap", size=10)
text(s, cols3[0], 3.65, gw, 2.6,
     ["노출, 클릭, 24시간 내 추가 로그로 로지스틱 회귀 학습", "실제 추가 30건 전까지 coldstart-v2 유지",
      "활성화 시에도 shrink=0.5로 기본 가중치와 혼합", "응답마다 modelVersion 기록"],
     "body_s", size=10.5)
text(s, cols3[1], 2.55, gw, 1.5,
     ["후보 매체 안 IDF 가중 Jaccard", "흔한 장르(영화의 드라마)는 작게, 드문 장르(SF, 미스터리)는 크게"],
     "body_s", size=10.5)
hd(s, cols3[1], 3.75, gw, "영화와 책 사이 교차 비교 6장르", size=11.5)
gx = cols3[1]
for gname in ("SF", "판타지", "미스터리", "로맨스", "역사", "클래식"):
    gwd = 0.2 + 0.12 * len(gname)
    rect(s, gx, 4.12, gwd, 0.3, fill=WASH, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.5)
    text(s, gx, 4.16, gwd, 0.22, gname, "cap", size=9.5, color=FOREST, align=PP_ALIGN.CENTER)
    gx += gwd + 0.06
hd(s, cols3[2], 2.55, gw, "multilingual-e5-small, 384차원, 서버 안 ONNX", size=11)
vy = 3.05
text(s, cols3[2], vy, 1.2, 0.22, "원시 코사인", "cap", size=10)
rect(s, cols3[2] + 1.25, vy + 0.06, 2.4, 0.1, fill=LINE)
rect(s, cols3[2] + 1.25 + 2.4 * 0.80, vy + 0.02, 2.4 * 0.10, 0.18, fill=SAGE)
text(s, cols3[2] + 1.25, vy + 0.25, 2.4, 0.2, "0.85 근처 밀집, 문장 구분 불가", "cap", size=9)
vy = 3.7
text(s, cols3[2], vy, 1.2, 0.22, "센터링 후", "cap", size=10)
rect(s, cols3[2] + 1.25, vy + 0.06, 2.4, 0.1, fill=LINE)
rect(s, cols3[2] + 1.25 + 2.4 * 0.33, vy + 0.02, 2.4 * 0.17, 0.18, fill=FOREST)
text(s, cols3[2] + 1.25, vy + 0.25, 2.4, 0.2, "0.33~0.50 구간 점수 스케일", "cap", size=9)
text(s, cols3[2], 4.4, gw, 2.0,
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
table(s, X0, 1.95, [1.55, 2.75, 3.3, R - X0 - 7.6], rows, size=10, row_h=0.41)

prs.save(OUT)
print("saved", OUT, len(prs.slides), "slides")
