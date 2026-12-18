import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { mcpOAuthEnabled } from "@/lib/deployment";
import { auth } from "@/lib/auth";
import { OAuthConsent } from "@/components/OAuthPanels";

export const metadata: Metadata = { title: "Allow access", robots: { index: false } };

const SCOPES: Record<string, string> = {
  openid: "내가 누구인지 확인하기",
  profile: "내 이름과 프로필 사진 보기",
  offline_access: "다시 묻지 않고 연결 유지하기 (앱에서 언제든 연결을 끊을 수 있어요)",
};

/**
 * Asks the signed-in person whether an app may use Lecta as them. The app's name and address are what the app
 * said about itself, so they are shown as plain text, with the address it will return to.
 */
export default async function OAuthConsentPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!mcpOAuthEnabled()) notFound();
  const q = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const h = await headers();
  const session = await auth.api.getSession({ headers: h });
  if (!session) {
    const back = new URLSearchParams(Object.entries(q).flatMap(([k, v]) => (v === undefined ? [] : (Array.isArray(v) ? v : [v]).map((x) => [k, x]))));
    redirect(`/oauth/login?${back.toString()}`);
  }
  const clientId = one(q.client_id);
  const client = clientId ? await auth.api.getOAuthClientPublic({ query: { client_id: clientId }, headers: h }).catch(() => null) : null;
  const appName = client?.client_name || "이름 없는 앱";
  const requestedRedirect = one(q.redirect_uri);
  const allowedRedirect = requestedRedirect && client?.redirect_uris?.includes(requestedRedirect)
    ? requestedRedirect
    : (client?.redirect_uris?.[0] ?? "");
  const redirectHost = (() => {
    try { return new URL(allowedRedirect).host; } catch { return null; }
  })();
  const scopes = one(q.scope).split(" ").filter(Boolean);

  return (
    <div className="wrap" style={{ paddingBlock: "var(--sp-8) var(--sp-12)" }}>
      <h1 className="display">Allow access?</h1>
      <p className="lede">
        <strong>{appName}</strong>{redirectHost ? ` (${redirectHost})` : ""} 앱이 {session.user.name}님의 Lecta 계정을 쓰려고 해요.
        허용하면 이 앱이 내 취향과 보관함을 읽고, 내가 대화에서 확인한 큐레이션 초안 만들기, 작품 추가, 좋아요를 할 수 있어요.
        삭제나 공개 전환은 할 수 없어요.
      </p>
      {scopes.length > 0 && (
        <ul className="lede">
          {scopes.map((s) => <li key={s}>{SCOPES[s] ?? s}</li>)}
        </ul>
      )}
      {!client && <p className="lede" role="alert">앱 정보를 확인하지 못했어요. 앱에서 연결을 다시 시작해 주세요.</p>}
      {client && <OAuthConsent />}
    </div>
  );
}
