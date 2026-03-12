import { randomUUID } from "node:crypto";
import { type Browser, type BrowserContext, chromium } from "playwright";
import type { AppConfig } from "../../config";
import { log } from "../../config";

export interface SessionInfo {
  sessionId: string;
  context: BrowserContext;
}

/**
 * Manages local Playwright browser sessions with persistent user data directory.
 * Supports session persistence for Grammarly login across runs.
 */
export class LocalPlaywrightSessionManager {
  private readonly config: AppConfig;
  private browser: Browser | null = null;
  private activeSessions: Map<string, BrowserContext> = new Map();

  constructor(config: AppConfig) {
    this.config = config;
  }

  /**
   * Get or create a browser instance with persistent context.
   */
  private async getBrowser(): Promise<Browser> {
    if (this.browser?.isConnected()) {
      return this.browser;
    }

    const userDataDir =
      this.config.localBrowserUserDataDir || ".grammarly-browser-data";
    const headless = this.config.localBrowserHeadless ?? true;

    log("debug", "Launching Playwright browser", {
      userDataDir,
      headless,
      executablePath: this.config.localBrowserExecutablePath || "bundled",
    });

    // Launch persistent context (browser + user data directory combined)
    const context = await chromium.launchPersistentContext(userDataDir, {
      headless,
      executablePath: this.config.localBrowserExecutablePath
        ? this.config.localBrowserExecutablePath
        : undefined,
      args: [
        "--disable-blink-features=AutomationControlled",
        "--disable-features=IsolateOrigins,site-per-process",
      ],
      viewport: { width: 1280, height: 720 },
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    });

    // Store the browser reference from the context
    this.browser = context.browser();

    if (!this.browser) {
      throw new Error("Failed to get browser from context");
    }

    log("info", "Playwright browser launched successfully", {
      headless,
      userDataDir,
    });

    return this.browser;
  }

  /**
   * Create a new browser session (context).
   */
  async createSession(): Promise<SessionInfo> {
    const sessionId = randomUUID();

    log("debug", "Creating new Playwright session", { sessionId });

    const browser = await this.getBrowser();

    // For persistent context, we already have a context from launch
    // Create a new page in that context
    const contexts = browser.contexts();
    const context = contexts[0];

    if (!context) {
      throw new Error("No browser context available after launch");
    }

    this.activeSessions.set(sessionId, context);

    log("info", "Local Playwright session created", {
      sessionId,
      pages: context.pages().length,
    });

    return {
      sessionId,
      context,
    };
  }

  /**
   * Get an existing session context.
   */
  getSession(sessionId: string): BrowserContext | undefined {
    return this.activeSessions.get(sessionId);
  }

  /**
   * Close a session and cleanup.
   */
  async closeSession(sessionId: string): Promise<void> {
    log("debug", "Closing local Playwright session", { sessionId });

    const context = this.activeSessions.get(sessionId);

    if (context) {
      try {
        // Close all pages in the context
        const pages = context.pages();
        await Promise.all(
          pages.map((page) =>
            page.close().catch(() => {
              // Ignore page close errors
            }),
          ),
        );
      } catch (error) {
        log("warn", "Failed to close Playwright context pages", {
          sessionId,
          error,
        });
      } finally {
        // Always remove from active sessions
        this.activeSessions.delete(sessionId);
      }
    }

    log("info", "Local Playwright session closed", { sessionId });
  }

  /**
   * Close all sessions and the browser.
   */
  async closeAll(): Promise<void> {
    log("debug", "Closing all Playwright sessions and browser");

    // Close all active sessions
    const sessionIds = Array.from(this.activeSessions.keys());
    await Promise.all(
      sessionIds.map((id) =>
        this.closeSession(id).catch(() => {
          // Ignore errors during cleanup
        }),
      ),
    );

    // Close browser
    if (this.browser) {
      try {
        await this.browser.close();
        this.browser = null;
      } catch (error) {
        log("warn", "Failed to close Playwright browser", { error });
      }
    }

    log("info", "All Playwright sessions and browser closed");
  }
}
