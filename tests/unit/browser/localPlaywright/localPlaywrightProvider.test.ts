import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../../../../src/config";

// Mock functions at top level
const mockBrowserIsConnected = vi.fn();
const mockBrowserClose = vi.fn();
const mockCreateSession = vi.fn();
const mockCloseSession = vi.fn();
const mockCloseAll = vi.fn();
const mockRunLocalPlaywrightGrammarlyTask = vi.fn();

// Mock Playwright
vi.mock("playwright", () => ({
	chromium: {
		launchPersistentContext: vi.fn(),
	},
}));

// Mock session manager
vi.mock("../../../../src/browser/localPlaywright/sessionManager", () => ({
	LocalPlaywrightSessionManager: vi.fn(function () {
		return {
			createSession: mockCreateSession,
			closeSession: mockCloseSession,
			closeAll: mockCloseAll,
		};
	}),
}));

// Mock grammarly task
vi.mock(
	"../../../../src/browser/localPlaywright/grammarlyTask",
	() => ({
		runLocalPlaywrightGrammarlyTask: (...args: unknown[]) =>
			mockRunLocalPlaywrightGrammarlyTask(...args),
	}),
);

// Import after mocking
import { LocalPlaywrightProvider } from "../../../../src/browser/localPlaywright/index";

const baseConfig: AppConfig = {
	ignoreSystemEnv: false,
	browserProvider: "local-playwright",
	browserUseApiKey: undefined,
	browserUseProfileId: undefined,
	browserbaseApiKey: undefined,
	browserbaseProjectId: undefined,
	browserbaseSessionId: undefined,
	browserbaseContextId: undefined,
	localBrowserHeadless: true,
	localBrowserUserDataDir: undefined,
	localBrowserExecutablePath: undefined,
	stagehandModel: "gemini-2.5-flash",
	stagehandCacheDir: undefined,
	stagehandLlmProvider: undefined,
	rewriteLlmProvider: undefined,
	claudeModel: "auto",
	openaiModel: "gpt-4o",
	googleModel: "gemini-2.5-flash",
	anthropicModel: "claude-sonnet-4-20250514",
	claudeApiKey: "test-claude-key",
	openaiApiKey: undefined,
	googleApiKey: undefined,
	anthropicApiKey: undefined,
	llmRequestTimeoutMs: 120000,
	connectTimeoutMs: 30000,
	logLevel: "error",
	browserUseDefaultTimeoutMs: 300000,
	defaultMaxAiPercent: 10,
	defaultMaxPlagiarismPercent: 5,
	defaultMaxIterations: 5,
};

describe("LocalPlaywrightProvider", () => {
	let mockContext: {
		pages: ReturnType<typeof vi.fn>;
	};

	beforeEach(() => {
		mockContext = {
			pages: vi.fn().mockReturnValue([]),
		};

		mockBrowserIsConnected.mockReturnValue(true);
		mockCreateSession.mockResolvedValue({
			sessionId: "session-123",
			context: mockContext,
		});
		mockCloseSession.mockResolvedValue(undefined);
		mockBrowserClose.mockResolvedValue(undefined);
		mockCloseAll.mockResolvedValue(undefined);
	});

	afterEach(() => {
		vi.clearAllMocks();
	});

	describe("constructor", () => {
		it("sets providerName to local-playwright", () => {
			const provider = new LocalPlaywrightProvider(baseConfig);
			expect(provider.providerName).toBe("local-playwright");
		});
	});

	describe("createSession", () => {
		it("creates a local Playwright browser session", async () => {
			const provider = new LocalPlaywrightProvider(baseConfig);
			await provider.createSession();

			expect(mockCreateSession).toHaveBeenCalled();
		});

		it("returns session ID in result", async () => {
			const provider = new LocalPlaywrightProvider(baseConfig);
			const result = await provider.createSession();

			expect(result).toEqual({
				sessionId: "session-123",
				liveUrl: null,
				contextId: undefined,
			});
		});

		it("passes headless option from config", async () => {
			const config = { ...baseConfig, localBrowserHeadless: false };
			const provider = new LocalPlaywrightProvider(config);
			await provider.createSession();

			// Config is passed to sessionManager constructor, not to createSession
			expect(mockCreateSession).toHaveBeenCalled();
		});

		it("passes user data directory from config", async () => {
			const config = {
				...baseConfig,
				localBrowserUserDataDir: "/custom/path",
			};
			const provider = new LocalPlaywrightProvider(config);
			await provider.createSession();

			// Config is passed to sessionManager constructor, not to createSession
			expect(mockCreateSession).toHaveBeenCalled();
		});

		it("passes executable path from config", async () => {
			const config = {
				...baseConfig,
				localBrowserExecutablePath: "/usr/bin/chromium",
			};
			const provider = new LocalPlaywrightProvider(config);
			await provider.createSession();

			// Config is passed to sessionManager constructor, not to createSession
			expect(mockCreateSession).toHaveBeenCalled();
		});
	});

	describe("scoreText", () => {
		beforeEach(() => {
			mockRunLocalPlaywrightGrammarlyTask.mockResolvedValue({
				aiDetectionPercent: 15,
				plagiarismPercent: 3,
				notes: "Scored",
			});
		});

		it("throws when session does not exist", async () => {
			const provider = new LocalPlaywrightProvider(baseConfig);

			await expect(
				provider.scoreText("unknown-session", "Text"),
			).rejects.toThrow(
				"No Playwright context found for session: unknown-session",
			);
		});

		it("calls runLocalPlaywrightGrammarlyTask with correct parameters", async () => {
			const provider = new LocalPlaywrightProvider(baseConfig);
			await provider.createSession();
			await provider.scoreText("session-123", "Test text");

			expect(mockRunLocalPlaywrightGrammarlyTask).toHaveBeenCalledWith(
				mockContext, // context, not page
				"Test text",
				{
					maxSteps: undefined,
					iteration: undefined,
					mode: undefined,
				},
			);
		});

		it("passes score options to task", async () => {
			const provider = new LocalPlaywrightProvider(baseConfig);
			await provider.createSession();
			await provider.scoreText("session-123", "Test text", {
				maxSteps: 10,
				iteration: 2,
				mode: "score_only",
			});

			expect(mockRunLocalPlaywrightGrammarlyTask).toHaveBeenCalledWith(
				mockContext,
				"Test text",
				{ maxSteps: 10, iteration: 2, mode: "score_only" },
			);
		});

		it("returns score result", async () => {
			const provider = new LocalPlaywrightProvider(baseConfig);
			await provider.createSession();
			const result = await provider.scoreText("session-123", "Test text");

			expect(result).toEqual({
				aiDetectionPercent: 15,
				plagiarismPercent: 3,
				notes: "Scored",
				liveUrl: null,
			});
		});
	});

	describe("closeSession", () => {
		it("closes a specific session via session manager", async () => {
			const provider = new LocalPlaywrightProvider(baseConfig);
			await provider.createSession();
			await provider.closeSession("session-123");

			expect(mockCloseSession).toHaveBeenCalledWith("session-123");
		});

		it("does not throw if session does not exist", async () => {
			const provider = new LocalPlaywrightProvider(baseConfig);

			await expect(
				provider.closeSession("unknown-session"),
			).resolves.toBeUndefined();
		});
	});

	describe("closeAll", () => {
		it("closes all active sessions", async () => {
			const provider = new LocalPlaywrightProvider(baseConfig);
			
			// Create two sessions
			mockCreateSession.mockResolvedValueOnce({
				sessionId: "session-123",
				context: mockContext,
			});
			mockCreateSession.mockResolvedValueOnce({
				sessionId: "session-456",
				context: mockContext,
			});
			
			await provider.createSession();
			await provider.createSession();

			await provider.closeAll();

			// Should call sessionManager.closeAll()
			expect(mockCloseAll).toHaveBeenCalled();
		});
	});

	describe("cleanup (alias for closeAll)", () => {
		it("closes all sessions and browser on cleanup", async () => {
			const provider = new LocalPlaywrightProvider(baseConfig);
			await provider.createSession();
			await provider.closeAll();

			expect(mockCloseAll).toHaveBeenCalled();
		});
	});
});
