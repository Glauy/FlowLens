/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface AgentSkillFrontmatter {
  schemaVersion: '1.0';
  id: string;
  name: string;
  version: string;
  description: string;
  category?: string;
  triggers?: string[];
  capabilities?: string[];
  references?: string[];
  output?: string[];
  quality?: string[];
  enabled?: boolean;
  metadata?: Record<string, unknown>;
}

export interface AgentSkillPackage {
  frontmatter: AgentSkillFrontmatter;
  body: string;
  sourcePath?: string;
}
