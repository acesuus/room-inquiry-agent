import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { day, openStore, toCsv } from "./store.js";
import { checkHold, runAgent } from "./agent.js";
import { askGemini } from "./gemini.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const site = path.join(here, "public/site");
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".webp": "image/webp", ".svg": "image/svg+xml" };
// The only files the website can serve, listed once at startup.
const files = new Map(fs.readdirSync(site, { recursive: true }).filter((f) => TYPES[path.extname(f)]).map((f) => ["/" + f, path.join(site, f)]));
files.set("/", path.join(site, "index.html")).set("/staff", path.join(here, "public/staff.html"));

export function decide(store, id, action, edits = {}) {
  const s = store.state;
  const p = s.proposals.find((x) => x.id === id);
  if (!p || p.status !== "pending") throw new Error("This item was already handled.");
  if (action === "reject") p.status = "rejected";
  else if (action === "approve") {
    for (const k of ["text", "title"]) if (k in p && k in edits) {
      if (typeof edits[k] !== "string" || !edits[k].trim()) throw new Error(`The ${k} can't be empty.`);
      p[k] = edits[k];
    }
    if (p.kind === "question" && typeof edits.answer === "string" && edits.answer.trim()) p.answer = edits.answer.trim();
    // Demo only: "sending" shows the reply on the website. A real version could also send it by WhatsApp or GoHighLevel here.
    if (p.kind === "reply" || p.kind === "hold") {
      if (p.kind === "hold") {
        checkHold(s, p.hold, p.threadId);
        const { room_id, check_in: from, check_out: to, rooms } = p.hold;
        s.bookings = [...s.bookings.filter((b) => b.threadId !== p.threadId), { room_id, from, to, rooms, threadId: p.threadId }];
      }
      s.threads.find((t) => t.id === p.threadId).messages.push({ by: p.auto ? "agent" : "staff", text: p.text });
    } else if (p.kind === "ad") {
      Object.assign(s.ads.find((a) => a.id === p.adId), { title: p.title, text: p.text, expires_on: day(30) });
    }
    p.status = "approved";
  } else throw new Error("Unknown action.");
  store.save();
}

export function createApp(store, ask) {
  const start = (job) => {
    const key = job.threadId ?? "ads";
    if (store.state.runs.some((r) => r.key === key && r.status === "running")) throw new Error("The agent is already working on this.");
    const run = { id: store.id("W"), key, status: "running", steps: [], startedAt: new Date().toISOString() };
    store.state.runs = [...store.state.runs.filter((r) => r.key !== key), run]; // keep the latest run for each job
    store.save();
    runAgent(ask, store, job, (step) => { run.steps.push(step); store.save(); })
      .then((r) => {
        Object.assign(run, r, { status: "done" });
        // Simple replies go out by themselves. Bookings, ads and anything the agent asked about wait for staff.
        const open = store.state.proposals.filter((p) => p.status === "pending" && job.threadId && p.threadId === job.threadId);
        if (store.state.auto && open.length === 1 && open[0].kind === "reply") { open[0].auto = true; decide(store, open[0].id, "approve"); }
      })
      .catch((e) => { console.error(e); Object.assign(run, { status: "failed", error: e.message }); })
      .finally(() => store.save());
  };

  const guestThread = (id) => (typeof id === "string" && id.length === 36 ? store.state.threads.find((t) => t.id === id) : undefined);

  const actions = {
    "/api/run": ({ threadId }) => {
      if (!store.state.threads.some((t) => t.id === threadId)) throw new Error("Conversation not found.");
      start({ threadId });
    },
    "/api/ads": () => start({}),
    "/api/guest": ({ id, name, text }) => {
      if (typeof text !== "string" || !text.trim() || text.length > 2000) throw new Error("Write a message of up to 2,000 characters.");
      if (id && store.state.runs.some((r) => r.key === id && r.status === "running")) throw new Error("We're still reading your last message. Try again in a moment.");
      let t = guestThread(id);
      if (!t) {
        if (typeof name !== "string" || !name.trim() || name.length > 80) throw new Error("Enter your name.");
        // The random ID works like a key: only this guest's browser has it.
        store.state.threads.unshift((t = { id: randomUUID(), from: name.trim(), messages: [] }));
      }
      t.messages.push({ by: "guest", text: text.trim() });
      start({ threadId: t.id });
      return { id: t.id };
    },
    "/api/decide": ({ id, action, edits }) => {
      const p = store.state.proposals.find((x) => x.id === id);
      if (p && store.state.runs.some((r) => r.key === (p.threadId ?? "ads") && r.status === "running")) throw new Error("Wait for the agent to finish.");
      decide(store, id, action, edits);
      if (p.answer && p.threadId) start({ threadId: p.threadId }); // write a new reply that uses the answer
    },
    "/api/auto": ({ on }) => { store.state.auto = on === true; store.save(); },
    "/api/reset": () => {
      if (store.state.runs.some((r) => r.status === "running")) throw new Error("Wait for the agent to finish.");
      store.reset();
    },
  };

  return http.createServer(async (req, res) => {
    const send = (code, body, type = "application/json") => {
      res.writeHead(code, { "content-type": type, "cache-control": "no-store" });
      res.end(type === "application/json" ? JSON.stringify(body) : body);
    };
    // Only this computer may use the app, and other websites can't call it.
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? "")) return send(403, { error: "Open this on localhost." });
    if (req.method === "GET") {
      const file = files.get(req.url);
      if (file) return send(200, fs.readFileSync(file), TYPES[path.extname(file)]);
      const url = new URL(req.url, "http://localhost");
      if (url.pathname === "/api/guest") {
        const t = guestThread(url.searchParams.get("id"));
        return t ? send(200, { messages: t.messages }) : send(404, { error: "Conversation not found." });
      }
      if (req.url === "/api/state") return send(200, store.state);
      if (req.url === "/leads.csv") return send(200, toCsv(store.state.leads), "text/csv; charset=utf-8");
      return send(404, { error: "Not found." });
    }
    const action = req.method === "POST" && Object.hasOwn(actions, req.url) && actions[req.url];
    if (!action) return send(404, { error: "Not found." });
    if (!req.headers["content-type"]?.startsWith("application/json")) return send(415, { error: "Send JSON." });
    try {
      let body = "";
      for await (const chunk of req) if ((body += chunk).length > 20000) return send(413, { error: "That's too long." });
      send(200, action(JSON.parse(body || "{}")) ?? { ok: true });
    } catch (e) { send(400, { error: e.message }); }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 4100;
  createApp(openStore(), askGemini).listen(port, "127.0.0.1", () => console.log(`Website: http://localhost:${port}\nStaff page: http://localhost:${port}/staff`));
}
