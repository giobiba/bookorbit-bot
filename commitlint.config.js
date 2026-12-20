// @ts-check
// Conventional Commits, with our own types and scopes. See "Git conventions" in CONTRIBUTING.md.
import { SCOPES, TYPES } from './scripts/git-conventions.mjs';

export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'type-enum': [2, 'always', TYPES],
    'scope-enum': [2, 'always', SCOPES],
    'header-max-length': [2, 'always', 128],
  },
};
