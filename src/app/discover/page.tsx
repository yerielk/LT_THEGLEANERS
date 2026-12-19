import type { Metadata } from "next";
import { TAGS, TAG_BY_KEY, TAG_CATEGORIES } from "@/lib/recommendation/tags";
import { MEDIA, type Medium } from "@/lib/media";
import { GENRE_BY_KEY, genresFor } from "@/lib/genres";
import { DiscoverClient } from "./DiscoverClient";
import { SearchTabs } from "@/components/SearchTabs";
import { SpotlightTour } from "@/components/tour/SpotlightTour";
import { DISCOVER_TOUR } from "@/lib/tour/steps";
import { webActor } from "@/lib/services/web-actor";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "작품 검색" };

export default async function DiscoverPage({ searchParams }: { searchParams: Promise<{ medium?: string; q?: string; tag?: string; genre?: string }> }) {
  const [sp, actor] = await Promise.all([searchParams, webActor()]);
  const q = typeof sp.q === "string" ? sp.q.slice(0, 80) : "";
  const initialMedium: Medium = MEDIA.find((medium) => medium === sp.medium) ?? "FILM";
  const initialTag = typeof sp.tag === "string" && sp.tag in TAG_BY_KEY ? sp.tag : "";
  const initialGenre = typeof sp.genre === "string" && GENRE_BY_KEY[sp.genre]?.media.includes(initialMedium) ? sp.genre : "";
  const genresByMedium = Object.fromEntries(MEDIA.map((m) => [m, genresFor(m).map((g) => ({ key: g.key, ko: g.ko }))]));
  const tagLabels = Object.fromEntries(TAGS.map((tag) => [tag.key, tag.ko]));
  const tagGroups = TAG_CATEGORIES.map((c) => ({ key: c.key, ko: c.ko, tags: TAGS.filter((t) => t.category === c.key).map((t) => ({ key: t.key, ko: t.ko })) }));
  return (
    <>
      <header className="wrap page-head discover-head">
        <div>
          <SearchTabs active="works" query={q} />
          <h1 className="display">Browse<br />what stays.</h1>
        </div>
        <p className="lede" style={{ margin: 0 }}>영화와 시리즈, 책과 앨범을 한 컬렉션에서 둘러보고 마음이 가는 작품에 + 를 눌러 담으면, 그대로 나의 전시실이 됩니다.</p>
      </header>
      <DiscoverClient initial={[]} initialMedium={initialMedium} initialQ={q} initialTag={initialTag} initialGenre={initialGenre} genresByMedium={genresByMedium} tagLabels={tagLabels} tagGroups={tagGroups} mode="works" />
      {actor.userId && <SpotlightTour key={actor.userId} tourId="discover" userId={actor.userId} steps={DISCOVER_TOUR} />}
    </>
  );
}
