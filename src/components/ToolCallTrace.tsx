"use client";

import { Check, ChevronDown, ChevronRight, AlertCircle } from "lucide-react";
import { useState } from "react";
import type { ToolTraceEntry } from "@/lib/types";

interface ToolCallTraceProps {
  calls: ToolTraceEntry[];
}

export function ToolCallTrace({ calls }: ToolCallTraceProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  if (!calls || calls.length === 0) return null;

  return (
    <div className="mb-2.5 flex flex-wrap gap-1.5">
      {calls.map((call, idx) => {
        const key = call.toolCallId || `${call.toolName}-${idx}`;
        const isOpen = expandedId === key;
        const resultObj =
          call.result && typeof call.result === "object"
            ? (call.result as { ok?: boolean; error?: { code?: string } })
            : undefined;
        const isBlocked = call.isError || resultObj?.ok === false;

        return (
          <div key={key} className={isOpen ? "w-full" : ""}>
            <button
              type="button"
              onClick={() => setExpandedId(isOpen ? null : key)}
              className={`px-2 py-0.5 rounded-md border text-[11px] font-mono inline-flex items-center gap-1 transition cursor-pointer ${
                isBlocked
                  ? "bg-[#fef2f2] border-[#fecaca] text-[#b91c1c]"
                  : "bg-[#f4f3ef] border-[#e8e5df] text-[#5f5c56] hover:text-[#171717] hover:border-[#d0cbc1]"
              }`}
            >
              {isOpen ? (
                <ChevronDown className="w-3 h-3 shrink-0" />
              ) : (
                <ChevronRight className="w-3 h-3 shrink-0" />
              )}
              {isBlocked ? (
                <AlertCircle className="w-3 h-3 shrink-0" />
              ) : call.result !== undefined ? (
                <Check className="w-3 h-3 text-[#15803d] shrink-0" />
              ) : (
                <span className="w-1.5 h-1.5 rounded-full bg-[#d93829] animate-pulse-quiet" />
              )}
              <span>{call.toolName}</span>
              {call.durationMs !== undefined && (
                <span className="text-[#8c8880]">{call.durationMs}ms</span>
              )}
            </button>

            {isOpen && (
              <div className="mt-1.5 p-3 rounded-lg bg-[#f4f3ef] border border-[#e8e5df] space-y-2 text-[11px]">
                <div>
                  <p className="text-[10px] font-mono uppercase tracking-wide text-[#8c8880] mb-1">
                    Request
                  </p>
                  <pre className="p-2 rounded bg-white border border-[#e8e5df] text-[#171717] font-mono overflow-x-auto max-h-28 text-[10px]">
                    {JSON.stringify(call.args ?? {}, null, 2)}
                  </pre>
                </div>
                {call.result !== undefined && (
                  <div>
                    <p className="text-[10px] font-mono uppercase tracking-wide text-[#8c8880] mb-1">
                      Response
                    </p>
                    <pre className="p-2 rounded bg-white border border-[#e8e5df] text-[#171717] font-mono overflow-x-auto max-h-44 text-[10px]">
                      {JSON.stringify(call.result, null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
