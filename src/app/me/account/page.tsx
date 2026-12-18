import type { Metadata } from "next";
import { webActor } from "@/lib/services/web-actor";
import { getProfile } from "@/lib/services/profile";
import { mcpOAuthEnabled, mcpOAuthResource } from "@/lib/deployment";
import { AuthButton } from "@/components/AuthButton";
import { AccountClient } from "./AccountClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Account" };

export default async function AccountPage() {
  const actor = await webActor();
  if (actor.kind !== "user") {
    return (
      <div className="wrap account">
        <h1 className="display">Account.</h1>
        <div className="account-signin">
          <p className="muted">로그인하면 에디터 이름과 아이디, 프로필 사진을 바꿀 수 있어요.</p>
          <AuthButton user={null} />
        </div>
      </div>
    );
  }
  return <AccountClient initial={await getProfile(actor)} mcpOAuthUrl={mcpOAuthEnabled() ? mcpOAuthResource() : null} />;
}
