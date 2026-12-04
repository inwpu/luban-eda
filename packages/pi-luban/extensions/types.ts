/**
 * Minimal structural types for a Pi extension.
 *
 * Pi injects its own ExtensionAPI at load time. Keeping the dependency
 * structural avoids shipping Pi itself inside this package while still
 * giving us type checking for the parts we use.
 */

export interface ToolResult {
  content: Array<{ type: "text"; text: string }>;
  details?: Record<string, unknown>;
  isError?: boolean;
}

export interface ToolDefinition {
  name: string;
  label: string;
  description: string;
  parameters: unknown;
  execute(
    toolCallId: string,
    params: Record<string, unknown>,
    signal?: AbortSignal,
    onUpdate?: (partial: ToolResult) => void,
    ctx?: unknown
  ): Promise<ToolResult>;
}

export interface ExtensionAPI {
  registerTool(definition: ToolDefinition): void;
  registerCommand?(name: string, options: Record<string, unknown>): void;
  on?(event: string, handler: (...args: unknown[]) => unknown): () => void;
}
