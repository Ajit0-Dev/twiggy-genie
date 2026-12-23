import { generateText, stepCountIs, streamText, type ModelMessage } from "ai";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import type { ToolTraceEntry } from "@/lib/types";
import { getDb, schema } from "@/server/db";
import { resolveLlmCandidates } from "@/server/agent/llm-provider";
import { buildGenieMcpTools } from "@/server/agent/mcp-tools";
import { buildGenieSystemPrompt } from "@/server/agent/system-prompt";
import { DomainError } from "@/server/domain/errors";
import { getUserPreferenceSummary } from "@/server/domain/orders";
import { jsonError, requireAuthenticatedUser } from "@/server/http/auth-guard";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const chatBodySchema = z.object({
  conversationId: z.string().uuid().optional().nullable(),
  message: z.string().min(1).max(2000),
});

export async function POST(req: Request) {
  try {
    const { user } = await requireAuthenticatedUser(req);
    const body = await req.json();
    const parsed = chatBodySchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        new DomainError("VALIDATION_ERROR", "Please send a non-empty message.", 400)
      );
    }

    const db = getDb();
    let conversationId = parsed.data.conversationId ?? null;

    if (conversationId) {
      const [existing] = await db
        .select()
        .from(schema.conversations)
        .where(
          and(
            eq(schema.conversations.id, conversationId),
            eq(schema.conversations.userId, user.id)
          )
        )
        .limit(1);
      if (!existing) {
        conversationId = null;
      }
    }

    if (!conversationId) {
      const title =
        parsed.data.message.trim().slice(0, 48) +
        (parsed.data.message.trim().length > 48 ? "…" : "");
      const [created] = await db
        .insert(schema.conversations)
        .values({ userId: user.id, title })
        .returning();
      conversationId = created.id;
    }

    // Persist the incoming user turn
    await db.insert(schema.messages).values({
      conversationId,
      userId: user.id,
      role: "user",
      content: parsed.data.message.trim(),
      toolCalls: [],
    });

    await db
      .update(schema.conversations)
      .set({ updatedAt: new Date() })
      .where(eq(schema.conversations.id, conversationId));

    // Load conversation history for multi-turn edits ("make it two", "swap paneer")
    const historyRows = await db
      .select()
      .from(schema.messages)
      .where(eq(schema.messages.conversationId, conversationId))
      .orderBy(asc(schema.messages.createdAt));

    const modelMessages: ModelMessage[] = historyRows.slice(-16).map((m) => ({
      role: m.role === "assistant" ? "assistant" : "user",
      content: m.content,
    }));

    const preferences = await getUserPreferenceSummary(db, user.id);
    const systemPrompt = buildGenieSystemPrompt(user, preferences);
    const candidates = resolveLlmCandidates();

    const encoder = new TextEncoder();
    const convIdFinal = conversationId;

    const stream = new ReadableStream({
      async start(controller) {
        const emit = (payload: Record<string, unknown>) => {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        };

        emit({ type: "conversation", conversationId: convIdFinal });

        if (candidates.length === 0) {
          const setupMsg =
            "No LLM API key is configured yet. Add `GOOGLE_GENERATIVE_AI_API_KEY` (or `GROQ_API_KEY` / `OPENROUTER_API_KEY` / `OPENAI_API_KEY`) to `.env.local` or your deployment environment variables to enable live Genie chat. Meanwhile, the Commerce API, Cart, Safety Shield, and `/mcp` server are fully active!";
          await db.insert(schema.messages).values({
            conversationId: convIdFinal,
            userId: user.id,
            role: "assistant",
            content: setupMsg,
            toolCalls: [],
          });
          emit({ type: "text-delta", text: setupMsg });
          emit({ type: "done", conversationId: convIdFinal, provider: "none" });
          controller.close();
          return;
        }

        const recordedTools: ToolTraceEntry[] = [];
        let assistantText = "";
        let lastErr: unknown = null;

        for (const candidate of candidates) {
          let emittedAnyText = false;
          try {
            const tools = buildGenieMcpTools(db, user, (ev) => {
              const entry: ToolTraceEntry = {
                toolCallId: ev.toolCallId,
                toolName: ev.toolName,
                args: ev.args,
                result: ev.result,
                isError: !ev.result.ok,
                durationMs: ev.durationMs,
              };
              recordedTools.push(entry);
              emit({ type: "tool", entry });
            });

            const result = streamText({
              model: candidate.model,
              system: systemPrompt,
              messages: modelMessages,
              tools,
              stopWhen: stepCountIs(10),
              temperature: 0.2,
            });

            for await (const delta of result.textStream) {
              if (!delta) continue;
              emittedAnyText = true;
              assistantText += delta;
              emit({ type: "text-delta", text: delta });
            }

            if (!assistantText.trim() && recordedTools.length > 0) {
              try {
                const compactTrace = recordedTools.slice(-6).map((t) => ({
                  tool: t.toolName,
                  args: t.args,
                  result: t.result,
                }));
                const synthesis = await generateText({
                  model: candidate.model,
                  system: systemPrompt,
                  prompt: `User asked: "${parsed.data.message.trim()}"\n\nTool results obtained:\n${JSON.stringify(compactTrace)}\n\nWrite a concise, helpful response answering the user strictly from these tool results (remember to mirror English if the user wrote English, explain any allergen/diet blocks clearly, and never place an order without confirmation).`,
                });
                if (synthesis.text.trim()) {
                  assistantText = synthesis.text.trim();
                  emit({ type: "text-delta", text: assistantText });
                }
              } catch (synthErr) {
                console.warn("[Chat Synthesis Fallback Error]", synthErr);
              }
            }

            if (!assistantText.trim() && recordedTools.length === 0) {
              throw new Error("Empty model response (likely provider rate limit or quota exhaustion).");
            }

            await db.insert(schema.messages).values({
              conversationId: convIdFinal,
              userId: user.id,
              role: "assistant",
              content: assistantText,
              toolCalls: recordedTools,
            });

            emit({
              type: "done",
              conversationId: convIdFinal,
              provider: candidate.provider,
              model: candidate.modelId,
            });
            controller.close();
            return;
          } catch (err) {
            lastErr = err;
            console.warn(`[Chat Provider ${candidate.provider} failed]`, err);
            if (emittedAnyText) break; // Don't splice two providers mid-sentence
          }
        }

        const errText =
          lastErr instanceof Error
            ? `Genie couldn't reach the LLM provider right now (${lastErr.message}). Please try again.`
            : "Genie couldn't reach the LLM provider right now.";
        emit({ type: "error", message: errText });
        controller.close();
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (err) {
    return jsonError(err);
  }
}
