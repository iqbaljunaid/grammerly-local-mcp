---
applyTo:
  - "tests/**/*.test.ts"
  - "**/*.test.ts"
description: Testing conventions and patterns for Grammarly MCP server tests
---

# Test Conventions

You are working on tests for the Grammarly MCP server. Follow these conventions rigorously.

## Coverage Requirements (CI-Enforced)

Tests MUST maintain these thresholds:
- Lines: 85%
- Functions: 85%
- Branches: 75%
- Statements: 85%

Run `pnpm test:coverage` to verify before committing.

## Mock Patterns

### 1. Mock at Module Boundaries

Always mock external SDKs/modules BEFORE importing code that uses them:

```typescript
// ✅ CORRECT: Mock before import
vi.mock("@browserbasehq/stagehand", () => ({
  Stagehand: MockStagehand,
}));
vi.mock("browser-use-sdk", () => ({
  BrowserUse: MockBrowserUse,
}));

import { createBrowserProvider } from "./provider";

// ❌ WRONG: Import before mocking
import { createBrowserProvider } from "./provider";
vi.mock("@browserbasehq/stagehand", () => ({ ... }));
```

### 2. Fake Timers: Critical Pattern

When testing retry logic with `vi.useFakeTimers()`:

```typescript
// ✅ CORRECT: Attach catch handler BEFORE advancing timers
vi.useFakeTimers();
const promise = withRetry(...).catch(() => {});  // Attach first!
await vi.advanceTimersByTime(1000);              // Then advance
await promise;

// ❌ WRONG: No catch handler → unhandled rejection crashes test
vi.useFakeTimers();
const promise = withRetry(...);
await vi.advanceTimersByTime(1000);  // Boom! 💥
```

**Why:** `vi.advanceTimersByTime()` does NOT automatically trigger promise resolution. Without a catch handler, rejections become unhandled and crash the test.

### 3. Stub setTimeout for Stagehand Tests

Stagehand has internal `sleep()` delays. Stub globally to skip them:

```typescript
beforeEach(() => {
  vi.stubGlobal("setTimeout", vi.fn((cb) => cb()));
});
```

## Environment Variables in Tests

### ✅ Set env vars in vitest.config.ts

```typescript
// vitest.config.ts
export default defineConfig({
  test: {
    env: {
      BROWSERBASE_API_KEY: "test-key",
      BROWSERBASE_PROJECT_ID: "test-project",
    },
  },
});
```

### ❌ NEVER set them in tests/setup.ts

**Why:** Config loads when `config.ts` is imported, which happens BEFORE `setup.ts` runs. Setting env vars in setup is too late.

## Test Organization

```
tests/
├── setup.ts              # Global setup (clearAllMocks, restoreTimers)
├── fixtures/             # Mock data, sample responses
├── mocks/                # Reusable mock implementations
├── unit/                 # Fast, isolated tests (default pool)
└── integration/          # Real API tests (use --pool=forks)
```

### Unit vs Integration

- **Unit tests**: Mock all external services, fast, no real API calls
- **Integration tests**: May hit real APIs, use forked pool for isolation: `vitest run tests/integration --pool=forks`

## Common Test Patterns

### Testing Async Functions with Retry

```typescript
test("retries on failure", async () => {
  vi.useFakeTimers();
  let attempts = 0;
  const fn = vi.fn(async () => {
    attempts++;
    if (attempts < 3) throw new Error("fail");
    return "success";
  });

  const promise = withRetry(fn, {
    maxRetries: 3,
    backoffMs: 1000,
  }).catch(() => {});  // Critical: attach catch first

  await vi.advanceTimersByTime(1000);  // 1st retry
  await vi.advanceTimersByTime(2000);  // 2nd retry (exponential)
  
  vi.useRealTimers();
  const result = await promise;
  expect(result).toBe("success");
});
```

### Testing Provider Sessions

```typescript
test("closeSession cleans up local state even if API fails", async () => {
  const provider = new StagehandProvider(config);
  const sessionId = await provider.createSession();
  
  // Mock API failure
  mockBrowserbase.sessions.retrieve.mockRejectedValue(
    new Error("API error")
  );

  // Should not throw, should clean local state
  await expect(provider.closeSession(sessionId)).resolves.toBeUndefined();
  
  // Verify local state cleaned (no memory leak)
  expect(provider.activeSessions.has(sessionId)).toBe(false);
});
```

### Parameterized Edge Cases

Use `test.each()` for multiple scenarios:

```typescript
test.each([
  { provider: "stagehand", missing: "BROWSERBASE_API_KEY" },
  { provider: "stagehand", missing: "BROWSERBASE_PROJECT_ID" },
  { provider: "browser-use", missing: "BROWSER_USE_API_KEY" },
])("exits if $provider missing $missing", ({ provider, missing }) => {
  // Test implementation
});
```

## Module Cleanup

`tests/setup.ts` runs:
- `beforeEach`: `vi.clearAllMocks()` — clear call history
- `afterEach`: `vi.useRealTimers()` — restore real timers

You can assume mocks are clean at test start.

## Anti-Patterns

1. ❌ Using `console.log()` in tests (use `log()` from config.ts)
2. ❌ Not stubbing `setTimeout` in Stagehand tests → hangs
3. ❌ Mixing real and fake timers in same test → flaky
4. ❌ Forgetting to clean up provider sessions → memory leaks
5. ❌ Testing implementation details instead of behavior
6. ❌ Using `any` types instead of proper mocks with types

## Running Tests

```bash
pnpm test              # Watch mode
pnpm test:run          # Run once
pnpm test:coverage     # With coverage report
pnpm test:unit         # Unit tests only
pnpm test:integration  # Integration tests (forked pool)
```

Always run `pnpm test:coverage` before pushing to verify thresholds.
