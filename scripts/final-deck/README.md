# Lecta 최종 발표 덱 빌드

결과물: `docs/Lecta_최종발표.pptx` (16:9, 13.333 x 7.5 in, 본편 18장 + Appendix 5장)

```bash
pip install python-pptx qrcode pillow lxml
python3 scripts/final-deck/assets.py --fonts <Sacramento.ttf, DMSerifDisplay.ttf가 있는 폴더>  # 이미지 자산 (이미 커밋돼 있으면 생략 가능)
python3 scripts/final-deck/build.py         # pptx 생성
python3 scripts/final-deck/check_text.py docs/Lecta_최종발표.pptx  # 금지 기호, 금지 문구 0건 검사
```

- 숫자와 사실의 기준: `docs/Lecta_최종발표_통합맥락.md`
- 이미지: `docs/img/final-deck/` (webp를 PNG로 변환, 섹션 아치 크롭, 필기체 단어, Lecta 워드마크, QR)
- 필기체 단어, 로고, 사진, QR만 이미지이고 제목, 본문, 표, 차트 막대는 모두 편집 가능한 텍스트와 도형입니다.
- 글꼴: Pretendard (Light, Regular, Medium, SemiBold). 발표 PC에 Pretendard가 없으면 PowerPoint가 시스템 한글 글꼴(맥은 Apple SD Gothic Neo)로 대체합니다.
