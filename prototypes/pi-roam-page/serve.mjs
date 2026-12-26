// Serves the page on example content, for a spec's mockup: node prototypes/pi-roam-page/serve.mjs [port]
// Everything stays in the browser tab: a reload brings the example back, and nothing reaches an agent.
import http from "node:http";
import { readFileSync } from "node:fs";

const block = (type, text, parent, pos, more = {}) => ({ type, text, parent, pos, ...more });
const now = Date.now();
const round = "r2";
const state = {
	"b:title": block("h1", "Saturday in the city", null, 0, { keep: true }),
	"b:columns": block("cols", "", null, 1024),
	"b:left": block("col", "", "columns", 0),
	"b:right": block("col", "", "columns", 1024),
	"b:day": block("h2", "The day", "left", 0, { keep: true }),
	"b:museum": block("time", "Museum", "left", 1024, { when: "10:00" }),
	"b:lunch": block("time", "Lunch by the river", "left", 2048, {
		when: "12:30",
		pi: { kind: "changed", batch: round, why: "The museum tour ends at 12:15.", was: block("time", "Lunch by the river", "left", 2048, { when: "12:00" }) },
	}),
	"b:dinner": block("time", "Dinner", "left", 4096, { when: "18:00" }),
	"b:budget": block("h2", "Budget", "right", 0, { keep: true }),
	"b:food": block("amount", "Food", "right", 1024, { value: 700, unit: "$" }),
	"b:transit": block("amount", "Transit", "right", 2048, { value: 120, unit: "$" }),
	"b:remember": block("h2", "Things to remember", null, 2048, { keep: true }),
	"b:anna": block("text", "Anna is vegetarian", null, 3072),
	"b:book": block("todo", "Book a table for four by the river", null, 4096, { by: "pi", pi: { kind: "added", batch: round, why: "Both places fill up on Saturdays." } }),
	"g:market": { block: block("time", "Market", "left", 3072, { when: "14:00" }), at: now, root: 1024, by: "pi", batch: round, why: "It is closed this Saturday." },
	"m:one": { block: "anna", t: "one", who: "you", person: "me", name: "Ada", text: "Do lunch and dinner both work for her?", at: now - 120000, done: false },
	"m:two": { block: "anna", t: "one", who: "pi", text: "Dinner does. Lunch has one dish, so I added a to-do to book and ask.", at: now - 60000, done: false },
	turn: round,
	looked: "Pi changed three things.",
	cur: { block: "book", doing: "idle", at: now },
};

const host = `<script>(()=>{let s=${JSON.stringify(state).replaceAll("<", "\\u003c")},w;window.pi={state:{get value(){return s},watch(f){w=f;f(s,{})},async get(){return s},async change(f){const n=structuredClone(s);f(n);s=n;w(s,{})}},async send(){},presence:{watch(f){f([{frame:"f",person:"me",name:"Ada",me:true,visible:true}])},set(){}}};})()</script>`;

const page = () =>
	readFileSync(new URL("page.html", import.meta.url), "utf8")
		.replace('<div id="bar">', () => `${host}<div id="bar">`)
		// The agent is Exo in Exosurface.
		.replace(/\bPi\b/g, "Exo");

const port = Number(process.argv[2] ?? 0);
const server = http.createServer((request, response) => {
	if (new URL(request.url, "http://localhost").pathname !== "/shared-page") {
		response.writeHead(404).end();
		return;
	}
	response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(page());
});
server.listen(port, "127.0.0.1", () => console.log(`http://127.0.0.1:${server.address().port}/shared-page`));
