// Renders "All work" from data/, grouped by what needs attention first.
// Each job appears in exactly one group.
const STATUS = { todo: "To do", in_progress: "In progress", client_review: "With client", blocked: "Blocked", done: "Done" };
const RANK = { urgent: 0, high: 1, normal: 2, low: 3 };
const GROUPS = [
  { key: "late", title: "Late", test: (i) => i.late },
  { key: "today", title: "Due today", test: (i) => i.dueToday },
  { key: "blocked", title: "Blocked", test: (i) => i.status === "blocked" },
  { key: "review", title: "Waiting on client", test: (i) => i.status === "client_review" },
  { key: "next", title: "Coming up", test: (i) => i.status !== "done" },
  { key: "done", title: "Done", test: () => true, closed: true },
];
const LIMIT = 10;
// The three questions. A tile counts every matching job, and pressing it shows only those.
const TILES = [
  { key: "late", label: "Late: who to chase", test: (i) => i.late,
    note: (l) => l.length ? `Oldest ${Math.max(...l.map((i) => i.daysLate))} days · ${topOwner(l)}` : "Nothing is late" },
  { key: "today", label: "Must go out today", test: (i) => i.dueToday,
    note: (l) => l.length ? `${l.filter((i) => RANK[i.priority] < 2).length} high or urgent` : "Nothing due today" },
  { key: "stuck", label: "Stuck or waiting", test: (i) => i.status === "blocked" || i.status === "client_review",
    note: (l) => `${l.filter((i) => i.status === "blocked").length} blocked · ${l.filter((i) => i.status === "client_review").length} with client` },
];
const FIELDS = ["q", "client", "owner", "status"];
const filters = { q: "", client: "", owner: "", status: "" };
let view = "";

const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const day = (iso) => Date.parse(iso + "T00:00:00Z");
const fmt = (iso) => new Date(day(iso)).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

let items = [], today = "", people = {};
const open = { done: false };
const showAll = {};

function prepare(raw) {
  return raw.map((i) => {
    const done = i.status === "done";
    const daysLate = Math.round((day(today) - day(i.due)) / 864e5);
    return { ...i, late: !done && daysLate > 0, daysLate, dueToday: !done && daysLate === 0 };
  });
}

const byUrgency = (a, b) => a.due.localeCompare(b.due) || RANK[a.priority] - RANK[b.priority];

function dueText(i) {
  if (i.status === "done") return fmt(i.due);
  if (i.late) return `${i.daysLate} day${i.daysLate > 1 ? "s" : ""} late`;
  return i.dueToday ? "Today" : fmt(i.due);
}

function card(i) {
  const names = i.owners.map((o) => people[o]?.name ?? o);
  const tag = i.status === "blocked" || i.status === "client_review" ? "flag" : "";
  return `<li><details class="job ${i.late ? "is-late" : ""}">
    <summary>
      <span class="job-title">${esc(i.title)}</span>
      <span class="job-due">${dueText(i)}</span>
      <span class="job-meta">
        <span class="chip ${tag} ${i.status}">${STATUS[i.status]}</span>
        ${RANK[i.priority] < 2 && i.status !== "done" ? `<span class="chip ${i.priority}">${i.priority === "urgent" ? "Urgent" : "High"}</span>` : ""}
        <span>${esc(i.brand)} · ${esc(i.client)}</span>
        <span class="who">${esc(names.join(", "))}</span>
      </span>
    </summary>
    <dl class="job-more">
      <div><dt>ID</dt><dd>${esc(i.id)}</dd></div>
      <div><dt>Type</dt><dd>${esc(i.type)}</dd></div>
      <div><dt>Due date</dt><dd>${fmt(i.due)}</dd></div>
      <div><dt>Priority</dt><dd>${esc(i.priority)}</dd></div>
      <div><dt>Owners</dt><dd>${i.owners.map((o) => esc(`${people[o]?.name ?? o} (${people[o]?.role ?? "?"})`)).join("<br>")}</dd></div>
    </dl>
  </details></li>`;
}

function renderGroups(list) {
  let rest = [...list].sort(byUrgency);
  return GROUPS.map((g) => {
    const mine = rest.filter(g.test);
    rest = rest.filter((i) => !mine.includes(i));
    if (!mine.length) return "";
    const isOpen = open[g.key] ?? !g.closed;
    const shown = showAll[g.key] ? mine : mine.slice(0, LIMIT);
    return `<section class="group group-${g.key}">
      <h2><button class="group-head" data-toggle="${g.key}" aria-expanded="${isOpen}">${g.title} <span class="count">${mine.length}</span></button></h2>
      ${isOpen ? `<ul>${shown.map(card).join("")}</ul>` : ""}
      ${isOpen && mine.length > shown.length ? `<button class="more" data-all="${g.key}">Show all ${mine.length}</button>` : ""}
    </section>`;
  }).join("");
}

function topOwner(list) {
  const n = {};
  list.forEach((i) => i.owners.forEach((o) => (n[o] = (n[o] || 0) + 1)));
  const [o, count] = Object.entries(n).sort((a, b) => b[1] - a[1])[0];
  return `${people[o]?.name ?? o} has ${count}`;
}

const matches = (i) =>
  (!filters.client || i.client === filters.client) &&
  (!filters.owner || i.owners.includes(filters.owner)) &&
  (!filters.status || i.status === filters.status) &&
  (!filters.q || `${i.id} ${i.title}`.toLowerCase().includes(filters.q.toLowerCase()));

function saveToAddress() {
  const p = new URLSearchParams(location.search);
  FIELDS.forEach((f) => (filters[f] ? p.set(f, filters[f]) : p.delete(f)));
  history.replaceState(null, "", p.size ? `?${p}` : location.pathname);
}

function render() {
  saveToAddress();
  const base = items.filter(matches);
  document.getElementById("tiles").innerHTML = TILES.map((t) => {
    const l = base.filter(t.test);
    return `<button class="tile tile-${t.key}" data-view="${t.key}" aria-pressed="${view === t.key}">
      <span class="tile-n">${l.length}</span><span class="tile-label">${t.label}</span><span class="tile-note">${esc(t.note(l))}</span></button>`;
  }).join("");
  const tile = TILES.find((t) => t.key === view);
  const list = tile ? base.filter(tile.test) : base;
  document.getElementById("list").innerHTML = list.length
    ? (tile ? `<p class="showing">Showing ${list.length}: ${tile.label.toLowerCase()} <button type="button" class="more" data-reset>Show all jobs</button></p>` : "") + renderGroups(list)
    : `<p class="blank">${items.length ? "No jobs match these filters. Press Clear to see everything." : "No work yet. New jobs will show up here."}</p>`;
}

const $ = (id) => document.getElementById(id);
const options = (label, pairs) => `<option value="">${label}</option>` + pairs.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join("");

$("filters").addEventListener("input", () => {
  FIELDS.forEach((f) => (filters[f] = $(f).value));
  render();
});
$("clear").addEventListener("click", () => {
  $("filters").reset();
  FIELDS.forEach((f) => (filters[f] = ""));
  view = "";
  render();
});
$("tiles").addEventListener("click", (e) => {
  const b = e.target.closest("[data-view]");
  if (!b) return;
  view = view === b.dataset.view ? "" : b.dataset.view;
  render();
  $("tiles").querySelector(`[data-view="${b.dataset.view}"]`).focus();
});
$("client-links").addEventListener("click", (e) => {
  const a = e.target.closest("[data-client]");
  if (!a) return;
  e.preventDefault();
  $("client").value = filters.client = a.dataset.client;
  render();
});

document.getElementById("list").addEventListener("click", (e) => {
  const t = e.target.closest("[data-toggle]");
  const a = e.target.closest("[data-all]");
  if (t) open[t.dataset.toggle] = t.getAttribute("aria-expanded") !== "true";
  if (a) showAll[a.dataset.all] = true;
  const reset = e.target.closest("[data-reset]");
  if (reset) view = "";
  if (t || a || reset) render();
});

async function getJson(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

async function main() {
  const [work, team] = await Promise.all([getJson("data/work-items.json"), getJson("data/people-and-clients.json")]);
  today = work.today;
  people = Object.fromEntries(team.people.map((p) => [p.initials, p]));
  // ?state=empty and ?state=overloaded demonstrate the two extra states with the real data.
  const state = new URLSearchParams(location.search).get("state");
  let raw = work.items;
  if (state === "empty") raw = [];
  if (state === "overloaded") raw = [1, 2, 3, 4, 5].flatMap((n) => work.items.map((i) => ({ ...i, id: `${i.id}-${n}` })));
  items = prepare(raw);
  document.querySelector(`[data-state="${state || "normal"}"]`)?.setAttribute("aria-current", "page");
  const clients = team.clients.map((c) => c.name);
  document.getElementById("subtitle").textContent = `${fmt(today)} · ${items.length} jobs across ${clients.length} clients`;
  document.getElementById("client-links").innerHTML = clients.map((c) => `<a class="nav-link" href="#" data-client="${esc(c)}">${esc(c)}</a>`).join("");
  $("client").innerHTML = options("All clients", clients.map((c) => [c, c]));
  $("owner").innerHTML = options("Everyone", team.people.map((p) => [p.initials, p.name]));
  $("status").innerHTML = options("Any status", Object.entries(STATUS));
  const params = new URLSearchParams(location.search);
  FIELDS.forEach((f) => {
    $(f).value = params.get(f) ?? "";
    filters[f] = $(f).value;
  });
  render();
}

main().catch((err) => {
  document.getElementById("list").innerHTML = `<p class="blank">Could not load the work list. Check your connection and reload.</p>`;
  console.error(err);
});

document.getElementById("theme").addEventListener("click", () => {
  const root = document.documentElement;
  const dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  root.dataset.theme = dark ? "light" : "dark";
  try { localStorage.setItem("theme", root.dataset.theme); } catch {}
});
