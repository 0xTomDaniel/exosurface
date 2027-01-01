// What Exo does outside the surface in a turn that only an edit began, on an open page: a made-up plugin has the file it changes. The
// model is scripted: whether a real one tells it is shown by demo/replay alone.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { TOOLS } from "../demo/estimate.ts";
import { outsidePlugin } from "../demo/replay-outside.ts";
import { WIDE } from "../demo/surface-page.ts";
import { screenOf } from "./comments/screen.ts";
import { insert, plain } from "./every-kind.ts";
import { ends, exoInSteps } from "./exo-steps.ts";
import { skip } from "./one-server.ts";

const FILE = "opening-hours.txt";
const NEW = "Open 9:00 to 18:00";
const LOCKED = `Not saved: ${FILE} is locked by Jonas.`;
for (const [how, refuses, given, tells] of [
  ["works", undefined, `${FILE} is saved`, `I changed the shared file ${FILE} to the new hours. It is saved.`],
  ["is refused", { write: LOCKED }, LOCKED, `The shared file ${FILE} still has the old hours: Jonas has locked it.`],
] as const)
  void it(`shared-page#acceptance-outside-told: a person finishes a line and asks for nothing; Exo changes a file outside the surface in that turn, which ${how}, is given how it came out, and what it writes of it stands on the open page as its response to that edit`, { skip }, async () => {
    const folder = await mkdtemp(join(tmpdir(), "exosurface-told-"));
    const outside = await outsidePlugin({ files: { [FILE]: "Open 8:00 to 17:00" }, ...(refuses !== undefined && { refuses }) }, join(folder, "outside.jsonl"));
    try {
      const exo = await exoInSteps([outside.plugin]);
      try {
        const surface = await exo.surface();
        const drawn = await surface.page.act(insert("hours", plain, { "": `The website shows ${FILE}, which is out of date.` }));
        assert.ok(drawn.ok);
        const hers = await screenOf(exo.server, exo.ann, surface.session, WIDE);
        try {
          await hers.clickLine("hours");
          await hers.end();
          await hers.type(` ${NEW}`);
          await hers.clickLine("museum");
          const first = await surface.step();
          const act = first.acts[0] ?? assert.fail("the finished line is Exo's to look at");
          first.answer({ run: `try { return await tools.outside__write(${JSON.stringify({ name: FILE, text: NEW })}); } catch (error) { return String(error); }` });
          const told = await surface.step();
          assert.ok(told.words.join("\n").includes(given), "Exo is given how it came out");
          told.answer({ run: `const { revision } = await tools.${TOOLS}__read({}); return await tools.${TOOLS}__insert(${JSON.stringify({ answers: act, blocks: [{ ref: "told", type: "text", value: { as: "plain" }, words: { "": tells }, parent: null, before: null }] }).replace("{", "{ revision, ")});` });
          (await surface.step()).answer(ends);
          assert.equal((await surface.ended(act))[act], "done");
          assert.deepEqual(outside.calls(), [{ tool: "write", asked: { name: FILE, text: NEW }, by: "exo", refused: refuses?.write ?? null }]);
          await hers.wait(`((one) => one?.checkVisibility() && one.textContent === ${JSON.stringify(tells)})(document.querySelector('.b[data-id="told"] .txt'))`);
          const near = await surface.document.responses({ ref: "hours" }, context);
          assert.ok(near.ok);
          assert.deepEqual(near.responses.map(({ cause, kind, blocks }) => [cause, kind, blocks.map(({ ref }) => ref)]), [[act, "edit", ["told"]]]);
          assert.deepEqual([hers.errors(), exo.server.errors], [[], []]);
        } finally {
          await hers.close();
        }
      } finally {
        await exo.close();
      }
    } finally {
      await outside.remove();
      await rm(folder, { recursive: true, force: true });
    }
  });
