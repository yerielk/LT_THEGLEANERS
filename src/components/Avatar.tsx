import { UserRound } from "lucide-react";

/** A round profile photo, or a quiet placeholder when there is none. */
export function Avatar({ src, size = 44, label }: { src: string | null; size?: number; label: string }) {
  return src
    // eslint-disable-next-line @next/next/no-img-element
    ? <img className="avatar" src={src} alt={label} width={size} height={size} style={{ width: size, height: size }} referrerPolicy="no-referrer" />
    : <span className="avatar avatar-empty" role="img" aria-label={label} style={{ width: size, height: size }}><UserRound size={Math.round(size * .42)} strokeWidth={1.4} aria-hidden /></span>;
}
