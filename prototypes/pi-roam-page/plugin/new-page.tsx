// New page in the sidebar: a press makes a session at the sidebar's root, puts the page's instructions and a blank page
// into it, and opens it on that page. Everything is made as the person who pressed. A make that failed halfway goes on
// in the session it already made at the next press.

import { Button } from "@earendil-works/elanor-react";
import { mayMake, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { InstructionsKind } from "@earendil-works/pi-roam/v1/prompt";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { AddIcon, ErrorLine, useAction, useLinks, useWatch, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { firstOffered, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useRef, useState } from "react";
import { GUIDE } from "./guide.ts";
import { PAGE } from "./page.generated.ts";
import styles from "./pages.module.css";

const NO_READ = [] as const;

/** The sidebar's New page, below New. */
export function NewPage({ root }: { readonly root: WorkspaceId }) {
	const held = useWorkspace(root, NO_READ);
	const makes = useWatch(held.kind === "ready" ? held.held.can.present?.makes : undefined);
	const make = held.kind === "ready" ? held.held.can.make : undefined;
	const nearest = useNearestDefaults(root);
	const offered = useSessionModels(root, "new");
	const action = useAction();
	const [session, setSession] = useState<WorkspaceId>();
	if (make === undefined || makes === undefined || !mayMake(makes, SessionWorkspace)) return null;
	const defaults = nearest.kind === "ready" ? nearest.defaults : undefined;
	const ready = nearest.kind === "ready" && offered.kind === "ready";
	const busy = action.pending || session !== undefined;
	const press = () => {
		if (!ready || busy) return;
		void action.run(async (ctx) => {
			const model = defaults?.model ?? firstOffered(offered.rows);
			const input = { model, ...(defaults?.shared === false ? { shared: false } : {}) };
			const { workspace } = await make.makeWorkspace(
				{ kind: SessionWorkspace.name, name: "Untitled page", input },
				ctx,
			);
			setSession(workspace);
		});
	};
	return (
		<>
			<Button
				className={styles.newPage}
				data-exosurface-new-page=""
				disabled={!ready || busy}
				hierarchy="tertiary"
				iconStart={<AddIcon />}
				onClick={press}
			>
				{busy ? "Making a page…" : "New page"}
			</Button>
			<ErrorLine text={action.error} />
			{session === undefined ? null : <Fill onDone={() => setSession(undefined)} session={session} />}
		</>
	);
}

/** Puts the instructions and the page into the new `session` once it is held, then opens it there. */
function Fill({ session, onDone }: { readonly session: WorkspaceId; readonly onDone: () => void }) {
	const held = useWorkspace(session, NO_READ);
	const make = held.kind === "ready" ? held.held.can.make : undefined;
	const action = useAction();
	const links = useLinks();
	const begun = useRef(false);
	const made = useRef<{ guide?: ThingId; page?: ThingId }>({});
	const fill = () => {
		if (make === undefined) return;
		void action.run(async (ctx) => {
			// The instructions first: the page's first message already finds them.
			made.current.guide ??= (
				await make.makeThing(
					{ kind: InstructionsKind.name, name: "Working on the page", input: { text: GUIDE } },
					ctx,
				)
			).thing;
			made.current.page ??= (
				await make.makeThing({ kind: WidgetKind.name, name: "Page", input: { html: PAGE } }, ctx)
			).thing;
			links.open(
				{ kind: "workspace", workspace: session },
				{ kind: "app", app: CodingApp, piece: ["~thing", made.current.page] },
			);
			onDone();
		});
	};
	// biome-ignore lint/correctness/useExhaustiveDependencies: once, as soon as the session can be filled.
	useEffect(() => {
		if (make === undefined || begun.current) return;
		begun.current = true;
		fill();
	}, [make]);
	const failed = action.error ?? (held.kind === "failed" ? held.error : undefined);
	if (failed === undefined) return null;
	return (
		<>
			<ErrorLine text={failed} />
			<Button hierarchy="tertiary" onClick={fill}>
				Try again
			</Button>
		</>
	);
}
