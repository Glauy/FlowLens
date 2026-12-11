/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * FlowLens read-only MCP server (stdio).
 *
 * Started by OpenCode (see the project `opencode.json`) or by any MCP client.
 * It exposes FlowLens workspace read tools backed by the FlowLens HTTP Read
 * API, never by a direct SQLite connection.
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  executeFlowLensTool,
  flowLensToolDefinitions,
  resolveFlowLensToolOptions,
  type FlowLensToolOptions
} from './flowlensTools.ts';

export function createFlowLensMcpServer(
  options: Partial<FlowLensToolOptions> = {}
): McpServer {
  const resolvedOptions = resolveFlowLensToolOptions(options);
  const server = new McpServer({
    name: 'flowlens-tools',
    version: '1.0.0'
  });

  for (const tool of flowLensToolDefinitions) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.schema
      },
      async (input: unknown) => {
        try {
          const result = await executeFlowLensTool(tool.name, input, resolvedOptions);
          return {
            content: [
              {
                type: 'text' as const,
                text:
                  typeof result === 'string'
                    ? result
                    : JSON.stringify(result, null, 2)
              }
            ]
          };
        } catch (error) {
          const message =
            error instanceof Error ? error.message : 'FlowLens 工具执行失败';
          return {
            isError: true,
            content: [{ type: 'text' as const, text: message }]
          };
        }
      }
    );
  }

  return server;
}

export async function startFlowLensMcpServer(
  options: Partial<FlowLensToolOptions> = {}
): Promise<McpServer> {
  const server = createFlowLensMcpServer(options);
  await server.connect(new StdioServerTransport());
  console.error(
    `[flowlens-mcp] read-only tools ready: ${flowLensToolDefinitions
      .map(tool => tool.name)
      .join(', ')}`
  );
  return server;
}

const invokedPath = process.argv[1] ? process.argv[1].replace(/\\/g, '/') : '';
if (invokedPath.endsWith('/server/mcp/flowlensMcpServer.ts')) {
  startFlowLensMcpServer().catch(error => {
    console.error('[flowlens-mcp] fatal:', error);
    process.exit(1);
  });
}
