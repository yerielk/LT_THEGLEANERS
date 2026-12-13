import { describe, it, expect } from "vitest";
import { extractIntentTags, extractTagsFromText, resolveReasons, TAGS } from "../src/lib/recommendation/tags";
import { queryTagWeights } from "../src/lib/recommendation/search-tags";

const keys = (text: string) => extractTagsFromText(text).map((m) => m.key).sort();

describe("tag extraction from free text", () => {
  it("does not match a short Korean word inside a longer one", () => {
    expect(keys("무라카미 하루키")).toEqual([]);
    expect(keys("잡지 편집자의 집착과 집단 모집")).toEqual([]);
    expect(keys("잔소리 많은 사람")).toEqual([]);
    expect(keys("가사노동에 지친 날")).not.toContain("lyrics");
    expect(keys("대사관에서 일하는 외교관")).not.toContain("great_dialogue");
    expect(keys("서울시 문화행사")).not.toContain("city");
    expect(keys("작은 몸짓을 모았습니다")).not.toContain("body");
  });

  it("does not match a noun that reads as another word in the sentence", () => {
    expect(keys("자연스럽게 웃는 얼굴")).not.toContain("nature_bond");
    expect(keys("자연히 알게 된다")).not.toContain("nature_bond");
    expect(keys("그는 화가 났다")).not.toContain("art_making");
    expect(keys("서로를 대하는 태도")).not.toContain("long_haul");
  });

  it("does not take everyday words in synopses for themes", () => {
    expect(keys("몸을 숨기던 킴은 끝내 납치되고")).not.toContain("body");
    expect(keys("어느 날 낯선 여자 폭스가 나타나")).not.toContain("alienation");
    expect(keys("사촌의 집에 머물던 에드먼드와 루시")).not.toContain("belonging");
    expect(keys("죽은 시인의 사회 [대학로]")).not.toContain("school");
    expect(keys("현재는 대학에서 문학을 가르치고 있다")).not.toContain("school");
    expect(keys("옆집에 대학생 사교클럽이 들어오고")).toContain("school");
  });

  it("matches a Korean word carrying two particles", () => {
    expect(keys("혼자만의 시간")).toContain("solitude");
    expect(keys("바다에서도 기억에는")).toEqual(["memory", "sea"]);
  });

  it("still matches Korean words followed by particles and endings", () => {
    expect(keys("아련한 기억이 오래 남는 영화")).toEqual(["lingering_emotion", "memory", "wistful"]);
    expect(keys("고향에 돌아가는 길")).toContain("belonging");
    expect(keys("몽환적인 사운드")).toEqual(["dreamy", "sonic_texture"]);
    expect(keys("부모님과 친구들")).toEqual(["family", "friendship"]);
    expect(keys("불안감이 감도는")).toContain("unsettling");
    expect(keys("열린 결말이 좋았다")).toContain("ambiguity");
    expect(keys("비 오는 날의 서울에서")).toEqual(["city", "rain"]);
    expect(keys("첫사랑을 떠올리게 하는")).toContain("love");
  });

  it("does not take common English words for themes", () => {
    expect(keys("He left the company after five years")).toEqual([]);
    expect(keys("A close call for the characters")).toEqual([]);
    expect(keys("A woman takes a poetry class")).not.toContain("class");
    expect(keys("Customers travel back until their coffee goes cold")).not.toContain("cold");
    expect(keys("A writer falls for an AI operating system")).not.toContain("society");
    expect(keys("Piecing him together from home video")).not.toContain("belonging");
  });

  it("matches multi-word keys and specific English phrases", () => {
    expect(keys("lingering_emotion")).toEqual(["lingering_emotion"]);
    expect(keys("a story about social class")).toContain("class");
    expect(keys("a slow burn about the passage of time")).toEqual(["slow_burn", "time"]);
  });

  it("does not match performance blurbs that use 호흡 and 해석 in their everyday sense", () => {
    expect(keys("두 배우가 호흡을 맞춘 무대")).not.toContain("slow_burn");
    expect(keys("고전을 새로운 해석으로")).not.toContain("ambiguity");
  });

  it("accepts tag keys as reasons whatever the matcher does", () => {
    expect(resolveReasons(["time", "cold"]).map((m) => m.key)).toEqual(["time", "cold"]);
  });
});

describe("tag extraction from what a person asks for", () => {
  const intent = (text: string) => extractIntentTags(text).map((m) => m.key).sort();

  it("takes a tag's own name, even a common word", () => {
    expect(intent("class")).toEqual(["class"]);
    expect(intent("cold class")).toEqual(["class", "cold"]);
    expect(intent("lingering emotion")).toEqual(["lingering_emotion"]);
  });

  it("takes the label people see over a synonym inside it", () => {
    expect(intent("다정한")).toEqual(["tender"]);
    expect(intent("지나간 시대")).toEqual(["past_era"]);
    expect(intent("다정한 영화, 지나간 시대의 도시")).toEqual(["city", "past_era", "tender"]);
  });

  it("resolves every tag's Korean and English label to that tag", () => {
    for (const t of TAGS) {
      expect(intent(t.ko), t.ko).toContain(t.key);
      expect(intent(t.en), t.en).toContain(t.key);
    }
  });

  it("still finds synonyms, and still reads prose strictly", () => {
    expect(intent("아련한 기억")).toEqual(["memory", "wistful"]);
    expect(keys("their coffee goes cold")).toEqual([]);
  });

  it("weighs every named tag fully in search and in reasons", () => {
    const weights = queryTagWeights("cold class", 0.62);
    expect([weights.get("cold"), weights.get("class")]).toEqual([1, 1]);
    const tender = queryTagWeights("다정한", 0.62);
    expect(tender.get("tender")).toBe(1);
    expect(tender.get("warm")).toBeLessThan(1);
    expect(resolveReasons(["다정한 시선이 좋았다"]).map((m) => m.key)).toEqual(["tender"]);
  });
});
