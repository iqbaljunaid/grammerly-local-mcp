import type { BrowserContext } from "playwright";
import type { AppConfig } from "../../config";
import { log } from "../../config";
import type {
  BrowserProvider,
  GrammarlyScoreResult,
  ScoreOptions,
  SessionOptions,
  SessionResult,
} from "../provider";
import { runLocalPlaywrightGrammarlyTask } from "./grammarlyTask";
import { LocalPlaywrightSessionManager } from "./sessionManager";

/**
 * Local Playwright provider implementation.
 * Runs browser automation on local machine using Playwright with persistent user data directory.
 */
export class LocalPlaywrightProvider implements BrowserProvider {
  readonly providerName = "local-playwright" as const;
  private readonly sessionManager: LocalPlaywrightSessionManager;
  private activeContexts: Map<string, BrowserContext> = new Map();

  constructor(config: AppConfig) {
    this.sessionManager = new LocalPlaywrightSessionManager(config);
  }

  async createSession(options?: SessionOptions): Promise<SessionResult> {
    log("debug", "LocalPlaywrightProvider: Creating session", options);

    try {
      // Create a new session with persistent context
      const sessionInfo = await this.sessionManager.createSession();

      // Store the context
      this.activeContexts.set(sessionInfo.sessionId, sessionInfo.context);

      log("info", "LocalPlaywrightProvider: Session created", {
        sessionId: sessionInfo.sessionId,
        pages: sessionInfo.context.pages().length,
      });

      return {
        sessionId: sessionInfo.sessionId,
        liveUrl: null, // No remote URL for local browser
        contextId: undefined,
      };
    } catch (error) {
      log("error", "LocalPlaywrightProvider: Failed to create session", {
        error,
      });
      throw error;
    }
  }

  async scoreText(
    sessionId: string,
    text: string,
    options?: ScoreOptions,
  ): Promise<GrammarlyScoreResult> {
    log("debug", "LocalPlaywrightProvider: Scoring text", {
      sessionId,
      textLength: text.length,
      options,
    });

    const context = this.activeContexts.get(sessionId);
    if (!context) {
      throw new Error(`No Playwright context found for session: ${sessionId}`);
    }

    const result = await runLocalPlaywrightGrammarlyTask(context, text, {
      maxSteps: options?.maxSteps,
      iteration: options?.iteration,
      mode: options?.mode,
    });

    return {
      aiDetectionPercent: result.aiDetectionPercent,
      plagiarismPercent: result.plagiarismPercent,
      notes: result.notes,
      liveUrl: null, // No remote URL for local browser
    };
  }

  async closeSession(sessionId: string): Promise<void> {
    log("debug", "LocalPlaywrightProvider: Closing session", { sessionId });

    try {
      // Close session via session manager
      await this.sessionManager.closeSession(sessionId);
    } catch (error) {
      log("warn", "Failed to close Playwright session", { error });
    } finally {
      // Always clean local state
      this.activeContexts.delete(sessionId);
    }

    log("info", "LocalPlaywrightProvider: Session closed", { sessionId });
  }

  /**
   * Close all sessions and cleanup.
   * Call this when shutting down the provider.
   */
  async closeAll(): Promise<void> {
    log("debug", "LocalPlaywrightProvider: Closing all sessions");

    const sessionIds = Array.from(this.activeContexts.keys());

    await Promise.all(
      sessionIds.map((id) =>
        this.closeSession(id).catch(() => {
          // Ignore errors during cleanup
        }),
      ),
    );

    await this.sessionManager.closeAll();

    log("info", "LocalPlaywrightProvider: All sessions closed");
  }
}
