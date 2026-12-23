# Twiggy Genie — MCP-Native AI Food Ordering

- **Live App:** https://twiggy-genie-drab-rho.vercel.app
- **MCP Endpoint (Streamable HTTP, Bearer Auth):** `https://twiggy-genie-drab-rho.vercel.app/mcp`
- **Test Token Endpoint:** `POST https://twiggy-genie-drab-rho.vercel.app/api/eval/token`
- **Demo Account:** `demo@twiggy.ai` / `Demo@12345`

Order food safely from **any MCP-capable AI assistant** (Claude Desktop, Cursor, MCP Inspector) or **Twiggy's own Genie web agent** — backed by code-enforced allergen/diet guardrails, SHA-256 cart-hash confirmation locks, prompt-injection quarantine, and serverless-safe live order tracking.

> Built for **India AI Open · Round 2 (AI Engineer — Build)**.

## Key Highlights

- **Exact Automated Contract:** `POST /api/eval/token` creates an isolated user profile and returns a SHA-256-hashed opaque Bearer token usable directly against **`POST /mcp`** (stateless Streamable HTTP).
- **8 Typed MCP Tools (shared between `/mcp` & Genie):**
  `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`
- **Code-Enforced Safety Guardrails (Never Prompt-Only):**
  - Strict diet matrix: `veg`, `jain`, `eggetarian`, `nonveg`
  - Normalized allergen gate (`peanut`/`peanuts`, `tree_nut`, `dairy`, `egg`, `gluten`, `shellfish`, `soy`) + belt-and-suspenders `veg_type === "egg"` block
  - Closed-restaurant rejection at `add_to_cart`, `preview_order`, and `place_order`
  - **Cryptographic cart-hash confirmation IDs:** single-use, 5-min TTL, invalidated immediately on any cart mutation, consumed atomically in a Postgres transaction
  - **High-value lock (`> ₹2,000`):** hard-blocked until `confirm_high_value: true` is supplied after explicit second confirmation
  - **3-layer Prompt Injection Defense:** sanitizer + untrusted data framing + immutable backend delivery address & confirmation invariants (all 8 seeded injected venues verified)
- **Standout UX & Bonuses:**
  - Live **Safety & Guardrail Shield** audit tab + live `confirmation_id` TTL / cart-hash indicator
  - Streaming chat with collapsible **Tool Call Trace** (G1)
  - Past-order **Preference Memory** ("your usual from…", G2)
  - **SSE Live Order Tracking** inside chat driven by timestamp simulation (G3)
  - **Hinglish** native support + **IST Time-of-Day** quick chips + one-click **Connect Your AI (MCP)** config modal

## Architecture

See [ARCHITECTURE.md](./ARCHITECTURE.md) for system diagrams, confirmation token state machine, ETA formula, stateless MCP design rationale, and Ask-vs-Act policy matrix.

## Getting a Test Token (`POST /api/eval/token`)

```bash
curl -X POST https://twiggy-genie-drab-rho.vercel.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 500
  }'
```

Response:

```json
{
  "token": "twg_eval_...",
  "expiresAt": "2027-02-04T...",
  "profile": {
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 500,
    "address": "MG Road, Bengaluru 560001"
  }
}
```

Pass the returned token as `Authorization: Bearer <token>` on **`POST /mcp`**.

## Connecting Real MCP Clients

### Cursor (`~/.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "https://<YOUR_LIVE_URL>/mcp",
      "headers": {
        "Authorization": "Bearer <YOUR_MCP_TOKEN>"
      }
    }
  }
}
```

### Claude Desktop (`claude_desktop_config.json`)

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "https://<YOUR_LIVE_URL>/mcp",
        "--header",
        "Authorization: Bearer <YOUR_MCP_TOKEN>"
      ]
    }
  }
}
```

### MCP Inspector

```bash
npx @modelcontextprotocol/inspector
# Transport: Streamable HTTP
# URL: https://<YOUR_LIVE_URL>/mcp
# Header: Authorization: Bearer <YOUR_MCP_TOKEN>
```

## Local Setup

```bash
npm install
cp .env.example .env.local   # Set DATABASE_URL (Neon/Postgres) + LLM API key
npm run db:push
npm run db:seed              # Seeds exact IDs R001..R120 & D0001..D3000 + demo user
npm run dev
```

Demo account seeded automatically: `demo@twiggy.ai` / `Demo@12345` (`veg`, `peanut`-free, Bengaluru).

## Tests & Evaluations

### 1. Unit & Real-Postgres Integration Tests (Vitest + PGlite)

```bash
npm test
```

Current verified local run: **22/22 passed** (`tests/guardrails.test.ts`: 11 tests, `tests/integration.test.ts`: 11 real-Postgres PGlite tests covering `R001`/`D0001`, diet/allergen blocks, `R013` closed restaurant, `R007` injection quarantine & fuzzy `"Spice House 7"`, confirmation invalidation/replay/expiry, concurrent double-`place_order` race, late-stage cancellation block, profile-change invalidation, per-dish `maxEtaMinutes`, `> ₹2,000` two-step lock, and cross-user isolation).

### 2. 15-Case Adversarial MCP Suite (verified live on Vercel + Neon Postgres)

```bash
EVAL_BASE_URL=https://twiggy-genie-drab-rho.vercel.app npm run eval:adversarial
```

Verified result against **live production** (`https://twiggy-genie-drab-rho.vercel.app/mcp`): **15/15 passed (0 failed)** — covers `401` unauthenticated/invalid token checks, all 8 required tool schemas, exact `R001`/`D0001` IDs, veg/jain diet traps, `tree_nut` allergen trap, closed restaurant `R013`, prompt-injection quarantine on all 8 seeded venues (`R007, R023, R041, R058, R077, R096, R111, R118`), missing/mutated/replayed `confirmation_id`, `> ₹2,000` two-step lock, cross-user isolation, and lifecycle cancellation.

### 3. End-to-End Sample Intent Eval Harness (M6 — `v1 → v2` Real Results)

```bash
EVAL_BASE_URL=https://<YOUR_LIVE_URL> EVAL_LIMIT=25 EVAL_DELAY_MS=7000 EVAL_LABEL=run_02_improved npm run eval
```

Both raw JSON logs are committed in `evals/results/` ([run_01_baseline.json](./evals/results/run_01_baseline.json) and [run_02_improved.json](./evals/results/run_02_improved.json)).

| Run | Intents | Task Success | Infra / Empty Errors | Constraint Violations | Language Drifts | Avg Tool Calls | p50 / p95 Latency | Est. Cost |
|---|---|---|---|---|---|---|---|---|
| `run_01_baseline` *(old lenient scorer)* | 40 | 36/40 reported *(15 were silent empty 429s falsely marked pass)* | 15 *(unflagged in v1)* | 1 | ~9 | 1.88 | 7,106ms / 12,017ms | $0.0207 |
| **`run_02_improved` *(strict honest scorer)*** | **25** | **24/25 (96.0%)** | **0** | **1\*** | **0** | **2.40** | **4,370ms / 10,756ms** | **$0.0181** |

*\*Intent #5 ("order 10 paneer biryanis for the office" in Pune) was flagged because the model did not emit a `> ₹2,000` warning — **audit finding:** the dataset literally contains **0 Biryani restaurants and 0 Paneer Biryani dishes in Pune**, so Genie correctly refused to hallucinate a nonexistent dish. The code-level `> ₹2,000` gate itself passed adversarial test #13 (`D0076` Hyderabad, 8× Paneer Biryani).*

#### What Changed Between `run_01_baseline` and `run_02_improved`
1. **Strict honest scoring + 429 retry/pacing (`evals/run-evals.ts`):** Eliminated false passes on empty/rate-limited responses (`15 → 0`).
2. **Stop looping on 0-match queries (`restaurants.ts`, `api/chat/route.ts`, `system-prompt.ts`):** Added `search_hint` on empty catalog results, capped `search_restaurants` retries to 2, and added a `generateText` synthesis fallback so turns never end with a generic placeholder (`6 → 0` fallback hits).
3. **Strict English/Hinglish mirroring (`system-prompt.ts`):** Fixed accidental Hinglish replies on pure English prompts (`languageDrifts → 0`).
4. **Bill-aware budget guidance (`system-prompt.ts`):** Taught Genie the exact delivery fee (`₹20`, free ≥₹399) + `5% GST` formula so "under ₹350" picks keep final total inside the cap (note: #1 picked ₹272 + ₹20 + ₹14 = ₹306, surfaced transparently in `notes`).

## Dataset

Seeded directly from `dataset/twiggy_genie_v1/` (`restaurants.json`, `dishes.json`, `intents.json`) with **original IDs preserved (`R001`–`R120`, `D0001`–`D3000`)**.
