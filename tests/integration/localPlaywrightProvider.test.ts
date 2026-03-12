import { describe, expect, it } from "vitest";

/**
 * Integration tests for LocalPlaywrightProvider.
 *
 * Note: Full integration tests require complex module mocking that conflicts with
 * the eager validation in LocalPlaywrightSessionManager's constructor. These tests
 * are kept minimal and focused on interface compliance.
 *
 * For comprehensive provider testing, use:
 * - End-to-end tests with real Playwright browser (manual login required)
 * - Manual testing via the MCP server with LOCAL_BROWSER_* env vars
 */
describe("LocalPlaywrightProvider interface compliance", () => {
	it("exports LocalPlaywrightProvider class", async () => {
		// Dynamic import to avoid constructor side effects
		const mod = await import("../../src/browser/localPlaywright");
		expect(mod.LocalPlaywrightProvider).toBeDefined();
		expect(typeof mod.LocalPlaywrightProvider).toBe("function");
	});

	it("exports LocalPlaywrightSessionManager class", async () => {
		const mod = await import("../../src/browser/localPlaywright");
		expect(mod.LocalPlaywrightSessionManager).toBeDefined();
		expect(typeof mod.LocalPlaywrightSessionManager).toBe("function");
	});

	it("exports runLocalPlaywrightGrammarlyTask function", async () => {
		const mod = await import("../../src/browser/localPlaywright");
		expect(mod.runLocalPlaywrightGrammarlyTask).toBeDefined();
		expect(typeof mod.runLocalPlaywrightGrammarlyTask).toBe("function");
	});
});

describe("LocalPlaywrightProvider implements BrowserProvider interface", () => {
	it("has required properties and methods", async () => {
		const mod = await import("../../src/browser/localPlaywright");
		const instance = Object.getOwnPropertyNames(
			mod.LocalPlaywrightProvider.prototype,
		);

		// Check interface methods exist
		expect(instance).toContain("createSession");
		expect(instance).toContain("scoreText");
		expect(instance).toContain("closeSession");
		expect(instance).toContain("cleanup");
	});
});
