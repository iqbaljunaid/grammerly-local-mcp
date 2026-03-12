# Plan: Add Local Browser Provider (Playwright)

Convert the Grammarly MCP server to support a local browser connection as a third provider option, using Playwright with configurable headless mode and user data directory for session persistence.

## TL;DR

Add "local-playwright" as a third browser automation provider alongside existing Stagehand (Browserbase) and Browser Use Cloud providers. Gives users the option to run automation on their local machine instead of paying for cloud browser services.

**Approach:** Create new `LocalPlaywrightProvider` implementing `BrowserProvider` interface, using Playwright's native API with persistent user data directory for Grammarly login session storage.

---

## Steps

1. **Add Playwright as direct dependency** *(parallel with step 2)*
   - Add `playwright` to package.json (currently only transitive)
   - Run `pnpm add playwright` and optionally `npx playwright install chromium`

2. **Create LocalPlaywrightProvider implementation** *(parallel with step 1)*
   - Create [src/browser/localPlaywright/index.ts](src/browser/localPlaywright/index.ts) implementing `BrowserProvider`
   - Session caching with `Map<sessionId, BrowserContext>` pattern

3. **Create local session manager** *(depends on 2)*
   - Create [src/browser/localPlaywright/sessionManager.ts](src/browser/localPlaywright/sessionManager.ts)
   - Manage browser launch with persistent user data directory
   - Generate session IDs with `crypto.randomUUID()`

4. **Adapt Grammarly automation for Playwright** *(depends on 2)*
   - Create [src/browser/localPlaywright/grammarlyTask.ts](src/browser/localPlaywright/grammarlyTask.ts)
   - Port logic from [stagehand/grammarlyTask.ts](src/browser/stagehand/grammarlyTask.ts)
   - Replace Stagehand's `observe()`/`act()`/`extract()` with native Playwright locators
   - Manual score extraction via `page.textContent()` or `page.evaluate()`

5. **Update provider factory** *(depends on 2)*
   - Add `"local-playwright"` to provider enum in [src/browser/provider.ts](src/browser/provider.ts)
   - Add factory case for dynamic import

6. **Add configuration for local provider** *(depends on 5)*
   - Update [src/config.ts](src/config.ts) with new env vars:
     - `BROWSER_PROVIDER`: Add `"local-playwright"` option
     - `LOCAL_BROWSER_HEADLESS`: boolean (default: true)
     - `LOCAL_BROWSER_USER_DATA_DIR`: string (default: `.grammarly-browser-data`)
     - `LOCAL_BROWSER_EXECUTABLE_PATH`: optional custom browser path

7. **Write unit tests** *(depends on 2, 3, 4)*
   - Create [tests/unit/browser/localPlaywright/](tests/unit/browser/localPlaywright/) directory with test files
   - Mock Playwright's `chromium.launchPersistentContext()` and page API
   - Test session lifecycle and cleanup (even on errors)

8. **Create integration test** *(depends on 2, 3, 4, 6)*
   - Create [tests/integration/localPlaywrightProvider.test.ts](tests/integration/localPlaywrightProvider.test.ts)
   - Real browser launch test with `--pool=forks`

9. **Update documentation** *(depends on 6)*
   - Update [README.md](README.md): Add "Option C: Local Playwright" to Quick Start
   - Update [AGENTS.md](AGENTS.md): Add local-playwright to provider list
   - Update [CLAUDE.md](CLAUDE.md): Document new env vars
   - Update [.env.example](.env.example): Add local browser config section

10. **Update browser-provider skill** *(depends on all)*
    - Update [.github/browser-provider.skill.md](.github/browser-provider.skill.md)
    - Add "Pattern 3: Local Playwright" section

---

## Relevant Files

**Core implementation:**
- [src/browser/provider.ts](src/browser/provider.ts) — Add `"local-playwright"` enum, factory case
- [src/browser/localPlaywright/index.ts](src/browser/localPlaywright/index.ts) — New provider class *(create, reference [stagehand/index.ts](src/browser/stagehand/index.ts))*
- [src/browser/localPlaywright/sessionManager.ts](src/browser/localPlaywright/sessionManager.ts) — New session manager *(create)*
- [src/browser/localPlaywright/grammarlyTask.ts](src/browser/localPlaywright/grammarlyTask.ts) — Playwright automation *(create, port from [stagehand/grammarlyTask.ts](src/browser/stagehand/grammarlyTask.ts))*

**Configuration:**
- [src/config.ts](src/config.ts) — Add env vars, validation
- [.env.example](.env.example) — Document variables

**Testing:**
- [tests/unit/browser/localPlaywright/](tests/unit/browser/localPlaywright/) — Unit tests *(create)*
- [tests/integration/localPlaywrightProvider.test.ts](tests/integration/localPlaywrightProvider.test.ts) — Integration test *(create)*
- [tests/mocks/playwright.ts](tests/mocks/playwright.ts) — Mock Playwright API *(create)*

**Documentation:**
- [README.md](README.md), [AGENTS.md](AGENTS.md), [CLAUDE.md](CLAUDE.md) — Provider documentation
- [.github/browser-provider.skill.md](.github/browser-provider.skill.md) — Skill update

**Schema reuse:**
- [src/browser/stagehand/schemas.ts](src/browser/stagehand/schemas.ts) — Reuse Zod extraction schemas (no changes needed)

---

## Verification

1. **Build**: `pnpm build` completes without errors
2. **Type check**: `pnpm type-check` passes
3. **Unit tests**: `pnpm test:unit` maintains 85%+ coverage
4. **Integration**: `pnpm test:integration` launches local browser and scores text
5. **Manual test**: Set `BROWSER_PROVIDER=local-playwright`, run server, test all three modes
6. **Initial login flow**: Run with `LOCAL_BROWSER_HEADLESS=false`, log into Grammarly, then switch to headless

---

## Decisions

- **Provider name:** `"local-playwright"` (not "local") to allow future local providers
- **Default headless:** `true` for production; `false` for initial login/debugging
- **User data dir:** Default `.grammarly-browser-data/` (gitignored), overridable
- **Session IDs:** Use `crypto.randomUUID()` (no external dependency)
- **Browser:** Chromium only (Grammarly officially supports Chrome)
- **No LLM extraction:** Use deterministic Playwright locators (faster, free, but more brittle)
- **Backward compatible:** Existing providers unchanged; new option only

---

## Further Considerations

1. **Initial login flow** — Run once with headless=false, log in manually, persist in user data dir
   - Alternative: Add credentials to env vars and automate login (more complex)

2. **Browser binary management** — Document `npx playwright install chromium` in setup
   - Alternative: Add post-install script (slower installs)

3. **Multiple concurrent sessions** — Yes, via multiple browser contexts (similar to Stagehand)

4. **Score extraction reliability** — Start with simple text extraction, add fallback selectors
   - Consider debug logging when extraction fails
   - Future: Optional LLM-powered extraction via vision API

5. **Proxy support** — Add optional `LOCAL_BROWSER_PROXY` env var for corporate firewalls

6. **Performance vs Stagehand** — Expect faster initial connection (no Browserbase roundtrip), similar execution speed, faster extraction (no LLM), but less self-healing

---

## Implementation Notes

### Key Patterns to Reuse

**Extraction Schema Pattern** ([src/browser/stagehand/schemas.ts](src/browser/stagehand/schemas.ts)):
```typescript
export const GrammarlyExtractSchema = z.object({
  aiDetectionPercent: z.number().min(0).max(100).nullable(),
  plagiarismPercent: z.number().min(0).max(100).nullable(),
  notes: z.string(),
});
```

**Session Lifecycle Pattern**:
```typescript
try {
  const result = await provider.createSession();
  const scores = await provider.scoreText(result.sessionId, text);
} finally {
  await provider.closeSession(sessionId);  // Always execute
}
```

**Error Recovery with Local Cleanup**:
```typescript
async closeSession(sessionId: string): Promise<void> {
  try {
    await this.browser.close();
  } catch (error) {
    log("warn", "Failed to close browser", { sessionId, error });
  } finally {
    this.activeSessions.delete(sessionId);  // Always cleanup
  }
}
```

---

## Technical Details

### Playwright API Usage

**Launch persistent context** (with user data directory):
```typescript
import { chromium } from 'playwright';

const context = await chromium.launchPersistentContext(userDataDir, {
  headless: config.localBrowserHeadless,
  executablePath: config.localBrowserExecutablePath,
  args: ['--disable-blink-features=AutomationControlled'],
});
```

**Score extraction pattern** (replace Stagehand's LLM extract):
```typescript
// Find AI detection percentage
const aiScoreElement = await page.locator('[data-testid="ai-score"]').first();
const aiScoreText = await aiScoreElement.textContent();
const aiScore = parseFloat(aiScoreText?.match(/\d+/)?.[0] || '0');

// Find plagiarism percentage
const plagiarismElement = await page.locator('[data-testid="plagiarism-score"]').first();
const plagiarismText = await plagiarismElement.textContent();
const plagiarismScore = parseFloat(plagiarismText?.match(/\d+/)?.[0] || '0');
```

### Directory Structure

```
src/browser/localPlaywright/
├── index.ts              # LocalPlaywrightProvider class
├── sessionManager.ts     # Browser launch & session management
└── grammarlyTask.ts      # Grammarly UI automation

tests/unit/browser/localPlaywright/
├── localPlaywrightProvider.test.ts
├── sessionManager.test.ts
└── grammarlyTask.test.ts
```

---

Ready to implement! 🚀
