// What a launcher hands Exo's compaction point extension (src/compaction-point.ts, #371): the launched model and its
// resolved point from the installation settings (legacy/primary/src/main-settings.ts), 'none' for a model with none.
// The extension reads only these. Throws the settings' configuration error, so a bad setting stops the launch.
// Bundled into dist/owner-service.js (build-runtime.mjs) through legacy/primary/src/runtime.ts.
import { compactionPoint, type Launched } from '../legacy/primary/src/main-settings.ts';
import { pluginRoot } from './config.ts';

export function compactionEnv(launched: Launched, root = pluginRoot(import.meta.url)): Record<string, string> {
  return { EXO_COMPACTION_MODEL: launched.model, EXO_COMPACTION_POINT: String(compactionPoint(root, launched) ?? 'none') };
}
