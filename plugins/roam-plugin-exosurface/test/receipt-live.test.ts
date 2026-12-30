// The receipt under a person's comment, on a real Pi Roam server in a real browser; only the model is scripted.
import assert from "node:assert/strict";
import { it } from "node:test";
import { answeredTrip, receipt } from "../demo/surface-answers.ts";
import { screenOf } from "./comments/screen.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";

void it("shared-page#acceptance-comment-receipt: Seen when Exo begins, Done with the time once it changed the surface, Seen after a reply alone; the same after a reload", { skip }, async () => {
  const trip = await answeredTrip();
  try {
    const hers = await screenOf(trip.server, trip.ann, trip.session);
    try {
      const free = trip.model.hold();
      await hers.click("Comment on Taxi 80");
      await hers.type("Please change it");
      await hers.enter();
      await receipt(hers, "Seen");
      free();
      await receipt(hers, "Done in under a minute");
      await hers.shows("You: Please change it", "Exo: It is 60 now.New");
      await hers.marked("taxi", "2"); // She has read it.
      await hers.reload();
      await hers.click("Comments on Taxi 60");
      await receipt(hers, "Done in under a minute");
      // What Exo did comes later than the comments and moves the box down (#664): pressed before, the press would miss it.
      await hers.wait(`document.querySelector(".thread")?.innerText.includes("Exo changed 1 block")`);
      await hers.click("Reply");
      await hers.type("Thanks, ask again");
      await hers.enter();
      await hers.shows("You: Please change it", "Exo: It is 60 now.", "You: Thanks, ask again", "Exo: Two fit.New");
      await receipt(hers, "Seen");
      assert.deepEqual(hers.errors(), []);
    } finally {
      await hers.close();
    }
  } finally {
    await trip.close();
  }
});

void it("rule: a comment that failed says why, also after a reload, and Try again asks the same message once more, however often it is pressed", { skip }, async () => {
  const failed = "Exo stopped before it finished. What it already changed is still here.Try again";
  const trip = await answeredTrip();
  try {
    const hers = await screenOf(trip.server, trip.ann, trip.session);
    try {
      trip.does.breaks = true;
      await hers.click("Comment on Taxi 80");
      await hers.type("Please change it");
      await hers.enter();
      await receipt(hers, failed);
      await hers.reload();
      await hers.click("Comments on Taxi 80");
      await receipt(hers, failed);
      trip.does.breaks = false;
      await hers.click("Reply");
      await hers.type("Not sent yet");
      const free = trip.model.hold();
      await hers.browser.evaluate(`(() => { const again = document.querySelector(".thread .failed button"); again.click(); again.click(); })()`);
      await receipt(hers, "Seen");
      await hers.shows("You: Please change it");
      assert.deepEqual(await hers.box(), { pill: "Reply to “Please change it”", words: "Not sent yet", focused: true });
      free();
      await receipt(hers, "Done in under a minute");
      await hers.shows("You: Please change it", "Exo: It is 60 now.New");
      await hers.marked("taxi", "2");
      await hers.reload();
      await hers.click("Unsent comment on Taxi 60");
      await receipt(hers, "Done in under a minute");
      await hers.shows("You: Please change it", "Exo: It is 60 now.");
      assert.deepEqual(hers.errors(), []);
    } finally {
      await hers.close();
    }
  } finally {
    await trip.close();
  }
});
