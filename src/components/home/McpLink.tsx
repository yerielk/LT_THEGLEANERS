"use client";
import { useState } from "react";
import { Check, Copy } from "lucide-react";

/** The MCP connector link with a copy button, for pasting into Claude or ChatGPT. */
export function McpLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mcp-link">
      <code>{url}</code>
      <button type="button" aria-label={copied ? "복사했어요" : "MCP 링크 복사"} title={copied ? "복사했어요" : "복사"} onClick={async () => {
        try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* clipboard blocked: the link stays selectable */ }
      }}>
        {copied ? <Check size={15} strokeWidth={1.8} aria-hidden /> : <Copy size={15} strokeWidth={1.6} aria-hidden />}
      </button>
    </div>
  );
}
