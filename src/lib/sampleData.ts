/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { DEFAULT_CATEGORIES, DEFAULT_TAGS } from '../data/defaultTaxonomy';
import { IMAGE_SAMPLE_WORKFLOWS } from './samples/imageSampleWorkflows';
import { MEDIA_SAMPLE_WORKFLOWS } from './samples/mediaSampleWorkflows';
import type { SampleWorkflowData } from './samples/sampleTypes';

export { DEFAULT_CATEGORIES, DEFAULT_TAGS };
export type { SampleWorkflowData };

export const SAMPLE_WORKFLOWS_DATA: SampleWorkflowData[] = [
  ...IMAGE_SAMPLE_WORKFLOWS,
  ...MEDIA_SAMPLE_WORKFLOWS
];
