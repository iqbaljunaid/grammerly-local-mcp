import {
	type MockInstance,
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";

// Mock the config module for logging
vi.mock("../../../../src/config", () => ({
	log: vi.fn(),
}));

// Stub setTimeout to prevent actual delays from sleep() calls
vi.stubGlobal(
	"setTimeout",
	vi.fn((cb: () => void) => {
		cb();
		return 0 as unknown as NodeJS.Timeout;
	}),
);

// Mock functions at top level
const mockPageGoto = vi.fn();
const mockPageUrl = vi.fn();
const mockPageLocator = vi.fn();
const mockPageWaitForTimeout = vi.fn();
const mockPageWaitForLoadState = vi.fn();
const mockContextPages = vi.fn();
const mockContextNewPage = vi.fn();
const mockLocatorIsVisible = vi.fn();
const mockLocatorClick = vi.fn();
const mockLocatorFill = vi.fn();
const mockLocatorTextContent = vi.fn();
const mockLocatorType = vi.fn();
const mockLocatorFirst = vi.fn();
const mockKeyboardPress = vi.fn();

// Create mock Page factory
function createMockPage(url = "https://other-site.com") {
	const mockLocator = {
		isVisible: mockLocatorIsVisible,
		click: mockLocatorClick,
		fill: mockLocatorFill,
		textContent: mockLocatorTextContent,
		type: mockLocatorType,
		first: mockLocatorFirst,
	};

	// Make first() return the locator itself for chaining
	mockLocatorFirst.mockReturnValue(mockLocator);

	return {
		goto: mockPageGoto.mockResolvedValue(undefined),
		url: mockPageUrl.mockReturnValue(url),
		locator: mockPageLocator.mockReturnValue(mockLocator),
		waitForTimeout: mockPageWaitForTimeout.mockResolvedValue(undefined),
		waitForLoadState: mockPageWaitForLoadState.mockResolvedValue(
			undefined,
		),
		keyboard: {
			press: mockKeyboardPress.mockResolvedValue(undefined),
		},
	};
}

// Create mock BrowserContext factory
function createMockContext(page: ReturnType<typeof createMockPage>) {
	return {
		pages: mockContextPages.mockReturnValue([page]),
		newPage: mockContextNewPage.mockResolvedValue(page),
	};
}

// Import after mocking
import type { BrowserContext } from "playwright";
import { runLocalPlaywrightGrammarlyTask } from "../../../../src/browser/localPlaywright/grammarlyTask";

describe("runLocalPlaywrightGrammarlyTask", () => {
	let mockPage: ReturnType<typeof createMockPage>;
	let mockContext: ReturnType<typeof createMockContext>;

	beforeEach(() => {
		vi.clearAllMocks();

		mockPage = createMockPage("https://app.grammarly.com");
		mockContext = createMockContext(mockPage);

		// Default successful mocks (no textContent defaults - each test sets its own)
		mockLocatorIsVisible.mockResolvedValue(true);
		mockLocatorClick.mockResolvedValue(undefined);
		mockLocatorFill.mockResolvedValue(undefined);
		mockLocatorType.mockResolvedValue(undefined);
	});

	afterEach(() => {
		vi.resetAllMocks();
	});

	describe("navigation", () => {
		it("navigates to Grammarly when not already there", async () => {
			mockPage = createMockPage("https://other-site.com");
			mockContext = createMockContext(mockPage);

			// Setup mocks for full workflow
			mockLocatorIsVisible
				.mockResolvedValueOnce(true) // New doc button
				.mockResolvedValueOnce(true) // Editor
				.mockResolvedValueOnce(true); // AI button

			mockLocatorTextContent
				.mockResolvedValueOnce("15%")
				.mockResolvedValueOnce("3%")
				.mockResolvedValueOnce("85");

			await runLocalPlaywrightGrammarlyTask(
				mockContext as unknown as BrowserContext,
				"Test text",
			);

			expect(mockPageGoto).toHaveBeenCalledWith(
				"https://app.grammarly.com",
				{
					waitUntil: "networkidle",
					timeout: 30000,
				},
			);
		});

		it("skips navigation if already on Grammarly", async () => {
			mockPage = createMockPage("https://app.grammarly.com/docs/123");
			mockContext = createMockContext(mockPage);

			// Setup mocks for full workflow
			mockLocatorIsVisible
				.mockResolvedValueOnce(true) // New doc button
				.mockResolvedValueOnce(true) // Editor
				.mockResolvedValueOnce(true); // AI button

			mockLocatorTextContent
				.mockResolvedValueOnce("15%")
				.mockResolvedValueOnce("3%")
				.mockResolvedValueOnce("85");

			await runLocalPlaywrightGrammarlyTask(
				mockContext as unknown as BrowserContext,
				"Test text",
			);

			expect(mockPageGoto).not.toHaveBeenCalled();
		});
	});

	describe("new document creation", () => {
		it("clicks new document button", async () => {
			mockLocatorIsVisible
				.mockResolvedValueOnce(true) // New doc button
				.mockResolvedValueOnce(true) // Editor
				.mockResolvedValueOnce(true); // AI button

			mockLocatorTextContent
				.mockResolvedValueOnce("15%")
				.mockResolvedValueOnce("3%")
				.mockResolvedValueOnce("85");

			await runLocalPlaywrightGrammarlyTask(
				mockContext as unknown as BrowserContext,
				"Test text",
			);

			expect(mockLocatorClick).toHaveBeenCalled();
		});

		it("tries multiple selectors until one is visible", async () => {
			mockLocatorIsVisible
				.mockResolvedValueOnce(false) // First new doc selector fails
				.mockResolvedValueOnce(true) // Second new doc selector succeeds
				.mockResolvedValueOnce(true) // Editor
				.mockResolvedValueOnce(true); // AI button

			mockLocatorTextContent
				.mockResolvedValueOnce("15%")
				.mockResolvedValueOnce("3%")
				.mockResolvedValueOnce("85");

			await runLocalPlaywrightGrammarlyTask(
				mockContext as unknown as BrowserContext,
				"Test text",
			);

			// Should try multiple selectors: 2 for new doc button, then editor, then AI
			expect(mockLocatorIsVisible).toHaveBeenCalled();
			expect(mockLocatorIsVisible.mock.calls.length).toBeGreaterThanOrEqual(
				2,
			);
		});

		it("navigates directly when no new document button found", async () => {
			// All new doc button selectors fail
			mockLocatorIsVisible
				.mockResolvedValueOnce(false)
				.mockResolvedValueOnce(false)
				.mockResolvedValueOnce(false)
				.mockResolvedValueOnce(false)
				.mockResolvedValueOnce(false)
				// Then editor is found
				.mockResolvedValueOnce(true);

			await runLocalPlaywrightGrammarlyTask(
				mockContext as unknown as BrowserContext,
				"Test text",
			);

			// Should navigate directly to new doc page
			expect(mockPageGoto).toHaveBeenCalledWith(
				"https://app.grammarly.com/docs/new",
			);
		});
	});

	describe("text input", () => {
		it("fills editor with text", async () => {
			mockLocatorIsVisible
				.mockResolvedValueOnce(true) // New doc button
				.mockResolvedValueOnce(true) // Editor
				.mockResolvedValueOnce(true); // AI button

			mockLocatorTextContent
				.mockResolvedValueOnce("15%")
				.mockResolvedValueOnce("3%")
				.mockResolvedValueOnce("85");

			await runLocalPlaywrightGrammarlyTask(
				mockContext as unknown as BrowserContext,
				"Test text",
			);

			// For short text (<=500), it calls type() instead of fill()
			expect(mockLocatorType).toHaveBeenCalledWith("Test text", {
				delay: 10,
			});
		});

		it("truncates text longer than 8000 characters", async () => {
			const longText = "a".repeat(10000);

			mockLocatorIsVisible
				.mockResolvedValueOnce(true) // New doc button
				.mockResolvedValueOnce(true) // Editor
				.mockResolvedValueOnce(true); // AI button

			mockLocatorTextContent
				.mockResolvedValueOnce("15%")
				.mockResolvedValueOnce("3%")
				.mockResolvedValueOnce("85");

			await runLocalPlaywrightGrammarlyTask(
				mockContext as unknown as BrowserContext,
				longText,
			);

			// For long text (>500), it calls fill() with truncated text
			expect(mockLocatorFill).toHaveBeenCalledWith("a".repeat(8000));
		});

		it("throws if editor not found", async () => {
			// New doc button succeeds on first try
			mockLocatorIsVisible.mockResolvedValueOnce(true);
			// Then all 4 editor selectors fail
		for (let i = 0; i < 4; i++) {
			mockLocatorIsVisible.mockResolvedValueOnce(false);
		}
		// Ensure all subsequent calls also fail
		mockLocatorIsVisible.mockResolvedValue(false);

			await expect(
				runLocalPlaywrightGrammarlyTask(
					mockContext as unknown as BrowserContext,
					"Test text",
				),
			).rejects.toThrow("Could not find Grammarly editor");
		});
	});

	describe("AI detection", () => {
		it("extracts AI detection score", async () => {
			// Setup: new doc button (1 call), editor (1 call), AI button (1 call)
			mockLocatorIsVisible
				.mockResolvedValueOnce(true) // New doc button
				.mockResolvedValueOnce(true) // Editor
				.mockResolvedValueOnce(true); // AI button

			mockLocatorTextContent
				.mockResolvedValueOnce("15%") // AI detection
				.mockResolvedValueOnce("3%") // Plagiarism
				.mockResolvedValueOnce("85"); // Overall score

			const result = await runLocalPlaywrightGrammarlyTask(
				mockContext as unknown as BrowserContext,
				"Test text",
			);

			expect(result.aiDetectionPercent).toBe(15);
		});

		it("returns null when AI detection button not found", async () => {
			// New doc button succeeds, editor succeeds, all 6 AI button selectors fail
			mockLocatorIsVisible
				.mockResolvedValueOnce(true) // New doc button
				.mockResolvedValueOnce(true) // Editor
				.mockResolvedValue(false); // All AI button selectors fail (6 of them)

			// No AI score found, but other scores are OK
			mockLocatorTextContent
				.mockResolvedValueOnce(null) // AI score attempts will fail
				.mockResolvedValueOnce(null)
				.mockResolvedValueOnce(null)
				.mockResolvedValueOnce(null)
				.mockResolvedValueOnce("3%") // Plagiarism
				.mockResolvedValueOnce("85"); // Overall

			const result = await runLocalPlaywrightGrammarlyTask(
				mockContext as unknown as BrowserContext,
				"Test text",
			);

			expect(result.aiDetectionPercent).toBeNull();
		});

		it("handles non-numeric AI detection values", async () => {
			mockLocatorIsVisible
				.mockResolvedValueOnce(true) // New doc button
				.mockResolvedValueOnce(true) // Editor
				.mockResolvedValueOnce(true); // AI button

			// First textContent call returns N/A, then other scores
			mockLocatorTextContent
				.mockResolvedValueOnce("N/A") // AI detection non-numeric on first selector
				.mockResolvedValueOnce(null) // Try other AI selectors, all fail
				.mockResolvedValueOnce(null)
				.mockResolvedValueOnce(null)
				.mockResolvedValueOnce("3%") // Plagiarism
				.mockResolvedValueOnce("85"); // Overall

			const result = await runLocalPlaywrightGrammarlyTask(
				mockContext as unknown as BrowserContext,
				"Test text",
			);

			expect(result.aiDetectionPercent).toBeNull();
		});
	});

	describe("plagiarism detection", () => {
		it("extracts plagiarism score", async () => {
			mockLocatorIsVisible
				.mockResolvedValueOnce(true) // New doc button
				.mockResolvedValueOnce(true) // Editor
				.mockResolvedValueOnce(true); // AI button

			mockLocatorTextContent
				.mockResolvedValueOnce("15%")
				.mockResolvedValueOnce("3%")
				.mockResolvedValueOnce("85");

			const result = await runLocalPlaywrightGrammarlyTask(
				mockContext as unknown as BrowserContext,
				"Test text",
			);

			expect(result.plagiarismPercent).toBe(3);
		});

		it("returns null when plagiarism score not found", async () => {
			mockLocatorIsVisible
				.mockResolvedValueOnce(true) // New doc button
				.mockResolvedValueOnce(true) // Editor
				.mockResolvedValueOnce(true); // AI button

			mockLocatorTextContent
				.mockResolvedValueOnce("15%") // AI detection
				.mockResolvedValueOnce(null) // All plagiarism selectors fail
				.mockResolvedValueOnce(null)
				.mockResolvedValueOnce(null)
				.mockResolvedValueOnce(null)
				.mockResolvedValueOnce(null)
				.mockResolvedValueOnce("85"); // Overall

			const result = await runLocalPlaywrightGrammarlyTask(
				mockContext as unknown as BrowserContext,
				"Test text",
			);

			expect(result.plagiarismPercent).toBeNull();
		});
	});

	describe("overall score", () => {
		it("extracts overall score", async () => {
			mockLocatorIsVisible
				.mockResolvedValueOnce(true) // New doc button
				.mockResolvedValueOnce(true) // Editor
				.mockResolvedValueOnce(true); // AI button

			mockLocatorTextContent
				.mockResolvedValueOnce("15%")
				.mockResolvedValueOnce("3%")
				.mockResolvedValueOnce("85");

			const result = await runLocalPlaywrightGrammarlyTask(
				mockContext as unknown as BrowserContext,
				"Test text",
			);

			expect(result.overallScore).toBe(85);
		});

		it("returns null when overall score not found", async () => {
			mockLocatorIsVisible
				.mockResolvedValueOnce(true) // New doc button
				.mockResolvedValueOnce(true) // Editor
				.mockResolvedValueOnce(true); // AI button

			mockLocatorTextContent
				.mockResolvedValueOnce("15%") // AI detection
				.mockResolvedValueOnce("3%") // Plagiarism
				.mockResolvedValueOnce(null) // All overall selectors fail
				.mockResolvedValueOnce(null)
				.mockResolvedValueOnce(null)
				.mockResolvedValueOnce(null);

			const result = await runLocalPlaywrightGrammarlyTask(
				mockContext as unknown as BrowserContext,
				"Test text",
			);

			expect(result.overallScore).toBeNull();
		});
	});

	describe("complete workflow", () => {
		it("returns all scores successfully", async () => {
			mockLocatorIsVisible
				.mockResolvedValueOnce(true) // New doc button
				.mockResolvedValueOnce(true) // Editor
				.mockResolvedValueOnce(true); // AI button

			mockLocatorTextContent
				.mockResolvedValueOnce("12%")
				.mockResolvedValueOnce("5%")
				.mockResolvedValueOnce("92");

			const result = await runLocalPlaywrightGrammarlyTask(
				mockContext as unknown as BrowserContext,
				"Test text",
			);

			expect(result).toMatchObject({
				aiDetectionPercent: 12,
				plagiarismPercent: 5,
				overallScore: 92,
			});
			expect(result.notes).toContain("12%");
			expect(result.notes).toContain("5%");
			expect(result.notes).toContain("92");
		});

		it("handles partial results gracefully", async () => {
			mockLocatorIsVisible
				.mockResolvedValueOnce(true) // New doc button
				.mockResolvedValueOnce(true) // Editor
				.mockResolvedValueOnce(true); // AI button

			// No AI score found across all 4 selectors
			mockLocatorTextContent
				.mockResolvedValueOnce(null) // AI detection fails
				.mockResolvedValueOnce(null)
				.mockResolvedValueOnce(null)
				.mockResolvedValueOnce(null)
				.mockResolvedValueOnce("3%") // Plagiarism succeeds
				.mockResolvedValueOnce("85"); // Overall succeeds

			const result = await runLocalPlaywrightGrammarlyTask(
				mockContext as unknown as BrowserContext,
				"Test text",
			);

			expect(result).toMatchObject({
				aiDetectionPercent: null,
				plagiarismPercent: 3,
				overallScore: 85,
			});
		});
	});
});
