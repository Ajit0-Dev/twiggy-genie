"use client";

import { Check, Copy, KeyRound, X } from "lucide-react";
import { useState } from "react";

interface ConnectMcpModalProps {
  open: boolean;
  onClose: () => void;
}

export function ConnectMcpModal({ open, onClose }: ConnectMcpModalProps) {
  const [token, setToken] = useState<string | null>(null);
  const [mcpUrl, setMcpUrl] = useState<string>(
    typeof window !== "undefined" ? `${window.location.origin}/mcp` : "http://localhost:3000/mcp"
  );
  const [tab, setTab] = useState<"claude" | "cursor" | "inspector" | "eval">("cursor");
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  async function generateToken() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/me", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Failed to mint MCP token.");
        return;
      }
      setToken(data.token);
      setMcpUrl(data.mcpUrl);
    } catch {
      setError("Network error generating token.");
    } finally {
      setLoading(false);
    }
  }

  const origin =
    typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
  const displayToken = token ?? "<YOUR_MCP_BEARER_TOKEN>";

  const snippets: Record<typeof tab, string> = {
    cursor: JSON.stringify(
      {
        mcpServers: {
          "twiggy-genie": {
            url: mcpUrl,
            headers: {
              Authorization: `Bearer ${displayToken}`,
            },
          },
        },
      },
      null,
      2
    ),
    claude: JSON.stringify(
      {
        mcpServers: {
          "twiggy-genie": {
            command: "npx",
            args: [
              "-y",
              "mcp-remote",
              mcpUrl,
              "--header",
              `Authorization: Bearer ${displayToken}`,
            ],
          },
        },
      },
      null,
      2
    ),
    inspector: `npx @modelcontextprotocol/inspector\n\n# Transport: Streamable HTTP\n# URL: ${mcpUrl}\n# Header: Authorization: Bearer ${displayToken}`,
    eval: `curl -X POST ${origin}/api/eval/token \\\n  -H "Content-Type: application/json" \\\n  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'`,
  };

  async function handleCopy() {
    await navigator.clipboard.writeText(snippets[tab]);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="w-full max-w-xl bg-white rounded-2xl border border-[#e8e5df] shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#e8e5df]">
          <div>
            <h2 className="font-semibold text-sm text-[#171717]">Connect an MCP client</h2>
            <p className="text-xs text-[#8c8880] mt-0.5">
              Streamable HTTP endpoint at <code className="text-[#171717]">/mcp</code>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[#f4f3ef] text-[#5f5c56] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-[#f4f3ef]">
            <p className="text-xs text-[#5f5c56]">
              {token
                ? "Bearer token issued (stored as SHA-256 hash)."
                : "Generate a token tied to your profile and cart."}
            </p>
            <button
              type="button"
              onClick={generateToken}
              disabled={loading}
              className="px-3.5 py-1.5 rounded-lg bg-[#171717] hover:bg-[#2b2b2b] text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <KeyRound className="w-3.5 h-3.5" />
              {loading ? "Generating…" : token ? "Regenerate" : "Generate token"}
            </button>
          </div>

          {error && (
            <div className="text-xs text-[#b91c1c] bg-[#fef2f2] border border-[#fecaca] rounded-lg p-2.5">
              {error}
            </div>
          )}

          <div className="flex gap-5 border-b border-[#e8e5df]">
            {(
              [
                ["cursor", "Cursor"],
                ["claude", "Claude Desktop"],
                ["inspector", "Inspector"],
                ["eval", "Eval API"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`pb-2 text-xs font-medium border-b-2 transition cursor-pointer ${
                  tab === key
                    ? "border-[#171717] text-[#171717]"
                    : "border-transparent text-[#8c8880] hover:text-[#171717]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative">
            <pre className="p-4 rounded-xl bg-[#171717] text-[#f4f3ef] text-xs font-mono overflow-x-auto max-h-60 leading-relaxed">
              {snippets[tab]}
            </pre>
            <button
              type="button"
              onClick={handleCopy}
              className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/20 text-white text-[11px] font-medium flex items-center gap-1 cursor-pointer"
            >
              {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
