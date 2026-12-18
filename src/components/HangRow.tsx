"use client";
import { useRef } from "react";
import { ScrollArrows } from "./ScrollArrows";

/** The home page's sideways row of works, with a visible way to move along it. */
export function HangRow({ children, tourTarget }: { children: React.ReactNode; tourTarget?: string }) {
  const track = useRef<HTMLDivElement>(null);
  return (
    <>
      <div ref={track} className="hang-row" data-tour={tourTarget} aria-label="On the wall today">{children}</div>
      <div className="wrap"><ScrollArrows track={track} label="On the wall today" /></div>
    </>
  );
}
