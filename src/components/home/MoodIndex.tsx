"use client";
import { useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "next-view-transitions";

export type MoodEntry = { key: string; ko: string; en: string; count: number; color: string; href: string; works: ReactNode };

/** Magazine-style contents list: hovering or focusing a mood opens its colour spread on the right. */
export function MoodIndex({ moods }: { moods: MoodEntry[] }) {
  const [active, setActive] = useState(0);
  const mood = moods[active];
  const total = String(moods.length).padStart(2, "0");
  return (
    <div className="mood-index">
      <ol className="mood-toc">
        {moods.map((m, i) => (
          <li key={m.key}>
            <Link href={m.href} className={i === active ? "on" : undefined} style={{ "--mood": m.color } as CSSProperties}
              aria-current={i === active ? "true" : undefined}
              onMouseEnter={() => setActive(i)} onFocus={() => setActive(i)}>
              <span className="mood-no">{String(i + 1).padStart(2, "0")}</span>
              <span className="mood-ko">{m.ko}<em lang="en">{m.en}</em></span>
              <span className="mood-n">{m.count}</span>
            </Link>
          </li>
        ))}
      </ol>
      <div className="mood-spread" style={{ "--mood": mood.color } as CSSProperties} aria-live="polite">
        <div className="mood-spread-top"><span>Lecta / Moods</span><span>{String(active + 1).padStart(2, "0")} / {total}</span></div>
        <p className="mood-spread-word" lang="en" key={mood.key}>{mood.en}</p>
        <div className="mood-spread-bot">
          <div className="mood-spread-works" key={`w-${mood.key}`}>{mood.works}</div>
          <Link href={mood.href} className="mood-spread-all">{mood.count} works 모두 보기</Link>
        </div>
      </div>
    </div>
  );
}
