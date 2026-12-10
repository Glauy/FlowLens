/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Tag } from '../types/workflow';
import {
  DEFAULT_CATEGORIES,
  getCategoryTags,
  QUICK_TRAIT_TAG_IDS,
  TASK_AND_MODEL_TAGS
} from './taxonomyCategoriesAndCoreTags';
import { TECHNIQUE_AND_TRAIT_TAGS } from './taxonomyTechniqueAndTraitTags';

export { DEFAULT_CATEGORIES, QUICK_TRAIT_TAG_IDS, getCategoryTags };

export const DEFAULT_TAGS: Tag[] = [
  ...TASK_AND_MODEL_TAGS,
  ...TECHNIQUE_AND_TRAIT_TAGS
];
