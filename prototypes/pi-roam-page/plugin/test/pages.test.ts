// New page on a real test server and browser, never a person's own Pi.

import assert from "node:assert/strict";
import { dirname } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { openPage, owner } from "@earendil-works/pi-roam/v1/testing";

const here = dirname(dirname(fileURLToPath(import.meta.url)));

it("makes a page with a session of its own", async () => {
	const page = await openPage(
		{
			plugins: [here],
			as: owner,
			viewport: { width: 1400, height: 850, phone: false },
			colorScheme: "dark",
			allowWarnings: "no model",
		},
		context,
	);
	const { browser: b } = page;
	const shown = `document.querySelector("[data-coding-area] iframe") !== null`;
	try {
		await page.open("/?app=pi.coding.app");
		await b.wait(`document.querySelector("[data-exosurface-new-page]:not([disabled])") !== null`);
		await b.click("[data-exosurface-new-page]");
		await b.wait(shown);
		const first = await b.evaluate("location.pathname");
		await b.wait(`document.querySelector("[data-exosurface-new-page]:not([disabled])") !== null`);
		await b.click("[data-exosurface-new-page]");
		await b.wait(`location.pathname !== ${JSON.stringify(first)} && ${shown}`);
		assert.notEqual(await b.evaluate("location.pathname"), first, "a second session");
	} finally {
		await page.close(context);
	}
});
