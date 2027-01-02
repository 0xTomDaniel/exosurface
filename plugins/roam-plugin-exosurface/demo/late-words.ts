// What a person who asked reads when Exo says it outside the surface in a turn that nobody began: once the helper that it sent for
// their comment has failed, and after the sign-in that it asked for on their press. Real: Pi Roam's offline server, session workers,
// the helper, the question and Chromium. Made up: the MCP server and its sign-in. Scripted: the model.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, withTicks, Workspace } from "@earendil-works/pi-roam/v1";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import { owner, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { screenOf } from "../test/comments/screen.ts";
import { insert, plain } from "../test/every-kind.ts";
import { ends, exoInSteps, replies } from "../test/exo-steps.ts";
import { wholeServer } from "../test/lean-server.ts";
import { makeSession, placeAndSession, put, RoamWindow, setModel, setStartApp } from "../test/support/roam-window.ts";
import { answersAre, boxesIn, SENTENCE } from "./in-words.ts";
import { limited } from "./limits.ts";
import { askedOn, asksSignIn, hotels } from "./made-up-questions.ts";
import { PLUGIN_FOLDER } from "./plugin-folder.ts";
import { type Answer, scriptedModel } from "./scripted-model.ts";
import { receipt } from "./surface-answers.ts";
import { NARROW, WIDE } from "./surface-page.ts";

/** Opens the comments on the line that Ann wrote about. */
const opens = async (page: Awaited<ReturnType<typeof screenOf>>) => {
  const bubble = `[...document.querySelectorAll(".marks .bub")].find((one) => one.ariaLabel.startsWith("Comments on lunch one"))`;
  await page.wait(`${bubble} !== undefined`);
  // In one step: its label says how many are new, and changes as words come.
  await page.browser.evaluate(`((one) => { if (one.ariaExpanded !== "true") one.click(); })(${bubble})`);
};

async function afterAHelper(): Promise<void> {
  const words = "I could not find it out: my helper failed.";
  const exo = await exoInSteps();
  try {
    for (const isAnswered of [true, false]) {
      const surface = await exo.surface();
      await surface.act("comment", "ask");
      (await surface.step()).answer({ run: `await tools.pi__subagents__tools__spawn({ name: "scout", task: "HELPERTASK" }); return {};` });
      const both = [await surface.step(), await surface.step()];
      const helper = both.find(({ acts }) => acts.length === 0), own = both.find(({ acts }) => acts.length > 0);
      assert.ok(helper && own);
      own.answer(replies("t ask", "I am having it looked up."));
      (await surface.step()).answer(ends);
      await surface.ended("ask");
      console.log(`Ann comments; Exo sends a helper, says "I am having it looked up." there, and its turn is over`);
      helper.answer({ refuse: "out of order" });
      (await surface.step()).answer({ say: words });
      const again = await surface.step();
      console.log(`the helper fails; Exo writes outside the surface: ${words}`);
      console.log(`Exo is sent back once: ${again.words.at(-1) ?? ""}`);
      assert.match(again.words.at(-1) ?? "", /Not answered yet: \[\{"kind":"comment"/);
      again.answer(isAnswered ? replies("t ask", words) : { say: words });
      if (isAnswered) (await surface.step()).answer(ends);
      await surface.report.hears("Exo at rest", ({ working, undelivered }) => !working && undelivered.length === (isAnswered ? 0 : 1));
      for (const viewport of [WIDE, NARROW]) {
        const page = await screenOf(exo.server, exo.ann, surface.session, viewport);
        try {
          for (const when of ["", ", after a reload too"]) {
            if (when !== "") await page.reload();
            await opens(page);
            if (!isAnswered) await receipt(page, `${SENTENCE}Try again`);
            await answersAre(page, "thread", ...(isAnswered ? [] : [words]));
            const times = await page.browser.evaluate<number>(`document.querySelector(".thread").innerText.split(${JSON.stringify(words)}).length - 1`);
            assert.equal(times, 1, "the words stand once");
            console.log(`${String(viewport.width)} wide, under her comment${when}: ${isAnswered ? "" : `${SENTENCE} `}${words}`);
          }
        } finally {
          await page.close();
        }
      }
    }
  } finally {
    await exo.close();
  }
}

async function afterASignIn(): Promise<void> {
  const words = "The Made Up Inn has a room.";
  const next: Answer[] = [];
  const model = await scriptedModel(() => next.shift() ?? { say: "" });
  const mcp = await hotels();
  const server = await wholeServer({ plugins: [PLUGIN_FOLDER] });
  try {
    const tom = await owner(server, context);
    await setStartApp(server, tom);
    await setModel(server, tom, model.baseUrl);
    const pi = withTicks(await (await server.client(tom, context)).get(Workspace, { workspace: PI_WORKSPACE }, context), "make");
    assert.ok(pi);
    const { thing } = await pi.makeThing({ kind: McpServerKind.name, name: "hotels", input: { transport: { kind: "http", url: mcp.url } } }, context);
    const window = await RoamWindow.signedIn(server, tom);
    await window.open();
    const { place } = placeAndSession(await window.surface());
    const session = await makeSession(await thingsStore(server.host, context), place, "Trip", tom);
    await put(server, session, insert("book", { type: "button", text: true, value: { action: "book", sends: [], look: "primary" } }, { "": "Book it" }), insert("hotel", plain, { "": "Hotel: none yet" }));
    await window.open(`/at/w/${session}`);
    const { browser } = window, { says, open, press, closed } = askedOn(browser);
    next.push(asksSignIn(String(thing)), { say: "" });
    await window.press("Book it");
    await says("Exo asks you: Sign in to hotels");
    await browser.wait(`document.querySelector(".exo-circle [role=img]").ariaLabel === "Exo is at rest"`);
    console.log(`Tom presses "Book it"; Exo asks for a sign-in and rests`);
    next.push({ say: words }, { say: words });
    await open();
    await press("Sign in");
    await closed();
    console.log(`he signs in; Exo goes on by itself, and writes outside the surface twice: ${words}`);
    const said = `[...document.querySelectorAll(".foot [role=alert]")].filter((one) => one.checkVisibility()).map((one) => one.textContent)`;
    const show = `[...document.querySelectorAll(".foot button")].find((one) => one.textContent === "Show answer" && one.checkVisibility())`;
    for (const viewport of [WIDE, NARROW]) {
      await browser.size(viewport);
      for (const when of ["", ", after a reload too"]) {
        if (when !== "") await browser.reload();
        if (when !== "" || viewport === WIDE) {
          await browser.wait(`${show} !== undefined`);
          await browser.evaluate(`${show}.click()`);
        }
        await browser.wait(`JSON.stringify(${said}) === ${JSON.stringify(JSON.stringify([SENTENCE]))}`);
        await browser.wait(`${boxesIn("foot")}[0]?.textContent === ${JSON.stringify(words)}`);
        console.log(`${String(viewport.width)} wide, at the foot${when}: ${SENTENCE} [Show answer] ${words}`);
      }
    }
    assert.deepEqual([browser.errors, server.errors], [[], []]);
  } finally {
    await RoamWindow.closeAll();
    await server.close(context);
    await Promise.all([model.close(), mcp.close()]);
  }
}

export async function finalLate(): Promise<void> {
  await limited("what a helper's failure leaves", afterAHelper, undefined, 120_000);
  await limited("what a sign-in leaves", afterASignIn, undefined, 120_000);
  console.log("ok: whoever asked reads what came of it, also when Exo says it late and outside the surface");
}
