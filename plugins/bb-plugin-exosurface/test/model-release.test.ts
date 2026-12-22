// model-routing#acceptance-release at the seam "BB plugin surface turns through the owner and Pi CLI with a stand-in
// model over HTTP" (demo/model-release.ts).
import { test } from 'node:test';
import { modelRelease } from '../demo/model-release.ts';

void test('model-routing#acceptance-release: a model Pi does not list answers through its vendor\'s first provider after one changed line', modelRelease);
