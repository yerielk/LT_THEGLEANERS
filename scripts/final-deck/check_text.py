"""생성된 pptx의 모든 텍스트 XML(슬라이드, 노트, 레이아웃, 마스터, 문서 속성)에서
금지 기호와 금지 문구가 0건인지 검사한다. 하나라도 나오면 종료 코드 1.

  python3 scripts/final-deck/check_text.py docs/Lecta_최종발표.pptx
"""
import html
import re
import sys
import zipfile

FORBIDDEN_CHARS = {
    "\u2014": "엠대시",
    "\u2013": "엔대시",
    "\u2015": "가로 막대",
    "\u00b7": "가운뎃점",
    "\u2027": "하이픈 점",
    "\u30fb": "가타카나 가운뎃점",
    "\uff65": "반각 가운뎃점",
    "\u2219": "불릿 연산자",
    "\u22c5": "점 연산자",
    "\u2022": "둥근 불릿",
    "\u25cf": "검은 원",
    "\u25cb": "흰 원",
    "\u25e6": "흰 불릿",
    "\u2043": "하이픈 불릿",
}
EMOJI = re.compile("[\U0001F000-\U0001FAFF\u2600-\u27BF\uFE0F\u200D]")
FORBIDDEN_PHRASES = [
    "단순한", "을 넘어", "를 넘어", "에 그치지 않고", "혁신적", "압도적", "완벽한", "진정한", "본질적",
    "차세대", "패러다임", "시너지", "생태계", "게임 체인저", "획기적", "매끄러운", "직관적", "강력한",
    "핵심은 바로", "바로 이것입니다", "그 해답은", "지금 바로 경험해 보세요", "실현합니다", "극대화합니다",
]

PREDICATE = re.compile(r"(합니다|했습니다|입니다|됩니다|있습니다|없습니다)")
LABEL = re.compile(r"(문제|해결|원인|결과|기존|개선)\s*:")
SPACING = re.compile(r" [,:)\]]|[(\[] |\S {2,}\S|\s$|^\s")


def texts(path):
    with zipfile.ZipFile(path) as z:
        for name in z.namelist():
            if name.endswith(".xml") and (name.startswith("ppt/") or name.startswith("docProps/")):
                xml = z.read(name).decode("utf-8")
                runs = re.findall(r"<a:t>([^<]*)</a:t>", xml)
                attrs = re.findall(r'(?:descr|title|name)="([^"]*)"', xml)
                props = re.findall(r">([^<>]+)<", xml) if name.startswith("docProps/") else []
                for t in runs + attrs + props:
                    yield name, html.unescape(t)


def main(path):
    problems = []
    n = 0
    for name, t in texts(path):
        n += 1
        for ch, label in FORBIDDEN_CHARS.items():
            if ch in t:
                problems.append((name, label, t))
        if EMOJI.search(t):
            problems.append((name, "이모지", t))
        if name.startswith("ppt/slides/slide"):
            if PREDICATE.search(t):
                problems.append((name, "서술어 종결", t))
            if LABEL.search(t):
                problems.append((name, "텍스트 라벨", t))
            if SPACING.search(t):
                problems.append((name, "기호 앞뒤 공백", t))
        for ph in FORBIDDEN_PHRASES:
            if ph in t:
                problems.append((name, f"금지 문구 '{ph}'", t))
    print(f"검사한 텍스트 조각: {n}개")
    if problems:
        for name, label, t in problems:
            print(f"[{label}] {name}: {t}")
        print(f"위반 {len(problems)}건")
        sys.exit(1)
    print("위반 0건: 엠대시, 엔대시, 가운뎃점, 불릿 기호, 이모지, 금지 문구, 서술어 종결, 텍스트 라벨, 기호 앞뒤 공백 없음")


if __name__ == "__main__":
    main(sys.argv[1])
