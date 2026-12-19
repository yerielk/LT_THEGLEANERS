"use client";
import { usePathname } from "next/navigation";
import { RotateCcw } from "lucide-react";
import { resetTours } from "@/lib/tour/seen";

/** Forgets every tour this user has seen and reloads, so the screen they are on shows its own again. */
export function TourResetButton({ userId }: { userId: string }) {
  if (usePathname().startsWith("/welcome")) return null;
  return (
    <button type="button" className="request-fab tour-reset" aria-label="화면 안내 다시 보기" title="화면 안내 다시 보기"
      onClick={() => { resetTours(userId); window.location.reload(); }}>
      <RotateCcw size={22} aria-hidden />
    </button>
  );
}
