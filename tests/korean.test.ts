import { describe, it, expect } from "vitest";
import { josa, withJosa, endsWithBatchim } from "../src/lib/korean";

describe("josa", () => {
  it("follows the final consonant of Hangul", () => {
    expect(withJosa("가족", "와/과")).toBe("가족과");
    expect(withJosa("기억", "와/과")).toBe("기억과");
    expect(withJosa("애도", "와/과")).toBe("애도와");
    expect(withJosa("느린", "은/는")).toBe("느린은");
    expect(withJosa("책", "을/를")).toBe("책을");
    expect(withJosa("시리즈", "을/를")).toBe("시리즈를");
    expect(withJosa("앨범", "이/가")).toBe("앨범이");
    expect(withJosa("서울", "으로/로")).toBe("서울로");
    expect(withJosa("집", "으로/로")).toBe("집으로");
  });
  it("skips closing quotes and punctuation", () => {
    expect(josa('"네 세대에 걸친 한 가족의 버티기."', "와/과")).toBe("와");
    expect(josa('"훔친 것들로 이루어진 한 가족."', "은/는")).toBe("은");
    expect(josa("「Pachinko」", "을/를")).toBe("를");
  });
  it("guesses Latin and digits by how they are read", () => {
    expect(josa("Pachinko", "을/를")).toBe("를");
    expect(josa("Breaking Bad", "을/를")).toBe("를"); // 배드
    expect(josa("Kid A", "이/가")).toBe("가");
    expect(josa("melancholy", "와/과")).toBe("와");
    expect(josa("Interstellar", "은/는")).toBe("는"); // 인터스텔라
    expect(josa("Drive My Car", "와/과")).toBe("와");
    expect(josa("In the Mood for Love", "와/과")).toBe("와"); // 러브
    expect(josa("Normal People", "은/는")).toBe("은"); // 피플
    expect(josa("Burning", "을/를")).toBe("을"); // 버닝
    expect(josa("Her", "은/는")).toBe("는");
    expect(josa("1988", "은/는")).toBe("은");
    expect(josa("2046", "은/는")).toBe("은");
    expect(josa("1Q84", "은/는")).toBe("는");
  });
  it("falls back to the vowel form with nothing to decide by", () => {
    expect(endsWithBatchim("🌙🚗")).toBeNull();
    expect(josa("🌙🚗", "와/과")).toBe("와");
    expect(josa("", "은/는")).toBe("는");
  });
});
