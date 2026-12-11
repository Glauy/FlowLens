/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export {
  computeFingerprint,
  computeTopologySimilarity,
  buildTopologyDigest,
  findSimilarWorkflows,
  getNodeDimensions,
  type SimilarWorkflowMatch
} from './parser/topologyDigest';

export { resolveModelArchitecture } from './parser/architectureResolver';
export { extractMetadata } from './parser/metadataExtractor';
export {
  parseComfyUIWorkflow,
  normalizeComfyWorkflowRawJson,
  convertComfyWorkflowToApiPrompt,
  type ComfyApiPromptNode
} from './parser/workflowParserAndExporter';
