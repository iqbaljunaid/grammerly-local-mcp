import type { BrowserContext } from "playwright";
import { log } from "../../config";
import { GrammarlyExtractSchema } from "../stagehand/schemas";

const MAX_TEXT_LENGTH = 8000;

export interface GrammarlyTaskOptions {
  maxSteps?: number;
  iteration?: number;
  mode?: string;
}

export interface GrammarlyTaskResult {
  aiDetectionPercent: number | null;
  plagiarismPercent: number | null;
  overallScore?: number | null;
  notes: string;
}

/**
 * Sleep utility
 */
async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Extract score from text content (e.g., "75%" -> 75)
 */
function extractPercentage(text: string | null): number | null {
  if (!text) {
    return null;
  }
  const match = text.match(/(\d+(?:\.\d+)?)\s*%?/);
  if (!match || !match[1]) {
    return null;
  }
  return parseFloat(match[1]);
}

/**
 * Run Grammarly scoring task using native Playwright locators.
 * Navigates to Grammarly, creates document, pastes text, and extracts scores.
 */
export async function runLocalPlaywrightGrammarlyTask(
  context: BrowserContext,
  text: string,
  options?: GrammarlyTaskOptions,
): Promise<GrammarlyTaskResult> {
  const truncatedText =
    text.length > MAX_TEXT_LENGTH ? text.slice(0, MAX_TEXT_LENGTH) : text;

  log("debug", "Starting local Playwright Grammarly scoring task", {
    textLength: text.length,
    truncated: text.length > MAX_TEXT_LENGTH,
    iteration: options?.iteration,
    mode: options?.mode,
  });

  // Get or create a page
  const pages = context.pages();
  const page = pages.length > 0 ? pages[0] : await context.newPage();

  if (!page) {
    throw new Error("Failed to get or create page");
  }

  try {
    // Step 1: Navigate to Grammarly if not already there
    const currentUrl = page.url();
    if (!currentUrl.includes("app.grammarly.com")) {
      log("debug", "Navigating to Grammarly");
      await page.goto("https://app.grammarly.com", {
        waitUntil: "networkidle",
        timeout: 30000,
      });
    }

    // Step 2: Create a new document
    log("debug", "Looking for new document button");

    // Try multiple selectors for the "New" button
    const newDocSelectors = [
      'button:has-text("New")',
      'a:has-text("New")',
      '[data-qa="new-document-button"]',
      'button[aria-label*="New"]',
      'button:has-text("+")',
    ];

    let clicked = false;
    for (const selector of newDocSelectors) {
      try {
        const element = page.locator(selector).first();
        if (await element.isVisible({ timeout: 2000 })) {
          log("debug", "Found new document button", { selector });
          await element.click();
          clicked = true;
          break;
        }
      } catch {
        // Selector not found, try next
      }
    }

    if (!clicked) {
      log(
        "warn",
        "Could not find new document button, attempting direct navigation",
      );
      await page.goto("https://app.grammarly.com/docs/new");
    }

    // Step 3: Wait for editor to load
    await page.waitForLoadState("domcontentloaded");
    await sleep(1500); // Allow editor to initialize

    // Step 4: Clear any existing content and paste new text
    log("debug", "Pasting text into editor");

    // Find the editor (contenteditable element)
    const editorSelectors = [
      '[contenteditable="true"]',
      '[role="textbox"]',
      ".ProseMirror",
      '[data-qa="editor"]',
    ];

    let editor: Awaited<ReturnType<typeof page.locator>> | undefined;
    for (const selector of editorSelectors) {
      try {
        const element = page.locator(selector).first();
        if (await element.isVisible({ timeout: 2000 })) {
          log("debug", "Found editor", { selector });
          editor = element;
          break;
        }
      } catch {
        // Selector not found, try next
      }
    }

    if (!editor) {
      throw new Error("Could not find Grammarly editor");
    }

    // Focus and clear
    await editor.click();
    await page.keyboard.press("Control+A"); // Select all
    await page.keyboard.press("Delete"); // Delete

    // Type or fill the text
    if (truncatedText.length <= 500) {
      // For short text, type it
      await editor.type(truncatedText, { delay: 10 });
    } else {
      // For long text, use fill (faster)
      await editor.fill(truncatedText);
    }

    log("debug", "Text pasted into editor");
    await sleep(1000); // Brief delay for Grammarly to process

    // Step 5: Trigger AI Detection check
    log("debug", "Looking for AI detection button");

    const aiDetectionSelectors = [
      'button:has-text("AI")',
      'button:has-text("AI Detection")',
      '[data-qa="ai-detection"]',
      'button:has-text("Check for AI")',
      'a:has-text("AI")',
      '[aria-label*="AI"]',
    ];

    let aiButtonClicked = false;
    for (const selector of aiDetectionSelectors) {
      try {
        const element = page.locator(selector).first();
        if (await element.isVisible({ timeout: 2000 })) {
          log("debug", "Found AI detection button", { selector });
          await element.click();
          aiButtonClicked = true;
          break;
        }
      } catch {
        // Selector not found, try next
      }
    }

    if (!aiButtonClicked) {
      log("warn", "Could not find AI detection button");
    }

    // Step 6: Wait for results to load
    log("debug", "Waiting for AI detection results");
    await page.waitForLoadState("networkidle").catch(() => {
      log("debug", "Network idle timeout, continuing anyway");
    });
    await sleep(4000); // Allow time for AI detection scoring

    // Step 7: Extract scores using native Playwright locators
    log("debug", "Extracting Grammarly scores");

    let aiDetectionPercent: number | null = null;
    let plagiarismPercent: number | null = null;
    let overallScore: number | null = null;
    const notes: string[] = [];

    // Try to extract AI detection score
    const aiScoreSelectors = [
      '[data-qa="ai-detection-score"]',
      "text=/\\d+%.*AI/i",
      '[aria-label*="AI detection"]',
      "text=/AI.*\\d+%/i",
    ];

    for (const selector of aiScoreSelectors) {
      try {
        const element = page.locator(selector).first();
        const text = await element.textContent({ timeout: 2000 });
        const score = extractPercentage(text);
        if (score !== null) {
          aiDetectionPercent = score;
          notes.push(`Found AI detection score: ${score}%`);
          log("debug", "Extracted AI detection score", { score });
          break;
        }
      } catch {
        // Selector not found, try next
      }
    }

    // Try to extract plagiarism score
    const plagiarismSelectors = [
      '[data-qa="plagiarism-score"]',
      "text=/\\d+%.*[Pp]lagiarism/i",
      '[aria-label*="plagiarism"]',
      "text=/[Pp]lagiarism.*\\d+%/i",
      "text=/[Oo]riginality.*\\d+%/i",
    ];

    for (const selector of plagiarismSelectors) {
      try {
        const element = page.locator(selector).first();
        const text = await element.textContent({ timeout: 2000 });
        const score = extractPercentage(text);
        if (score !== null) {
          plagiarismPercent = score;
          notes.push(`Found plagiarism score: ${score}%`);
          log("debug", "Extracted plagiarism score", { score });
          break;
        }
      } catch {
        // Selector not found, try next
      }
    }

    // Try to extract overall score
    const overallSelectors = [
      '[data-qa="overall-score"]',
      '[aria-label*="performance"]',
      "text=/[Pp]erformance.*\\d+/i",
    ];

    for (const selector of overallSelectors) {
      try {
        const element = page.locator(selector).first();
        const text = await element.textContent({ timeout: 2000 });
        const score = extractPercentage(text);
        if (score !== null) {
          overallScore = score;
          notes.push(`Found overall score: ${score}`);
          log("debug", "Extracted overall score", { score });
          break;
        }
      } catch {
        // Selector not found, try next
      }
    }

    if (aiDetectionPercent === null && plagiarismPercent === null) {
      notes.push(
        "Warning: Could not extract any scores. UI may have changed or features unavailable without Pro subscription.",
      );
    }

    const result = {
      aiDetectionPercent,
      plagiarismPercent,
      overallScore,
      notes: notes.join("; "),
    };

    // Validate with Zod schema
    GrammarlyExtractSchema.parse(result);

    log("info", "Grammarly scoring completed", result);

    return result;
  } catch (error) {
    log("error", "Error in Grammarly task", { error });
    throw error;
  }
}
