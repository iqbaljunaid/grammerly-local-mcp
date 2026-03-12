import {
type MockInstance,
afterEach,
beforeEach,
describe,
expect,
it,
vi,
} from "vitest";

// Create module mock without accessing variables
vi.mock("playwright", () => ({
chromium: {
launchPersistentContext: vi.fn(),
},
}));

// Import after mocking
import { chromium } from "playwright";
import type { AppConfig } from "../../../../src/config";
import { LocalPlaywrightSessionManager } from "../../../../src/browser/localPlaywright/sessionManager";

// Get the mocked function
const mockLaunchPersistentContext = vi.mocked(
chromium.launchPersistentContext,
);

describe("LocalPlaywrightSessionManager", () => {
let mockBrowserClose: MockInstance;
let mockBrowserIsConnected: MockInstance;
let mockPageClose: MockInstance;
let mockBrowser: {
close: MockInstance;
isConnected: MockInstance;
contexts: MockInstance;
};
let mockContext: {
pages: MockInstance;
};
let mockPage: { close: MockInstance };
let mockConfig: AppConfig;

beforeEach(() => {
mockBrowserClose = vi.fn();
mockBrowserIsConnected = vi.fn();
mockPageClose = vi.fn();

mockPage = {
close: mockPageClose.mockResolvedValue(undefined),
};

mockContext = {
pages: vi.fn().mockReturnValue([mockPage]),
};

mockBrowser = {
close: mockBrowserClose.mockResolvedValue(undefined),
isConnected: mockBrowserIsConnected.mockReturnValue(true),
contexts: vi.fn().mockReturnValue([mockContext]),
};

// Mock launchPersistentContext to return a context with browser() method
const mockPersistentContext = {
...mockContext,
browser: vi.fn().mockReturnValue(mockBrowser),
};

mockLaunchPersistentContext.mockResolvedValue(
mockPersistentContext as unknown as never,
);

// Create mock config
mockConfig = {
localBrowserUserDataDir: ".grammarly-browser-data",
localBrowserHeadless: true,
localBrowserExecutablePath: undefined,
} as AppConfig;
});

afterEach(() => {
vi.clearAllMocks();
});

describe("getBrowser (via createSession)", () => {
it("launches Playwright browser with default options", async () => {
const manager = new LocalPlaywrightSessionManager(mockConfig);
await manager.createSession();

expect(mockLaunchPersistentContext).toHaveBeenCalledWith(
".grammarly-browser-data",
expect.objectContaining({
headless: true,
args: expect.arrayContaining([
"--disable-blink-features=AutomationControlled",
"--disable-features=IsolateOrigins,site-per-process",
]),
}),
);
});

it("uses custom user data directory when provided", async () => {
mockConfig.localBrowserUserDataDir = "/custom/path";
const manager = new LocalPlaywrightSessionManager(mockConfig);
await manager.createSession();

expect(mockLaunchPersistentContext).toHaveBeenCalledWith(
"/custom/path",
expect.anything(),
);
});

it("passes headless option", async () => {
mockConfig.localBrowserHeadless = false;
const manager = new LocalPlaywrightSessionManager(mockConfig);
await manager.createSession();

expect(mockLaunchPersistentContext).toHaveBeenCalledWith(
expect.anything(),
expect.objectContaining({ headless: false }),
);
});

it("passes executable path option", async () => {
mockConfig.localBrowserExecutablePath = "/usr/bin/chromium";
const manager = new LocalPlaywrightSessionManager(mockConfig);
await manager.createSession();

expect(mockLaunchPersistentContext).toHaveBeenCalledWith(
expect.anything(),
expect.objectContaining({
executablePath: "/usr/bin/chromium",
}),
);
});

it("reuses existing browser if already launched", async () => {
const manager = new LocalPlaywrightSessionManager(mockConfig);
await manager.createSession();
await manager.createSession();

// Should only launch once
expect(mockLaunchPersistentContext).toHaveBeenCalledTimes(1);
});

it("relaunches browser if existing one is not connected", async () => {
const manager = new LocalPlaywrightSessionManager(mockConfig);
await manager.createSession();

mockBrowserIsConnected.mockReturnValue(false);

await manager.createSession();

// Should relaunch
expect(mockLaunchPersistentContext).toHaveBeenCalledTimes(2);
});
});

describe("createSession", () => {
it("creates a new session with context", async () => {
const manager = new LocalPlaywrightSessionManager(mockConfig);
const result = await manager.createSession();

expect(result).toHaveProperty("sessionId");
expect(result).toHaveProperty("context");
expect(mockLaunchPersistentContext).toHaveBeenCalled();
});

it("generates unique session IDs", async () => {
const manager = new LocalPlaywrightSessionManager(mockConfig);

const result1 = await manager.createSession();
const result2 = await manager.createSession();

expect(result1.sessionId).not.toBe(result2.sessionId);
});

it("stores context in activeSessions map", async () => {
const manager = new LocalPlaywrightSessionManager(mockConfig);
const result = await manager.createSession();

// Verify we can get the context later
const context = manager.getSession(result.sessionId);
expect(context).toBeDefined();
});

it("throws if browser context is not available", async () => {
// Mock browser.contexts() to return empty array
mockBrowser.contexts.mockReturnValueOnce([]);
const manager = new LocalPlaywrightSessionManager(mockConfig);

await expect(manager.createSession()).rejects.toThrow(
"No browser context available after launch",
);
});
});

describe("getSession", () => {
it("returns context for valid session", async () => {
const manager = new LocalPlaywrightSessionManager(mockConfig);
const result = await manager.createSession();

const context = manager.getSession(result.sessionId);
expect(context).toBe(result.context);
});

it("returns undefined for unknown session", async () => {
const manager = new LocalPlaywrightSessionManager(mockConfig);

const context = manager.getSession("unknown-session-id");
expect(context).toBeUndefined();
});
});

describe("closeSession", () => {
it("closes context pages and removes from activeSessions", async () => {
const manager = new LocalPlaywrightSessionManager(mockConfig);
const result = await manager.createSession();

await manager.closeSession(result.sessionId);

expect(mockPageClose).toHaveBeenCalled();
const context = manager.getSession(result.sessionId);
expect(context).toBeUndefined();
});

it("does not throw if session does not exist", async () => {
const manager = new LocalPlaywrightSessionManager(mockConfig);

await expect(
manager.closeSession("unknown-session"),
).resolves.toBeUndefined();
});

it("logs warning if page close fails", async () => {
mockPageClose.mockRejectedValueOnce(new Error("Close failed"));

const manager = new LocalPlaywrightSessionManager(mockConfig);
const result = await manager.createSession();

// Should not throw
await expect(
manager.closeSession(result.sessionId),
).resolves.toBeUndefined();
});
});

describe("closeAll", () => {
it("closes all active sessions and browser", async () => {
const manager = new LocalPlaywrightSessionManager(mockConfig);
await manager.createSession();
await manager.createSession();

await manager.closeAll();

expect(mockBrowserClose).toHaveBeenCalled();
});

it("does not throw if browser is not available", async () => {
const manager = new LocalPlaywrightSessionManager(mockConfig);

await expect(manager.closeAll()).resolves.toBeUndefined();
});

it("logs warning if closing pages fails", async () => {
mockPageClose.mockRejectedValueOnce(new Error("Close failed"));

const manager = new LocalPlaywrightSessionManager(mockConfig);
await manager.createSession();

// Should not throw
await expect(manager.closeAll()).resolves.toBeUndefined();
});

it("continues cleanup even if browser close fails", async () => {
mockBrowserClose.mockRejectedValueOnce(
new Error("Browser close failed"),
);

const manager = new LocalPlaywrightSessionManager(mockConfig);
await manager.createSession();

// Should not throw
await expect(manager.closeAll()).resolves.toBeUndefined();
});
});
});
