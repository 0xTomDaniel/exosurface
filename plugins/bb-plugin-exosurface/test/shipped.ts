// The models Exo ships, read from the tracked config/defaults.toml the product reads (spec model-routing #source): a test or
// demo that means "the shipped model" takes it from here, so moving to another model changes that file's line alone.
import { readFileSync } from 'node:fs';
import { parse } from 'smol-toml';
import { z } from 'zod';

/** A shipped model as written (vendor/ID), its two parts, and its thinking level. */
const shippedModel = z.strictObject({ model: z.string().regex(/^[^/]+\/./), thinking: z.string() })
  .transform(({ model, thinking }) => ({ model, thinking, vendor: model.slice(0, model.indexOf('/')), id: model.slice(model.indexOf('/') + 1) }));
export const SHIPPED = z.object({ models: z.strictObject({ main: shippedModel, namer: shippedModel }) })
  .parse(parse(readFileSync(new URL('../../../config/defaults.toml', import.meta.url), 'utf8'))).models;
