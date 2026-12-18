"use client";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";

/**
 * Sign-in for an app that asked to use Lecta for the person (Claude's custom connector). The signed OAuth request
 * stays in the URL, and the auth client sends it along, so after Kakao the flow comes back to the consent page.
 */
export function OAuthLogin() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <button type="button" className="btn" disabled={busy} onClick={async () => {
        setBusy(true);
        setError(null);
        try {
          const res = await authClient.signIn.social({ provider: "kakao" });
          if (res?.error) {
            setBusy(false);
            setError(res.error.message ?? "로그인을 시작하지 못했어요. 잠시 후 다시 시도해 주세요.");
          }
        } catch {
          setBusy(false);
          setError("로그인을 시작하지 못했어요. 잠시 후 다시 시도해 주세요.");
        }
      }}>
        카카오로 로그인
      </button>
      {error && <p className="lede" role="alert">{error}</p>}
    </div>
  );
}

/** Allow or deny. The server checks the signed request and sends the browser back to the app. */
export function OAuthConsent() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const answer = async (accept: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const res = await authClient.oauth2.consent({ accept });
      const url = (res.data as { url?: string } | null)?.url;
      if (url) {
        window.location.href = url;
        return;
      }
      setBusy(false);
      setError(res.error?.message ?? "요청을 처리하지 못했어요. 앱에서 연결을 다시 시작해 주세요.");
    } catch {
      setBusy(false);
      setError("요청을 처리하지 못했어요. 앱에서 연결을 다시 시작해 주세요.");
    }
  };
  return (
    <div>
      <div style={{ display: "flex", gap: "var(--sp-2)", flexWrap: "wrap" }}>
        <button type="button" className="btn" disabled={busy} onClick={() => answer(true)}>허용</button>
        <button type="button" className="text-btn" disabled={busy} onClick={() => answer(false)}>거부</button>
      </div>
      {error && <p className="lede" role="alert">{error}</p>}
    </div>
  );
}
