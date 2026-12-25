import { test } from 'node:test';
import assert from 'node:assert/strict';
import { childEnv } from '../src/env.ts';

void test('environment allowlist strips inherited live selectors and vendor credentials', () => {
  const env = childEnv({ OPTCHAT_HOME: '/fixture' }, { HOME: '/fixture', EXOSURFACE_HOME: '/live', PI_CODING_AGENT_DIR: '/live-pi', OPENAI_API_KEY: 'secret', EXO_CONFIG: '/live.json', OPTCHAT_HOME: '/live-optchat' });
  assert.deepEqual(env, { HOME: '/fixture', OPTCHAT_HOME: '/fixture' });
});
