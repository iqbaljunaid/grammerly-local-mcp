---
name: browser-provider
description: Domain knowledge for working with browser automation providers (Stagehand, Browser Use). USE FOR adding new providers, modifying existing implementations, debugging browser automation issues, understanding the provider abstraction pattern. DO NOT USE FOR general TypeScript questions or unrelated features.
---

# Browser Provider Development Skill

## Overview

The Grammarly MCP server uses a **provider abstraction pattern** to support multiple browser automation backends. This skill contains domain knowledge for working with browser providers.

## Provider Interface

All providers must implement this interface from `src/browser/provider.ts`:

```typescript
export interface BrowserProvider {
  /**
   * Create a new browser session
   * @returns sessionId string
   */
  createSession(options?: {
    existingSessionId?: string;
    contextId?: string;
  }): Promise<string>;

  /**
   * Score text via Grammarly UI automation
   * @param sessionId - Active session ID
   * @param text - Text to analyze
   * @returns Grammarly scores (AI detection, plagiarism, etc.)
   */
  scoreText(sessionId: string, text: string): Promise<GrammarlyScore>;

  /**
   * Close session and clean up resources
   * @param sessionId - Session to close
   */
  closeSession(sessionId: string): Promise<void>;
}
```

## Factory Pattern

Providers are lazily loaded via dynamic imports in `createBrowserProvider()`:

```typescript
export async function createBrowserProvider(
  config: AppConfig
): Promise<BrowserProvider> {
  switch (config.browserProvider) {
    case "stagehand": {
      const { StagehandProvider } = await import("./stagehand/index");
      return new StagehandProvider(config);
    }
    case "browser-use": {
      const { BrowserUseProvider } = await import("./browserUseProvider");
      return new BrowserUseProvider(config);
    }
    default:
      throw new Error(`Unknown provider: ${config.browserProvider}`);
  }
}
```

**Benefits:**
- Zero overhead: Only selected provider is loaded
- Easy to add new providers
- No build-time coupling

## Implementation Patterns

### Pattern 1: Stagehand (Deterministic Automation)

**Location:** `src/browser/stagehand/`

**Key characteristics:**
- Observe → Act → Extract pattern
- Session caching in memory (`Map<sessionId, Stagehand>`)
- Browserbase context support (persistent login)
- Self-healing via Stagehand's built-in capabilities
- Structured extraction with Zod schemas

**Session lifecycle:**
```typescript
class StagehandProvider implements BrowserProvider {
  private activeSessions = new Map<string, Stagehand>();

  async createSession(options) {
    // 1. Get/create Browserbase session + context
    const { sessionId, contextId } = await this.sessionManager.getOrCreateSession(options);
    
    // 2. Initialize Stagehand connected to session
    const stagehand = new Stagehand({
      env: "BROWSERBASE",
      apiKey: this.config.browserbaseApiKey,
      projectId: this.config.browserbaseProjectId,
      sessionId,
    });
    
    // 3. Cache instance
    this.activeSessions.set(sessionId, stagehand);
    
    return sessionId;
  }

  async closeSession(sessionId) {
    try {
      // Close Browserbase session (cloud resources)
      await this.sessionManager.closeSession(sessionId);
    } finally {
      // ALWAYS clean local state (prevent memory leak)
      this.activeSessions.delete(sessionId);
    }
  }
}
```

**Grammarly automation pattern** (`grammarlyTask.ts`):
```typescript
async function scoreTextWithStagehand(stagehand: Stagehand, text: string) {
  const page = stagehand.page;
  
  // 1. Navigate
  await page.goto("https://app.grammarly.com");
  
  // 2. Observe (find elements)
  await stagehand.observe("click button to create new document");
  
  // 3. Act (interact)
  await stagehand.act("click the new document button");
  await stagehand.act(`paste this text: ${text}`);
  
  // 4. Extract (structured data with Zod)
  const scores = await stagehand.extract({
    instruction: "Extract AI detection score",
    schema: z.object({
      aiScore: z.number().nullable(),
      plagiarismScore: z.number().nullable(),
    }),
  });
  
  return scores;
}
```

### Pattern 2: Browser Use (Natural Language Tasks)

**Location:** `src/browser/browserUseProvider.ts`

**Key characteristics:**
- Stateful client (created once, reused)
- Natural language task descriptions
- Simpler setup (less code)
- Less deterministic than Stagehand

**Session lifecycle:**
```typescript
class BrowserUseProvider implements BrowserProvider {
  private client?: BrowserUse;  // Lazy init, reused

  async createSession() {
    if (!this.client) {
      this.client = new BrowserUse({
        apiKey: this.config.browserUseApiKey,
      });
    }
    
    const session = await this.client.createSession({
      profileId: this.config.browserUseProfileId,
    });
    
    return session.id;
  }

  async scoreText(sessionId: string, text: string) {
    const result = await this.client.runTask(sessionId, {
      task: `Go to grammarly.com, paste text, extract AI detection score`,
    });
    
    return parseScoreFromResult(result);
  }
}
```

### Pattern 3: Local Playwright (Native Automation)

**Location:** `src/browser/localPlaywright/`

**Key characteristics:**
- No LLM required (native Playwright selectors)
- Persistent browser context via `userDataDir`
- Singleton browser instance shared across sessions
- Session returns `{sessionId, context}` structure
- Deterministic selector iterations with fallback arrays
- Optional UI interactions (AI button) don't prevent data extraction

**Session lifecycle:**
```typescript
class LocalPlaywrightProvider implements BrowserProvider {
  private activeContexts = new Map<string, BrowserContext>();
  private sessionManager: LocalPlaywrightSessionManager;

  async createSession() {
    // 1. Get or create browser + persistent context
    const { sessionId, context } = await this.sessionManager.createSession();
    
    // 2. Cache context locally
    this.activeContexts.set(sessionId, context);
    
    return sessionId;
  }

  async scoreText(sessionId: string, text: string) {
    // 1. Retrieve cached context
    const context = this.activeContexts.get(sessionId);
    if (!context) throw new Error(`Session ${sessionId} not found`);
    
    // 2. Run native Playwright automation
    return runLocalPlaywrightGrammarlyTask(context, text);
  }

  async closeSession(sessionId: string) {
    try {
      await this.sessionManager.closeSession(sessionId);
    } finally {
      // CRITICAL: Always clean local state
      this.activeContexts.delete(sessionId);
    }
  }

  async cleanup() {
    for (const sessionId of this.activeContexts.keys()) {
      await this.closeSession(sessionId);
    }
  }
}
```

**Session manager pattern:**
```typescript
class LocalPlaywrightSessionManager {
  private browser?: Browser;
  private activeSessions = new Map<string, BrowserContext>();

  async getBrowser() {
    if (!this.browser) {
      // Persistent context = browser with userDataDir
      this.browser = await chromium.launchPersistentContext(userDataDir, {
        headless: config.headless,
        executablePath: config.executablePath,
      });
    }
    return this.browser;
  }

  async createSession() {
    const browser = await this.getBrowser();
    const context = browser.contexts()[0];  // Persistent context = browser
    const sessionId = crypto.randomUUID();
    
    this.activeSessions.set(sessionId, context);
    
    // Return both sessionId and context
    return { sessionId, context };
  }
}
```

**Native automation pattern** (`grammarlyTask.ts`):
```typescript
async function scoreText(context: BrowserContext, text: string) {
  const page = await context.newPage();
  
  try {
    // 1. Navigate
    await page.goto("https://grammarly.com/grammar-check");
    
    // 2. Click new document (try multiple selectors)
    const newDocSelectors = [
      'button:has-text("New")',
      '[data-testid="new-doc-button"]',
      // ... 3 more fallbacks
    ];
    await clickFirstVisible(page, newDocSelectors);
    
    // 3. Find editor iframe
    const editorSelectors = [
      'iframe[title*="editor"]',
      'iframe[name="grammarly-editor"]',
      // ... 2 more fallbacks
    ];
    const editor = await getFirstVisibleFrame(page, editorSelectors);
    
    // 4. Fill text (conditional strategy)
    if (text.length < 500) {
      await editor.locator('[contenteditable]').fill(text);
    } else {
      await editor.locator('[contenteditable]').type(text);
    }
    
    // 5. Optional: Click AI detection button
    let aiButtonClicked = false;
    try {
      const aiButtonSelectors = [
        'button:has-text("AI")',
        '[data-qa="ai-detection"]',
        // ... 4 more fallbacks
      ];
      await clickFirstVisible(page, aiButtonSelectors);
      aiButtonClicked = true;
    } catch {
      log("warn", "AI detection button not found, continuing anyway");
    }
    
    // 6. Wait for results
    await page.waitForTimeout(3000);
    
    // 7. Extract scores (ALWAYS runs, regardless of button state)
    const aiScore = await extractScore(page, [
      '[data-qa="ai-score"]',
      'div:has-text("AI-generated") + span',
      // ... 2 more fallbacks
    ]);
    
    const plagiarismScore = await extractScore(page, [
      '[data-qa="plagiarism"]',
      'span:has-text("Plagiarism") + span',
      // ... 3 more fallbacks
    ]);
    
    return { aiScore, plagiarismScore };
  } finally {
    await page.close();
  }
}

// Helper: Try selectors until one works
async function clickFirstVisible(page: Page, selectors: string[]) {
  for (const selector of selectors) {
    try {
      const elem = page.locator(selector).first();
      if (await elem.isVisible({ timeout: 1000 })) {
        await elem.click();
        return;
      }
    } catch {
      continue;
    }
  }
  throw new Error("No visible element found");
}
```

**Key patterns:**
- **Selector fallback arrays**: 4-6 selectors per action for resilience
- **Conditional strategies**: fill() for short text, type() for long
- **Optional interactions**: Failures logged but don't prevent extraction
- **Return structure**: `{sessionId, context}` not just `sessionId`
- **No LLM required**: Pure Playwright selector-based automation

## Adding a New Provider

### Step 1: Implement BrowserProvider

Create `src/browser/myProvider.ts`:

```typescript
import type { AppConfig } from "../config";
import type { BrowserProvider, GrammarlyScore } from "./provider";

export class MyProvider implements BrowserProvider {
  constructor(private config: AppConfig) {}

  async createSession(options?: {
    existingSessionId?: string;
    contextId?: string;
  }): Promise<string> {
    // Your implementation
  }

  async scoreText(sessionId: string, text: string): Promise<GrammarlyScore> {
    // Your implementation
  }

  async closeSession(sessionId: string): Promise<void> {
    // Your implementation - MUST clean local state
  }
}
```

### Step 2: Update Factory

Add case to `src/browser/provider.ts`:

```typescript
export async function createBrowserProvider(
  config: AppConfig
): Promise<BrowserProvider> {
  switch (config.browserProvider) {
    case "stagehand": { ... }
    case "browser-use": { ... }
    case "my-provider": {
      const { MyProvider } = await import("./myProvider");
      return new MyProvider(config);
    }
    default: ...
  }
}
```

### Step 3: Update Config Validation

Add env vars to `src/config.ts`:

```typescript
const envSchema = z.object({
  BROWSER_PROVIDER: z.enum(["stagehand", "browser-use", "my-provider"]),
  // Add provider-specific vars
  MY_PROVIDER_API_KEY: z.string().optional(),
});

// Add conditional validation
if (config.browserProvider === "my-provider") {
  if (!process.env.MY_PROVIDER_API_KEY) {
    log("error", "MY_PROVIDER_API_KEY required when using my-provider");
    process.exit(1);
  }
}
```

### Step 4: Update Documentation

Update these files:
- `README.md` - Add setup instructions
- `AGENTS.md` - Add to "External Dependencies" table
- `CLAUDE.md` - Add env vars section
- `.env.example` - Add example variables

### Step 5: Add Tests

Create `tests/unit/browser/myProvider.test.ts`:

```typescript
vi.mock("my-provider-sdk", () => ({
  MyProviderClient: MockClient,
}));

import { MyProvider } from "../../../src/browser/myProvider";

describe("MyProvider", () => {
  test("creates session", async () => { ... });
  test("scores text", async () => { ... });
  test("closes session and cleans local state", async () => { ... });
});
```

## Critical Implementation Rules

### 1. Always Clean Local State in closeSession()

```typescript
async closeSession(sessionId: string) {
  try {
    await this.externalApi.closeSession(sessionId);
  } catch (error) {
    log("warn", "Failed to close remote session", { error });
  } finally {
    // CRITICAL: Always clean local state, even if API fails
    this.activeResources.delete(sessionId);
  }
}
```

**Why:** Prevents memory leaks. If API call fails but local state isn't cleaned, resources accumulate.

### 2. Session Caching Pattern

For providers that maintain stateful connections:

```typescript
private sessions = new Map<string, Connection>();

async createSession() {
  const sessionId = await externalApi.create();
  const connection = new Connection(sessionId);
  this.sessions.set(sessionId, connection);  // Cache
  return sessionId;
}

async scoreText(sessionId: string, text: string) {
  const connection = this.sessions.get(sessionId);
  if (!connection) {
    throw new Error(`Session ${sessionId} not found`);
  }
  return connection.score(text);
}
```

### 3. Graceful Degradation

Handle null scores (Grammarly features may be unavailable):

```typescript
const scores = await extractScores();
return {
  aiScore: scores.aiScore ?? null,  // Fallback to null
  plagiarismScore: scores.plagiarismScore ?? null,
  overallScore: scores.overallScore ?? 0,  // Or sensible default
};
```

### 4. Logging (stdout/stderr Separation)

**NEVER use `console.log()`** — breaks MCP protocol:

```typescript
// ❌ WRONG
console.log("Session created:", sessionId);

// ✅ CORRECT
import { log } from "../config";
log("info", "Session created", { sessionId });
```

## Testing Providers

### Unit Test Pattern

```typescript
vi.mock("external-sdk", () => ({ Client: MockClient }));

describe("MyProvider", () => {
  let provider: MyProvider;
  let mockClient: MockClient;

  beforeEach(() => {
    mockClient = new MockClient();
    provider = new MyProvider(mockConfig);
  });

  test("createSession caches instance", async () => {
    const sessionId = await provider.createSession();
    expect(provider.activeSessions.has(sessionId)).toBe(true);
  });

  test("closeSession cleans state on API failure", async () => {
    const sessionId = await provider.createSession();
    mockClient.close.mockRejectedValue(new Error("API error"));
    
    await provider.closeSession(sessionId);  // Should not throw
    expect(provider.activeSessions.has(sessionId)).toBe(false);
  });

  test("scoreText handles null scores", async () => {
    const sessionId = await provider.createSession();
    mockClient.extract.mockResolvedValue({ aiScore: null });
    
    const result = await provider.scoreText(sessionId, "test");
    expect(result.aiScore).toBeNull();
  });
});
```

### Integration Test Pattern

```typescript
// tests/integration/myProvider.test.ts
// Use real API, forked pool
test("end-to-end session lifecycle", async () => {
  const provider = new MyProvider(realConfig);
  
  const sessionId = await provider.createSession();
  const scores = await provider.scoreText(sessionId, "Hello world");
  await provider.closeSession(sessionId);
  
  expect(scores.aiScore).toBeGreaterThanOrEqual(0);
}, { timeout: 30000 });
```

## Debugging Tips

1. **Session not found errors**: Check if `closeSession()` was called too early
2. **Memory leaks**: Verify `closeSession()` cleans local state in finally block
3. **Tests hanging**: Stub `setTimeout` if provider uses delays
4. **Null scores**: Check Grammarly subscription status, may need Premium
5. **Provider not loading**: Verify factory switch case matches `BROWSER_PROVIDER` enum

## Related Files

- `src/browser/provider.ts` - Interface definition and factory
- `src/browser/stagehand/` - Reference implementation (Stagehand)
- `src/browser/browserUseProvider.ts` - Alternative implementation (Browser Use)
- `src/config.ts` - Environment validation
- `tests/unit/browser/` - Provider tests
