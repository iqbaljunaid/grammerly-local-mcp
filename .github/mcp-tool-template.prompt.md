---
description: Template for creating new MCP tools with proper protocol compliance and error handling
---

# MCP Tool Development Template

Use this prompt when adding new tools to the Grammarly MCP server.

## Tool Definition Template

```typescript
// src/server.ts

// 1. Define input schema with Zod
const myToolInputSchema = z.object({
  paramName: z.string().describe("Description shown in tool docs"),
  optionalParam: z.number().optional().describe("Optional parameter"),
});

// 2. Add to tools list
server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    // ... existing tools
    {
      name: "my_tool_name",
      description: "Clear, concise description of what this tool does",
      inputSchema: zodToJsonSchema(myToolInputSchema),
    },
  ],
}));

// 3. Add tool call handler
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  if (request.params.name === "my_tool_name") {
    try {
      // Validate input
      const input = myToolInputSchema.parse(request.params.arguments);
      
      // Log tool invocation (to stderr)
      log("info", "Tool invoked", { 
        tool: "my_tool_name", 
        input 
      });
      
      // Execute tool logic
      const result = await executeMyTool(input);
      
      // Return success response
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
      
    } catch (error) {
      // Log error (to stderr)
      log("error", "Tool failed", {
        tool: "my_tool_name",
        error: error instanceof Error ? error.message : String(error),
      });
      
      // Return error response
      return {
        content: [
          {
            type: "text",
            text: `Error: ${error instanceof Error ? error.message : String(error)}`,
          },
        ],
        isError: true,
      };
    }
  }
  
  // ... other tool handlers
});
```

## Critical Requirements

### 1. stdout/stderr Separation

**RULE:** NEVER use `console.log()` in tool code.

```typescript
// ❌ WRONG: Breaks MCP protocol
console.log("Processing request...");

// ✅ CORRECT: Logs to stderr
import { log } from "./config";
log("info", "Processing request", { toolName: "my_tool" });
```

**Why:** MCP hosts parse stdout as JSON-RPC messages. Any stdout pollution breaks the protocol.

### 2. Input Validation with Zod

```typescript
const inputSchema = z.object({
  required: z.string().min(1),
  optional: z.number().optional(),
  validated: z.enum(["option1", "option2"]),
});

// Parse and validate
const input = inputSchema.parse(request.params.arguments);  // Throws on invalid input
```

### 3. Error Handling

```typescript
try {
  // Tool logic
} catch (error) {
  log("error", "Tool execution failed", {
    tool: "my_tool",
    error: error instanceof Error ? error.message : String(error),
    stack: error instanceof Error ? error.stack : undefined,
  });
  
  return {
    content: [{ 
      type: "text", 
      text: `Error: ${error instanceof Error ? error.message : String(error)}` 
    }],
    isError: true,
  };
}
```

### 4. Structured Output

Return structured data as JSON:

```typescript
return {
  content: [
    {
      type: "text",
      text: JSON.stringify({
        status: "success",
        data: result,
        metadata: { timestamp: Date.now() },
      }, null, 2),
    },
  ],
};
```

## Tool Implementation Checklist

- [ ] Input schema defined with Zod
- [ ] Schema includes `.describe()` for all parameters
- [ ] Tool added to `ListToolsRequestSchema` handler
- [ ] Tool handler in `CallToolRequestSchema` switch
- [ ] Input validation with `schema.parse()`
- [ ] All logging uses `log()` function (never `console.log()`)
- [ ] Error handling with try/catch
- [ ] Errors logged with context
- [ ] Success/error responses follow MCP format
- [ ] Unit tests written
- [ ] Integration test (if calling external services)
- [ ] Documentation updated (README.md)

## Testing Template

```typescript
// tests/unit/myTool.test.ts
import { describe, test, expect, vi, beforeEach } from "vitest";

describe("my_tool_name", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("validates input schema", () => {
    expect(() => myToolInputSchema.parse({})).toThrow();
    expect(() => myToolInputSchema.parse({ paramName: "valid" })).not.toThrow();
  });

  test("executes successfully with valid input", async () => {
    const result = await executeMyTool({ paramName: "test" });
    expect(result).toBeDefined();
  });

  test("handles errors gracefully", async () => {
    // Mock failure
    vi.mocked(externalApi).mockRejectedValue(new Error("API error"));
    
    await expect(executeMyTool({ paramName: "test" }))
      .rejects.toThrow("API error");
  });

  test("logs to stderr, not stdout", async () => {
    const logSpy = vi.spyOn(console, "error");
    await executeMyTool({ paramName: "test" });
    expect(logSpy).toHaveBeenCalled();
  });
});
```

## Environment Variable Integration

If tool needs new env vars:

```typescript
// 1. Add to config.ts schema
const envSchema = z.object({
  // ... existing
  MY_TOOL_API_KEY: z.string().optional(),
});

// 2. Add to AppConfig type
export interface AppConfig {
  // ... existing
  myToolApiKey?: string;
}

// 3. Conditional validation
if (someCondition && !process.env.MY_TOOL_API_KEY) {
  log("error", "MY_TOOL_API_KEY required");
  process.exit(1);
}

// 4. Update .env.example
# My Tool Configuration
MY_TOOL_API_KEY=your-api-key-here

// 5. Update documentation
# - README.md (Environment Variables section)
# - AGENTS.md (External Dependencies)
# - CLAUDE.md (Environment Variables section)
```

## Retry Pattern (Optional)

If tool needs retries:

```typescript
import { withRetry } from "./grammarlyOptimizer";

const result = await withRetry(
  async () => {
    return await externalApi.call();
  },
  {
    maxRetries: 3,
    backoffMs: 1000,
    label: "my_tool_external_call",
  }
);
```

## Documentation Template

Add to README.md:

```markdown
### Tool: my_tool_name

**Description:** Brief description of what the tool does

**Input:**
```json
{
  "paramName": "required string",
  "optionalParam": 123
}
```

**Output:**
```json
{
  "status": "success",
  "data": { ... }
}
```

**Example:**
```bash
claude "Use my_tool_name with paramName 'example'"
```

**Requirements:**
- Environment: MY_TOOL_API_KEY (if applicable)
- Permissions: (if applicable)
```

## Common Patterns

### Async External API Call

```typescript
const result = await withRetry(
  async () => {
    log("debug", "Calling external API");
    const response = await fetch("https://api.example.com");
    return await response.json();
  },
  { maxRetries: 2, backoffMs: 1000 }
);
```

### Session-Based Tool

```typescript
// Reuse provider abstraction
const provider = await createBrowserProvider(config);
const sessionId = await provider.createSession();

try {
  const result = await provider.doSomething(sessionId, input);
  return result;
} finally {
  await provider.closeSession(sessionId);
}
```

### Streaming Response (Advanced)

```typescript
// Not yet implemented in this server
// Future: Use MCP streaming primitives
```

## Anti-Patterns

❌ **Don't:** Use `console.log()` anywhere  
❌ **Don't:** Return raw error objects (leak internal details)  
❌ **Don't:** Skip input validation  
❌ **Don't:** Forget to update documentation  
❌ **Don't:** Write tools without tests  
❌ **Don't:** Hard-code sensitive values (use env vars)

## Reference Implementation

See `grammarly_optimize_text` in [src/server.ts](../src/server.ts) for a complete example.
