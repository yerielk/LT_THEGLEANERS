import type { Metadata } from "next";
import { OAuthLogin } from "@/components/OAuthPanels";
import { notFound } from "next/navigation";
import { isLocalDeployment, mcpOAuthEnabled } from "@/lib/deployment";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

/** Where an app (Claude's custom connector) sends a person who is not signed in to Lecta yet. */
export default async function OAuthLoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!mcpOAuthEnabled()) notFound();
  const q = await searchParams;
  const query = new URLSearchParams(Object.entries(q).flatMap(([k, v]) => (v === undefined ? [] : (Array.isArray(v) ? v : [v]).map((x) => [k, x])))).toString();
  const local = isLocalDeployment();
  return (
    <div className="wrap" style={{ paddingBlock: "var(--sp-8) var(--sp-12)" }}>
      <h1 className="display">Sign in to connect.</h1>
      <p className="lede">AI 앱이 내 Lecta 계정을 쓰려고 해요. 먼저 로그인해 주세요. 다음 화면에서 허용할지 고를 수 있어요.</p>
      {process.env.KAKAO_CLIENT_ID && <OAuthLogin />}
      {local && (
        <p className="lede">
          <a className="btn" href={`/oauth/local-login?${query}`}>로컬 데모 계정으로 로그인</a>
          <br />localhost에서만 보이는 테스트용 로그인이에요.
        </p>
      )}
    </div>
  );
}
