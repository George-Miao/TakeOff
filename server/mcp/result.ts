import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

export function result(data: Record<string, unknown>): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
}
