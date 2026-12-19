import { Link } from "next-view-transitions";
import type { CSSProperties } from "react";
import { homePicks } from "@/lib/services/home";
import { allWorks } from "@/lib/services/works";
import { canUseAgentLab, webActor } from "@/lib/services/web-actor";
import { MEDIUM_PLURAL } from "@/components/WorkCover";
import { WorkImage } from "@/components/WorkImage";
import { HangRow } from "@/components/HangRow";
import { WorkCarousel } from "@/components/WorkCarousel";
import { TAGS } from "@/lib/recommendation/tags";
import { wallFor } from "@/lib/design";
import { coverTheme } from "@/lib/curation/cover-theme";
import { CurationCover } from "@/components/CurationCover";
import { MoodIndex } from "@/components/home/MoodIndex";
import { McpLink } from "@/components/home/McpLink";
import { mcpOAuthEnabled, mcpOAuthResource } from "@/lib/deployment";
import { ShieldCheck } from "lucide-react";
import { SpotlightTour } from "@/components/tour/SpotlightTour";
import { homeTour } from "@/lib/tour/steps";

export const dynamic = "force-dynamic";

/** Mood contents for the home page. Colours are deep, saturated spines picked to read as one shelf. */
const MOODS: { key: string; en: string; color: string }[] = [
  { key: "longing", en: "longing", color: "#C8303B" },
  { key: "memory", en: "memory", color: "#B97A12" },
  { key: "solitude", en: "solitude", color: "#1B4DBF" },
  { key: "lingering_emotion", en: "lingering", color: "#0E7CC0" },
  { key: "restrained_expression", en: "restrained", color: "#5F5B54" },
  { key: "dreamy", en: "dreamy", color: "#5236A8" },
  { key: "grief", en: "grief", color: "#141414" },
  { key: "belonging", en: "belonging", color: "#17573A" },
];
const HANG = ["w_film_mood_for_love", "w_album_blue", "w_book_never_let_me_go", "w_film_past_lives", "w_album_pink_moon", "w_book_human_acts", "w_film_aftersun", "w_album_carrie_lowell", "w_book_kitchen", "w_film_perfect_days"];
const HANG_H: Record<string, number> = { FILM: 340, BOOK: 290, ALBUM: 220, SERIES: 180 };

export default async function Home() {
  const actor = await webActor();
  const [{ pick, popular, works: recommendedWorks, personalised }, works] = await Promise.all([homePicks(actor), allWorks()]);
  const byId = new Map(works.map((w) => [w.id, w]));
  const counts = (["FILM", "SERIES", "BOOK", "ALBUM"] as const).map((m) => ({ m, n: works.filter((w) => w.medium === m).length }));

  return (
    <>
      <section className="entrance">
        <div className="wrap">
          <div className="entrance-top"><span>Lecta, by THE GLEANERS</span><span>Opening curation, autumn 2026</span></div>
          <div className="entrance-head">
            <h1 className="mega">The things<br />we keep.</h1>
            <div className="entrance-sub">
              <div className="entry">
                <p className="entry-word">선집 <span lang="zh-Hant">選集</span></p>
                <p className="entry-pos">명사 | <span lang="en">anthology; selected works</span></p>
                <p className="lede">마음에 남은 것들을 골라 엮은 기록에서 시작되는 새로운 취향의 발견.</p>
              </div>
              <div style={{ display: "flex", gap: 22, alignItems: "center", flexWrap: "wrap" }}>
                <Link className="btn" href="/discover" data-tour="home-entrance">Explore the collection</Link>
                <Link className="btn-ghost" href="/exhibitions/new" data-tour="home-entrance">Make a curation</Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {pick && (() => {
        const wall = { ...wallFor(pick.number), ...coverTheme(pick.number, pick.items.map((i) => i.work)) };
        return (
          <section className="panorama" aria-labelledby="pick-title" style={{ "--room": wall.hex, "--room-ink": wall.ink } as CSSProperties}>
            <div className="wrap panorama-head">
              <div>
                <p className="panorama-kicker">{personalised ? "취향에 맞춘 추천 큐레이션" : "오늘의 추천 큐레이션"} / Room {String(pick.number).padStart(2, "0")}</p>
                <h2 id="pick-title" className="room-title">{pick.title}</h2>
              </div>
              <div className="panorama-sub">
                {pick.description && <p className="room-desc" style={{ margin: 0 }}>{pick.description}</p>}
                <p className="panorama-meta">Curated by {pick.curationData?.curator || pick.ownerName} / {pick.items.length} works</p>
                <Link className="room-enter" href={`/exhibitions/${pick.id}`} style={{ viewTransitionName: `room-${pick.id}` }}>Enter the room</Link>
              </div>
            </div>
            <WorkCarousel items={pick.items} label={`${pick.title}의 작품들`} />
          </section>
        );
      })()}

      <section className="home-works" aria-labelledby="home-works-title">
        <div className="wrap rooms-head" data-tour="home-picks">
          <h2 id="home-works-title" className="h2">{personalised ? "취향에 맞을 만한 작품" : "지금 벽에 걸린 작품"}</h2>
          {personalised ? <span className="caption">고른 작품과 좋아요를 바탕으로 골랐어요</span> : actor.userId ? <Link className="btn-ghost" href="/welcome?next=/" data-tour="home-choose">좋아하는 작품 고르기</Link> : null}
        </div>
        <HangRow tourTarget="home-picks">
          {(recommendedWorks ?? HANG.map((id) => byId.get(id)).filter((w) => !!w)).map((w) => (
            <Link key={w!.id} href={`/works/${w!.id}`} style={{ height: HANG_H[w!.medium] ?? 240 }} aria-label={`${w!.title}, details`}>
              <span style={{ display: "block", height: "100%", aspectRatio: w!.artwork ? `${w!.artwork.width} / ${w!.artwork.height}` : undefined }}>
                <WorkImage work={w!} eager />
              </span>
            </Link>
          ))}
        </HangRow>
      </section>

      {popular.length > 0 && (
        <section className="popular wrap" aria-labelledby="popular-title">
          <div className="rooms-head">
            <h2 id="popular-title" className="h2">인기 큐레이션</h2>
            <Link className="btn-ghost" href="/curations">큐레이션 모두 보기</Link>
          </div>
          <div className="popular-grid">
            {popular.map((ex) => {
              const wall = coverTheme(ex.number, ex.items.map((i) => i.work));
              return (
                <Link key={ex.id} href={`/exhibitions/${ex.id}`} className="popular-card" style={{ "--room": wall.hex, "--room-ink": wall.ink } as CSSProperties}>
                  <CurationCover number={ex.number} title={ex.title} works={ex.items} cover={ex.curationData?.coverPage} curator={ex.curationData?.curator || ex.ownerName} receipt />
                  <span className="popular-title">{ex.title}</span>
                  <span className="caption">Curated by {ex.curationData?.curator || ex.ownerName} / {ex.items.length} works</span>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      <section className="moods-band wrap">
        <div className="rooms-head" style={{ marginBottom: 0 }}>
          <h2 className="h2">Browse by mood</h2>
          <div className="media-index">{counts.map(({ m, n }) => <Link key={m} href={`/discover?medium=${m}`}>{MEDIUM_PLURAL[m]}<sup>{n}</sup></Link>)}</div>
        </div>
        <MoodIndex moods={MOODS.map(({ key, en, color }) => {
          const t = TAGS.find((x) => x.key === key)!;
          const tagged = works.filter((w) => w.tagKeys.includes(key));
          const picks = [...tagged.filter((w) => w.artwork), ...tagged.filter((w) => !w.artwork)].slice(0, 3);
          return {
            key, en, color, ko: t.ko, count: tagged.length,
            href: `/discover?q=${encodeURIComponent(t.ko)}`,
            works: picks.map((w, i) => (
              <Link key={w.id} href={`/works/${w.id}`} aria-label={`${w.title}, details`} style={{ height: [150, 124, 100][i] }}>
                <span style={{ display: "block", height: "100%", aspectRatio: w.artwork ? `${w.artwork.width} / ${w.artwork.height}` : "2 / 3" }}><WorkImage work={w} /></span>
              </Link>
            )),
          };
        })} />
      </section>

      <section className="wrap agents" id="agents" aria-labelledby="agents-title">
        <div className="agents-head">
          <h2 id="agents-title" className="h2">Your taste, readable by the AI you choose.</h2>
          <div className="agents-copy" data-tour="home-ai">
            {mcpOAuthEnabled() ? (
              <>
                <p>Claude나 ChatGPT의 커넥터에 이 링크만 붙여 넣으세요.<br />Lecta가 열리고, 로그인해서 허용하면 바로 연결돼요.<br />키를 따로 만들 필요 없어요.</p>
                <McpLink url={mcpOAuthResource()} />
              </>
            ) : (
              <p>Lecta와 AI는 양쪽으로 이어져요.<br />AI는 내 취향을 읽어 가고, 대화에서 고른 작품은 내가 승인하면 다시 Lecta에 담겨요.</p>
            )}
            <div className="agents-links">
              {!mcpOAuthEnabled() && <Link href="/me/account">MCP 키 만들기</Link>}
              {canUseAgentLab(actor) && <Link href="/agent-lab">Agent lab</Link>}
            </div>
          </div>
        </div>
        <div className="agents-map">
          <div className="agents-side">
            <p className="agents-kicker">Lecta</p>
            <p className="agents-name">My Rooms</p>
            <div className="agents-shelf">
              {HANG.slice(0, 4).map((id) => byId.get(id)).filter((w) => !!w).map((w) => (
                <span key={w!.id} style={{ aspectRatio: w!.artwork ? `${w!.artwork.width} / ${w!.artwork.height}` : "2 / 3" }}><WorkImage work={w!} /></span>
              ))}
            </div>
          </div>
          <div className="agents-flows">
            <div className="agents-flow to-ai">
              <p className="agents-flow-title">취향을 읽어 가요</p>
              <span className="agents-arrow" aria-hidden />
              <p>좋아요, 고른 작품, 큐레이션을 읽고 다른 매체의 작품을 찾아요.</p>
              <code>recommend_for_me / find_related_works / search_works</code>
            </div>
            <div className="agents-flow to-lecta">
              <p className="agents-flow-title">Lecta에 담아 와요</p>
              <span className="agents-arrow" aria-hidden />
              <p>대화하다 고른 작품을 보관함이나 큐레이션에 저장해요.</p>
              <p className="agents-approve"><ShieldCheck size={15} strokeWidth={1.6} aria-hidden />매번 내가 승인해요</p>
              <code>save_to_library / add_to_exhibition / create_exhibition_draft</code>
            </div>
          </div>
          <div className="agents-side agents-chat">
            <p className="agents-kicker">Claude</p>
            <p className="agents-name">AI</p>
            <div className="agents-line you"><span>You</span><p>&ldquo;애프터썬 같은 여운의 책 있을까?&rdquo;</p></div>
            <div className="agents-line ai"><span>Claude</span><p>My Rooms에 있는 애프터썬, 화양연화를 보니 조용한 상실을 좋아하시네요. 《스토너》를 추천해요.</p></div>
            <div className="agents-line you"><span>You</span><p>&ldquo;좋아, 보관함에 담아 줘.&rdquo;</p></div>
          </div>
        </div>
      </section>
      {actor.userId && <SpotlightTour key={actor.userId} tourId="home" userId={actor.userId} steps={homeTour({ personalised, mcpOAuth: mcpOAuthEnabled() })} />}
    </>
  );
}
