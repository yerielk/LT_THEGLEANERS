"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "next-view-transitions";
import { CurationCover, curationDisplayTitle } from "@/components/CurationCover";
import { CurationWorkShelf } from "@/components/CurationWorkShelf";
import { WorkImage } from "@/components/WorkImage";
import type { CoverWork } from "@/components/WorkCover";
import type { CoverLike } from "@/lib/curation/card-cover";
import { CurationWorkPreviews } from "./CurationSearchResults";

type IncludedWork = { workId: string; work: CoverWork & { id: string } };
type PopularCuration = { id: string; number: number; title: string; description: string | null; ownerName: string; updatedAt: string; items: IncludedWork[]; cover?: CoverLike };
type Payload = { curations: PopularCuration[]; popularIds: string[]; suggestedIds: string[] };

function isPopular(value: unknown): value is PopularCuration {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  if (typeof item.id !== "string" || typeof item.number !== "number" || typeof item.title !== "string" ||
      !(item.description === null || typeof item.description === "string") || typeof item.ownerName !== "string" ||
      typeof item.updatedAt !== "string" || !Array.isArray(item.items)) return false;
  return item.items.every((entry) => {
    if (!entry || typeof entry !== "object") return false;
    const link = entry as Record<string, unknown>;
    if (typeof link.workId !== "string" || !link.work || typeof link.work !== "object") return false;
    const work = link.work as Record<string, unknown>;
    return typeof work.id === "string" && typeof work.title === "string" && typeof work.creator === "string" &&
      typeof work.medium === "string" && (typeof work.coverTone === "string" || work.coverTone === null);
  });
}

function isPayload(value: unknown): value is Payload {
  if (!value || typeof value !== "object") return false;
  const data = value as Record<string, unknown>;
  return Array.isArray(data.curations) && data.curations.every(isPopular) &&
    Array.isArray(data.popularIds) && data.popularIds.every((id) => typeof id === "string") &&
    Array.isArray(data.suggestedIds) && data.suggestedIds.every((id) => typeof id === "string");
}

function PopularCurationCard({ item, expanded, hoverSupported, listLayout, onToggle, onEnter, onLeave, cardRef }: {
  item: PopularCuration;
  expanded: boolean;
  hoverSupported: boolean;
  listLayout: boolean;
  onToggle: () => void;
  onEnter: () => void;
  onLeave: () => void;
  cardRef: (element: HTMLElement | null) => void;
}) {
  const [hoveredWorkIndex, setHoveredWorkIndex] = useState<number | null>(null);
  const workCount = item.items.length;

  const face = <>
    <CurationCover number={item.number} title={item.title} works={item.items} cover={item.cover} curator={item.ownerName} className="curation-popular-cover" />
    <span className={`curation-popular-caption${listLayout ? " curation-search-copy" : ""}`}>
      <span className="curation-popular-name">{curationDisplayTitle(item.title)}</span>
      {listLayout && item.description && <span className="curation-search-description curation-popular-description">{item.description}</span>}
      {!listLayout && item.description && <span className="curation-popular-lede">{item.description}</span>}
      <span className="curation-popular-meta">{item.ownerName !== "unknown" ? `${item.ownerName} / ` : ""}{item.items.length} works</span>
    </span>
  </>;

  return <article
    ref={cardRef}
    className={`curation-popular-item${expanded ? " is-expanded" : ""}${listLayout ? " curation-search-card is-row-layout" : ""}`}
    onMouseEnter={hoverSupported && item.items.length ? onEnter : undefined}
    onMouseLeave={hoverSupported && item.items.length ? () => {
      setHoveredWorkIndex(null);
      onLeave();
    } : undefined}
    onFocus={hoverSupported && item.items.length ? onEnter : undefined}
    onBlur={hoverSupported && item.items.length ? (event) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onLeave();
    } : undefined}
  >
    {hoverSupported && !listLayout
      ? <div className="curation-popular-face curation-popular-hover-face">
          <span className="curation-popular-cover-stage">
            <Link className="curation-popular-cover-link" href={`/exhibitions/${item.id}`} aria-label={`${curationDisplayTitle(item.title)}, curation`}>
              <CurationCover number={item.number} title={item.title} works={item.items} cover={item.cover} curator={item.ownerName} className="curation-popular-cover" />
            </Link>
            <span className="curation-popular-panorama" role="group" aria-label="Works in this curation">
              <span className={`curation-popular-panorama-artwork-layer${hoveredWorkIndex !== null ? " has-selection" : ""}`}>
                {item.items.map(({ workId, work }, index) => {
                  const selected = index === hoveredWorkIndex;
                  const layoutIndex = hoveredWorkIndex ?? (workCount - 1) / 2;
                  const relative = workCount > 1 ? (index - layoutIndex) / (workCount - 1) : 0;
                  const spread = relative * 64;
                  const arcDrop = relative * relative * 8;
                  return <span
                    key={workId}
                    className={`curation-popular-panorama-work${selected ? " is-active" : ""}`}
                    style={{ left: `calc(50% + ${spread}%)`, top: selected ? "36%" : "43%", width: selected ? "50%" : "32%", height: selected ? "56%" : "48%", transform: `translate(-50%, ${arcDrop}cqw) rotate(${relative * 6}deg)`, zIndex: selected ? workCount + 1 : index + 1 }}
                    aria-hidden="true"
                  ><WorkImage work={work} mini /></span>;
                })}
              </span>
              <span className="curation-popular-panorama-hit-map" role="group" aria-label="Works in this curation">
                {item.items.map(({ workId, work }, index) => {
                  const originalRelative = workCount > 1 ? (index - (workCount - 1) / 2) / (workCount - 1) : 0;
                  const hitWidth = workCount > 1 ? Math.min(32, 64 / (workCount - 1)) : 32;
                  return <Link
                    key={workId}
                    className="curation-popular-panorama-work-target"
                    href={`/works/${workId}`}
                    tabIndex={expanded ? undefined : -1}
                    aria-label={`${work.title}, details`}
                    style={{ left: `calc(50% + ${originalRelative * 64}%)`, width: `${hitWidth}%` }}
                    onPointerEnter={(event) => { if (event.pointerType === "mouse") setHoveredWorkIndex(index); }}
                    onPointerLeave={(event) => {
                      if (event.pointerType === "mouse") {
                        const next = event.relatedTarget;
                        if (!(next instanceof Element && next.closest(".curation-popular-panorama-work-target"))) setHoveredWorkIndex(null);
                      }
                    }}
                    onFocus={() => setHoveredWorkIndex(index)}
                    onBlur={(event) => {
                      if (!event.currentTarget.parentElement?.contains(event.relatedTarget as Node | null)) setHoveredWorkIndex(null);
                    }}
                  ><span aria-hidden="true" /></Link>;
                })}
              </span>
            </span>
          </span>
          <span className={`curation-popular-caption${listLayout ? " curation-search-copy" : ""}`}>
            <Link href={`/exhibitions/${item.id}`} className="curation-popular-name">{curationDisplayTitle(item.title)}</Link>
            {item.description && <span className="curation-popular-lede">{item.description}</span>}
            <span className="curation-popular-meta">{item.ownerName !== "unknown" ? `${item.ownerName} / ` : ""}{item.items.length} works</span>
          </span>
        </div>
      : hoverSupported || listLayout
      ? <Link className={`curation-popular-face${listLayout ? " curation-search-main" : ""}`} href={`/exhibitions/${item.id}`}>{face}</Link>
      : <button className={`curation-popular-face${listLayout ? " curation-search-main" : ""}`} type="button" aria-expanded={expanded} onClick={onToggle}>{face}</button>}
    {listLayout && item.items.length > 0 && <CurationWorkPreviews
      works={item.items}
      hrefForWork={(workId) => `/works/${workId}`}
      ariaLabel="Included works"
      className="curation-popular-expanded-works"
    />}
  </article>;
}

function CurationRow({ title, items, onMore, moreLabel = "더보기", hoverSupported = false, listLayout = false }: {
  title: string;
  items: PopularCuration[];
  onMore?: () => void;
  moreLabel?: string;
  hoverSupported?: boolean;
  listLayout?: boolean;
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [columns, setColumns] = useState(4);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const worksRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef(new Map<string, HTMLElement>());
  const clearCloseTimer = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  };
  const scheduleClose = () => {
    clearCloseTimer();
    closeTimer.current = setTimeout(() => setExpandedId(null), 180);
  };
  const showItem = (id: string) => {
    clearCloseTimer();
    setExpandedId(id);
  };
  useEffect(() => () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
  }, []);
  useLayoutEffect(() => {
    const updateColumns = () => setColumns(window.matchMedia("(max-width: 480px)").matches ? 2 : window.matchMedia("(max-width: 760px)").matches ? 3 : 4);
    updateColumns();
    window.addEventListener("resize", updateColumns);
    return () => window.removeEventListener("resize", updateColumns);
  }, []);
  const expandedIndex = items.findIndex((item) => item.id === expandedId);
  const expandedItem = items[expandedIndex] ?? null;

  useLayoutEffect(() => {
    const shell = shellRef.current;
    const panel = worksRef.current;
    const card = expandedId ? cardRefs.current.get(expandedId) : null;
    if (!shell || !panel || !card) return;

    const alignPanel = () => {
      panel.style.transform = "translateX(0px)";
      const panelRect = panel.getBoundingClientRect();
      const cardRect = card.getBoundingClientRect();
      const shellRect = shell.getBoundingClientRect();
      const visibleLeft = shellRect.left + shell.clientLeft;
      const visibleRight = visibleLeft + shell.clientWidth;
      const visibleWidth = shell.clientWidth;
      const cardCenter = cardRect.left + cardRect.width / 2;
      let targetLeft = cardCenter - panelRect.width / 2;

      if (panelRect.width > visibleWidth) {
        targetLeft = visibleLeft;
      } else {
        if (cardCenter < visibleLeft + visibleWidth * 0.34) targetLeft = cardRect.left;
        else if (cardCenter > visibleLeft + visibleWidth * 0.66) targetLeft = cardRect.right - panelRect.width;
        targetLeft = Math.max(visibleLeft, Math.min(targetLeft, visibleRight - panelRect.width));
      }
      panel.style.transform = `translateX(${targetLeft - panelRect.left}px)`;
    };

    alignPanel();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(alignPanel);
    observer?.observe(shell);
    observer?.observe(panel);
    observer?.observe(card);
    shell.addEventListener("scroll", alignPanel, { passive: true });
    window.addEventListener("resize", alignPanel);
    return () => {
      observer?.disconnect();
      shell.removeEventListener("scroll", alignPanel);
      window.removeEventListener("resize", alignPanel);
    };
  }, [expandedId, items]);

  if (!items.length) return null;
  const rowColumns = listLayout ? 1 : columns;
  const itemRows = Array.from({ length: Math.ceil(items.length / rowColumns) }, (_, index) =>
    items.slice(index * rowColumns, index * rowColumns + rowColumns));

  return <section className="curation-discovery-row" aria-label={title}>
    <div className="curation-discovery-heading">
      <h2 className="curation-discovery-title">{title}</h2>
      {onMore && <button type="button" className="curation-discovery-more" onClick={onMore}>{moreLabel}</button>}
    </div>
    <div className="curation-popular-shell" ref={shellRef}>
      <div className="curation-popular-content">
        <div className={`curation-popular-list${listLayout ? " is-expanded-list" : ""}`}>
          {itemRows.map((rowItems, rowIndex) => {
            const rowExpandedIndex = expandedIndex - rowIndex * rowColumns;
            const rowExpandedItem = rowExpandedIndex >= 0 && rowExpandedIndex < rowItems.length ? expandedItem : null;
            return <div className={`curation-popular-grid${listLayout ? " is-expanded-list" : ""}`} key={rowIndex}>
              {rowItems.map((item) => <PopularCurationCard
                item={item}
                key={item.id}
                expanded={expandedId === item.id}
                hoverSupported={hoverSupported}
                listLayout={listLayout}
                onToggle={() => setExpandedId(expandedId === item.id ? null : item.id)}
                onEnter={() => showItem(item.id)}
                onLeave={scheduleClose}
                cardRef={(element) => {
                  if (element) cardRefs.current.set(item.id, element);
                  else cardRefs.current.delete(item.id);
                }}
              />)}
              {!listLayout && !hoverSupported && <div
                className={`curation-popular-details${rowExpandedItem ? ` is-open at-${rowExpandedIndex + 1}` : ""}`}
                aria-hidden={!rowExpandedItem}
              >
                <div className="curation-popular-details-inner">
      {rowExpandedItem &&
                    <div
                      className="curation-popular-works"
                      aria-label="수록 작품"
                      ref={worksRef}
                      style={{ gridColumn: "1 / -1", justifySelf: "center", transform: "translateX(0px)" }}
                      onMouseEnter={hoverSupported ? clearCloseTimer : undefined}
                      onMouseLeave={hoverSupported ? scheduleClose : undefined}
                    >
                      <CurationWorkShelf items={rowExpandedItem.items} hrefForWork={(workId) => `/works/${workId}`} className="curation-popular-hover-works" />
                    </div>}
                </div>
              </div>}
            </div>;
          })}
        </div>
      </div>
    </div>
  </section>;
}

export function CurationDiscovery({ active }: { active: boolean }) {
  const requested = useRef(false);
  const [payload, setPayload] = useState<Payload | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [hoverSupported, setHoverSupported] = useState(false);

  useEffect(() => {
    const media = window.matchMedia("(hover: hover) and (pointer: fine)");
    const update = () => setHoverSupported(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (!active || requested.current) return;
    requested.current = true;
    void fetch("/api/curation-discovery")
      .then(async (response) => {
        const body: unknown = await response.json();
        if (!response.ok || !isPayload(body)) throw new Error("Unable to load curation discovery");
        setPayload(body);
      })
      .catch(() => setPayload({ curations: [], popularIds: [], suggestedIds: [] }));
  }, [active]);

  if (!active || !payload) return null;
  const curationById = new Map(payload.curations.map((item) => [item.id, item]));
  const popularItems = payload.popularIds.map((id) => curationById.get(id)).filter((item): item is PopularCuration => !!item);
  const suggestedItems = payload.suggestedIds.map((id) => curationById.get(id)).filter((item): item is PopularCuration => !!item);
  return <div className="wrap curation-discovery">
    <CurationRow title="지금 많이 보는 큐레이션" items={expanded ? popularItems : popularItems.slice(0, 4)} onMore={() => setExpanded((value) => !value)}
      moreLabel={expanded ? "접기" : "더보기"} hoverSupported={hoverSupported} listLayout={expanded} />
    <CurationRow title="취향에 맞을 만한 큐레이션" items={suggestedItems.slice(0, 12)} hoverSupported={hoverSupported} />
  </div>;
}
