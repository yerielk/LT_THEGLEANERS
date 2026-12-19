import type { Metadata } from "next";
import { ViewTransitions } from "next-view-transitions";
import "./globals.css";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { GlobalSelectionShelf } from "@/components/SelectionShelf";
import { canUseAgentLab, webActor } from "@/lib/services/web-actor";
import { canManageRequests } from "@/lib/services/work-requests";
import { WorkRequestButton } from "@/components/WorkRequest";
import { TourResetButton } from "@/components/tour/TourResetButton";

export const metadata: Metadata = {
  // absolute URLs for shared-link previews (og:image); BETTER_AUTH_URL is the public origin on a deployment
  metadataBase: new URL(process.env.BETTER_AUTH_URL || "http://localhost:3000"),
  title: { default: "Lecta, the things we keep", template: "%s / Lecta" },
  description: "Lecta is a living exhibition of the things you love, and why.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const actor = await webActor();
  return (
    <ViewTransitions>
      <html lang="ko">
        <head>
          <link rel="preconnect" href="https://fonts.googleapis.com" />
          <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
          {/* Cormorant Garamond italic (Google Fonts, SIL Open Font License) sets the English mood words on the home page. */}
          {/* All fonts are SIL Open Font License: Instrument Serif, Instrument Sans, DM Serif Display, Archivo, IBM Plex Mono, Gowun Batang (Google Fonts), MaruBuri (Naver). */}
          {/* Hahmlet (Google Fonts, SIL OFL) sets only the Hangul titles of the search and swatch cards, a cover the author opts into. */}
          <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Instrument+Sans:wght@400;500;600&family=DM+Serif+Display&family=Archivo:wdth,wght@62..125,100..900&family=IBM+Plex+Mono:wght@400;500&family=Gowun+Batang:wght@400;700&family=Cormorant+Garamond:ital,wght@1,400;1,500&family=Hahmlet:wght@300..800&display=swap" />
          <link rel="stylesheet" href="https://hangeul.pstatic.net/hangeul_static/css/maru-buri.css" />
        </head>
        <body>
          <a href="#main" className="sr-only">Skip to content</a>
          <Header demo={actor.kind === "demo"} user={actor.kind === "user" ? { name: actor.label } : null} showLab={canUseAgentLab(actor)} showRequests={canManageRequests(actor)} />
          <main id="main">{children}</main>
          <Footer showLab={canUseAgentLab(actor)} />
          <GlobalSelectionShelf />
          {actor.userId && <TourResetButton userId={actor.userId} />}
          <WorkRequestButton signedIn={!!actor.userId} />
        </body>
      </html>
    </ViewTransitions>
  );
}
