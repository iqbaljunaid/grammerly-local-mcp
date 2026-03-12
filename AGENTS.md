# AI Agent Workspace Instructions

This file provides guidance for AI coding agents working with the Grammarly MCP server codebase.

## Project Overview

**Grammarly MCP Server** — Single-tool Model Context Protocol (MCP) server for AI detection and plagiarism scoring via browser automation of Grammarly's web interface.

**Key characteristics:**
- TypeScript MCP server using stdio transport
- Triple browser automation providers (Stagehand + Browserbase, Local Playwright, Browser Use Cloud)
- Provider abstraction via factory pattern
- Comprehensive test suite with 85%+ coverage requirements
- Strict stdout/stderr separation for MCP protocol compliance

## Quick Reference

### Commands

```bash
# Build & Run
pnpm build          # Compile TypeScript to dist/
pnpm start          # Run the MCP server (requires env vars)

# Code Quality
pnpm type-check     # TypeScript type checking only
pnpm biome:check    # Lint + format check (no writes)
pnpm biome:fix      # Auto-fix lint + format issues
pnpm check-all      # Run type-check && biome:check

# Testing
pnpm test           # Run tests in watch mode
pnpm test:run       # Run tests once
pnpm test:coverage  # Run tests with coverage report
pnpm test:unit      # Run unit tests only
pnpm test:integration  # Run integration tests (forks pool)
pnpm test:ci        # CI mode with coverage + JSON reporter
```

### Coverage Requirements (CI enforced)

- Lines: 85%
- Functions: 85%
- Branches: 75%
- Statements: 85%

## Architecture

### Provider Abstraction Pattern

**Core design:** Factory pattern with dynamic imports for zero-overhead provider switching.

```
MCP Server (stdio transport)
    └── grammarly_optimize_text tool
        │
        ├── grammarlyOptimizer.ts  (orchestration + iteration loop)
        │    └── browser/provider.ts  (factory + interface)
        │        ├── stagehand/  (CLOUD - recommended)
        │        │   ├── index.ts         (StagehandProvider)
        │        │   ├── sessionManager.ts (Browserbase sessions/contexts)
        │        │   ├── grammarlyTask.ts  (observe→act→extract)
        │        │   └── schemas.ts        (Zod extraction schemas)
        │        ├── localPlaywright/  (LOCAL - native automation)
        │        │   ├── index.ts         (LocalPlaywrightProvider)
        │        │   ├── sessionManager.ts (persistent browser contexts)
        │        │   └── grammarlyTask.ts  (native Playwright selectors)
        │        └── browserUseProvider.ts  (CLOUD - legacy)
        │
        ├── llm/  (multi-provider LLM clients)
        │   ├── stagehandLlm.ts   (browser automation)
        │   └── rewriteClient.ts  (text rewrites)
        │
        └── config.ts  (env validation, logging)
```

**BrowserProvider interface:**
```typescript
interface BrowserProvider {
  createSession(options): Promise<string>;
  scoreText(sessionId, text): Promise<GrammarlyScore>;
  closeSession(sessionId): Promise<void>;
}
```

**Key patterns:**
- **Lazy loading:** Providers imported only when selected via `BROWSER_PROVIDER` env var
- **Session caching:** Active Stagehand instances stored in `Map<sessionId, Stagehand>`
- **Stateful clients:** Browser Use client created once, reused across invocations
- **Graceful cleanup:** `closeSession()` always cleans local state, even if API call fails

### Error Handling & Resilience

**Exponential backoff retry:** `withRetry()` function in [grammarlyOptimizer.ts](src/grammarlyOptimizer.ts#L191)
- Formula: `delay = backoffMs * 2^attempt`
- Used at: provider creation (2 retries), session creation (3 retries), scoring (2 retries)
- Clean error propagation with contextual logging

**Null score handling:** Grammarly features return null without Premium subscription; code handles gracefully

## Testing Strategy

### Framework & Coverage

- **Vitest** with V8 coverage provider
- **Coverage thresholds:** See "Coverage Requirements" above
- **Test isolation:** [tests/setup.ts](tests/setup.ts) clears mocks before each test

### Mock Patterns

**1. Mock at module boundaries:**
```typescript
// Mock SDK modules before importing
vi.mock("@browserbasehq/stagehand", () => ({ Stagehand: MockStagehand }));
vi.mock("browser-use-sdk", () => ({ BrowserUse: MockBrowserUse }));

// Then import code that uses them
import { createBrowserProvider } from "./provider";
```

**2. Fake timers for retry tests:**
```typescript
// CRITICAL: Attach catch handler BEFORE advancing timers
vi.useFakeTimers();
const promise = withRetry(...).catch(() => {});  // Attach first
vi.advanceTimersByTime(1000);                     // Then advance
```
Without the catch handler, unhandled rejections crash tests.

**3. Stub setTimeout for Stagehand:**
```typescript
// Skip Stagehand's internal sleep() delays
vi.stubGlobal("setTimeout", vi.fn((cb) => cb()));
```

### Test Organization

```
tests/
├── setup.ts              # Global setup (clears mocks, restores real timers)
├── unit/                 # Fast, isolated tests
└── integration/          # Real API tests (forked pool for isolation)
```

## Critical Conventions & Gotchas

### 🚨 MCP Protocol: stdout/stderr Separation

**RULE:** All logging MUST use `log(level, message, extra)` from [config.ts](src/config.ts#L310)

**Why:** MCP hosts parse stdout as JSON-RPC protocol. Any other output breaks the server.

**NEVER do:**
```typescript
console.log("debug info");  // ❌ Breaks MCP protocol
```

**ALWAYS do:**
```typescript
import { log } from "./config";
log("info", "Session created", { sessionId });  // ✅ Writes to stderr
```

### ⚙️ Environment Variables

**Loaded at module initialization** — Configuration validated when `config.ts` is imported (before any tool calls). Process exits if validation fails; no runtime recovery.

**Isolation:** `IGNORE_SYSTEM_ENV=true` prevents shell env vars from polluting config (reads only from `.env` file).

**API key propagation:** Keys written to `process.env` for SDK compatibility (e.g., Claude SDK reads `ANTHROPIC_API_KEY` from env).

**Provider-specific validation:**
- `BROWSER_PROVIDER=stagehand` requires: `BROWSERBASE_API_KEY`, `BROWSERBASE_PROJECT_ID`
- `BROWSER_PROVIDER=browser-use` requires: `BROWSER_USE_API_KEY`, `BROWSER_USE_PROFILE_ID`

### 🔄 Session Lifecycle

**Instance caching:** `StagehandProvider` maintains `Map<sessionId, Stagehand>` in memory.

**Cleanup requirement:** `closeSession()` must clean:
1. Browserbase API session (cloud resources)
2. Local cache map (memory leak prevention)

**Leak risk:** Calling `createSession()` without matching `closeSession()` leaks memory + cloud browser pools.

### 🤖 LLM Provider Auto-Detection

**Separate detection** for browser automation (Stagehand) vs text rewriting.

**Priority order:** OpenAI → Google → Anthropic → Claude Code (CLI auth)

**Gotcha:** If multiple API keys set, only highest-priority provider used (not an error, just ignored).

**Claude model auto-selection:**
- Haiku: text < 3k chars AND iterations ≤ 3
- Sonnet: default
- Opus: text > 12k chars OR iterations > 8

### 🧪 Async Patterns in Tests

**Retry timer testing:**
```typescript
// ❌ WRONG: Unhandled rejection
const promise = withRetry(...);
vi.advanceTimersByTime(1000);

// ✅ CORRECT: Catch attached first
const promise = withRetry(...).catch(() => {});
vi.advanceTimersByTime(1000);
```

**Why:** `vi.advanceTimersByTime()` doesn't automatically trigger promise resolution. Rejections become unhandled without explicit catch.

## Development Workflow

### 1. Environment Setup

```bash
# Copy example env
cp .env.example .env

# Edit .env with credentials
# Stagehand path: BROWSERBASE_API_KEY, BROWSERBASE_PROJECT_ID
# Browser Use path: BROWSER_USE_API_KEY, BROWSER_USE_PROFILE_ID
# LLM: ANTHROPIC_API_KEY or OPENAI_API_KEY or GOOGLE_GENERATIVE_AI_API_KEY

# Install dependencies
pnpm install
```

### 2. Build & Test

```bash
# Full quality check before commit
pnpm check-all && pnpm test:run

# Watch mode during development
pnpm test
```

### 3. Adding New Features

**When adding new tools:**
1. Define input schema in [server.ts](src/server.ts) using Zod
2. Add tool handler to `server.setRequestHandler("tools/call", ...)`
3. Use `log()` for all debugging output (never `console.log()`)
4. Add unit tests with mocked external services
5. Verify coverage: `pnpm test:coverage`

**When modifying browser automation:**
1. Update provider interface in [provider.ts](src/browser/provider.ts) if needed
2. Implement changes in both providers (Stagehand and Browser Use) if applicable
3. Mock external SDKs in tests (Browserbase, Stagehand, Browser Use)
4. Test session lifecycle (create → score → close)

**When changing config:**
1. Update [config.ts](src/config.ts) schema validation
2. Update `.env.example` with new vars
3. Update [README.md](README.md) "Environment Variables" section
4. Update this file and [CLAUDE.md](CLAUDE.md) if relevant
5. Add tests in [config.test.ts](tests/unit/config.test.ts)

### 4. Local MCP Testing

```bash
# Build
pnpm build

# Test with Claude Code CLI
claude mcp install grammarly -- node $(pwd)/dist/server.js

# Verify tool appears
claude "List available MCP tools"

# Test tool (score only)
claude "Use grammarly_optimize_text with mode score_only on: Hello world test"
```

## Key Files Reference

| File | Purpose |
|------|---------|
| [src/server.ts](src/server.ts) | MCP server entry point, tool definitions |
| [src/config.ts](src/config.ts) | Environment validation, AppConfig type, logging |
| [src/grammarlyOptimizer.ts](src/grammarlyOptimizer.ts) | Main optimization loop, retry logic |
| [src/browser/provider.ts](src/browser/provider.ts) | Provider interface and factory function |
| [src/browser/stagehand/index.ts](src/browser/stagehand/index.ts) | StagehandProvider implementation |
| [src/browser/stagehand/sessionManager.ts](src/browser/stagehand/sessionManager.ts) | Browserbase session/context lifecycle |
| [src/browser/stagehand/grammarlyTask.ts](src/browser/stagehand/grammarlyTask.ts) | Grammarly automation (observe→act→extract) |
| [src/browser/stagehand/schemas.ts](src/browser/stagehand/schemas.ts) | Zod schemas for score extraction |
| [src/browser/browserUseProvider.ts](src/browser/browserUseProvider.ts) | Browser Use provider (fallback) |
| [src/llm/stagehandLlm.ts](src/llm/stagehandLlm.ts) | Multi-provider LLM client for Stagehand |
| [src/llm/rewriteClient.ts](src/llm/rewriteClient.ts) | Multi-provider LLM client for text rewrites |
| [tests/setup.ts](tests/setup.ts) | Global test setup (mock cleanup) |
| [vitest.config.ts](vitest.config.ts) | Test configuration, coverage thresholds |

## Common Pitfalls

1. **Using `console.log()` instead of `log()`** → Breaks MCP protocol, server becomes unusable
2. **Not attaching `.catch()` before `vi.advanceTimersByTime()`** → Unhandled rejections in retry tests
3. **Setting env vars in `tests/setup.ts`** → Too late, config already loaded; use `vitest.config.ts` instead
4. **Mixing provider env vars** → Setting Browser Use key with `BROWSER_PROVIDER=stagehand` silently ignores the key
5. **Not cleaning up sessions** → Memory leaks + cloud resource exhaustion
6. **Forgetting to stub `setTimeout` in Stagehand tests** → Tests hang on `sleep()` calls
7. **Directly editing stdout** → Any `process.stdout.write()` corrupts JSON-RPC protocol

## External Dependencies

| Service | Purpose | Required For |
|---------|---------|-------------|
| [Browserbase](https://browserbase.com) | Cloud browser provisioning | Stagehand provider |
| [Browser Use Cloud](https://cloud.browser-use.com) | Browser automation API | Browser Use provider |
| [Playwright](https://playwright.dev) | Local browser automation | Local Playwright provider |
| [Anthropic API](https://anthropic.com) | Claude LLM access | Direct Anthropic provider or `@anthropic-ai/claude-code` CLI |
| [OpenAI API](https://openai.com) | GPT model access | OpenAI LLM provider |
| [Google AI](https://ai.google.dev) | Gemini access | Google LLM provider |

## Tips for AI Agents

1. **Before editing files:** Read [src/config.ts](src/config.ts) to understand env vars and [src/browser/provider.ts](src/browser/provider.ts) for provider abstraction
2. **When debugging:** Check stderr logs (use `log()` function), never assume stdout is safe
3. **Testing changes:** Always run `pnpm check-all` before committing
4. **Adding features:** Follow test-driven approach; write tests first, mock external services
5. **Session management:** Every `createSession()` needs a matching `closeSession()` in finally block
6. **Env changes:** Update all four files: `.env.example`, `config.ts`, `README.md`, this file
7. **Provider changes:** Update both implementations unless feature is provider-specific

## Related Files

- [CLAUDE.md](CLAUDE.md) — Detailed guidance for Claude Code specifically
- [README.md](README.md) — User-facing documentation and setup instructions
- [RELEASE.md](RELEASE.md) — Release notes and version history

## Version

See [package.json](package.json) for current version: `0.1.0`
