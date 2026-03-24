# Agent Guidelines for opencode-plugins

This monorepo contains OpenCode plugins. Currently includes `opencode-aws` with more plugins to follow.

## Project Structure

```
.
├── package.json              # Root monorepo (workspaces)
├── packages/
│   └── opencode-aws/         # AWS integration plugin
│       ├── src/plugin.ts     # Main plugin entry point
│       ├── package.json
│       └── tsconfig.json
└── .opencode/                # OpenCode local development config
    ├── config.json           # Loads plugins for testing
    ├── package.json          # Dev dependencies
    └── plugins/              # Auto-loaded dev versions
```

## Build Commands

### Root (monorepo)
```bash
npm install           # Install all workspace dependencies
npm run dev          # Run opencode in current directory
```

### packages/opencode-aws
```bash
cd packages/opencode-aws
npm run build        # Compile TypeScript
npm run dev          # Run opencode for testing
```

### Testing Plugin Changes

The fastest feedback loop is using `.opencode/plugins/`:
```bash
# Changes to .opencode/plugins/*.ts are auto-loaded on restart
opencode run "test message" --print-logs 2>&1 | grep "\[opencode-aws\]"
```

For production-like testing with the npm package:
```bash
cd packages/opencode-aws
npm run build
# Update .opencode/config.json to point to dist/ folder
opencode run "test" --print-logs
```

## Code Style Guidelines

### TypeScript

- Use strict TypeScript with explicit types
- Enable `strict: true` in tsconfig.json
- Use `import type` for type-only imports

```typescript
// Good
import type { Plugin, Tool } from "@opencode-ai/plugin";
import { client } from "./client";

// Avoid
import { Plugin } from "@opencode-ai/plugin";
```

### Naming Conventions

- **Files**: kebab-case (`aws-client.ts`, `s3-tool.ts`)
- **Exports**: PascalCase (`AwsPlugin`, `S3Tool`)
- **Variables**: camelCase (`const region = "us-east-1"`)
- **Constants**: UPPER_SNAKE_CASE (`const MAX_RETRIES = 3`)
- **Interfaces**: PascalCase with descriptive names (`interface AwsCredentials`)

### Plugin Structure

Follow this template for new plugins:

```typescript
import type { Plugin } from "@opencode-ai/plugin";

export const MyPlugin: Plugin = async ({ client, project, $, directory }) => {
  console.log("[my-plugin] Plugin loaded!");

  return {
    // Custom tools
    tool: {
      myTool: {
        description: "What the tool does",
        parameters: {
          type: "object",
          properties: {
            param: { type: "string", description: "Description" }
          },
          required: ["param"]
        }
      }
    },
    // Hooks
    "tool.execute.before": async (input) => {
      // Runs before tool execution
    },
    "session.created": async ({ session }) => {
      // Runs when new session starts
    }
  };
};

export default MyPlugin;
```

### Tool Parameter Schema

Always define explicit JSON Schema for tool parameters:

```typescript
parameters: {
  type: "object",
  properties: {
    command: {
      type: "string",
      description: "Clear description of what this param does"
    },
    profile: {
      type: "string",
      description: "Optional: AWS profile name"
    }
  },
  required: ["command"]  // Only required params
}
```

### Error Handling

- Use try/catch in async hooks
- Log errors with context
- Throw descriptive errors for validation failures

```typescript
"tool.execute.before": async (input) => {
  try {
    if (input.tool === "aws" && !input.args.command) {
      throw new Error("command is required for aws tool");
    }
  } catch (error) {
    console.error("[aws] Validation error:", error.message);
    throw error;
  }
}
```

### Logging

- Use prefixed console.log for debugging: `[plugin-name] message`
- Avoid excessive logging in production hooks
- Use `--print-logs` flag to see logs during development

### Imports

Order imports consistently:
1. External libraries (`@opencode-ai/plugin`)
2. Internal types
3. Local modules

```typescript
// 1. External
import type { Plugin } from "@opencode-ai/plugin";
import { z } from "zod";

// 2. Internal types
import type { AwsConfig } from "../types/aws";

// 3. Local
import { validateAwsCommand } from "./validation";
```

### Formatting

- Use 2 spaces for indentation
- Max line length: 100 characters
- Trailing commas in objects/arrays
- Always use semicolons

### ESLint/Prettier

Not currently configured. If added:
- Use eslint-config-opencode or similar
- Configure for TypeScript + ESM

## Testing Guidelines

No formal test framework yet. For manual testing:
```bash
# Test plugin loads
opencode run "test" --print-logs | grep "Plugin loaded"

# Test tool registration  
opencode run "test" --print-logs | grep "tool.registry.*started"

# Test tool execution
opencode run "use aws-whoami tool" --print-logs
```

## Common Issues

1. **Plugin not loading**: Check for TypeScript errors - syntax errors prevent loading
2. **Tool not appearing**: Verify hook returns `tool` object with correct schema
3. **Changes not taking effect**: Restart opencode; dev plugin reloads on restart only

## Dependencies

- `@opencode-ai/plugin`: Required for plugin development
- `typescript`: Required for building packages
- `bun`: Used by OpenCode for dependency management

## Publishing New Plugins

1. Add plugin to `packages/<plugin-name>/`
2. Update root `package.json` workspaces
3. Build: `cd packages/<plugin-name> && npm run build`
4. Publish to npm: `npm publish`
