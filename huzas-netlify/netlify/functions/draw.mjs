import { getStore } from "@netlify/blobs";

const NAMES = ["Fanni", "Tóma", "Bendi", "Enikő", "Báló", "Kristóf"];
const norm = (s) => String(s || "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const json = (o, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

async function readAll(store) {
  const { blobs } = await store.list();
  const rows = [];
  for (const b of blobs) {
    const v = await store.get(b.key, { type: "json" });
    if (v && v.giver) rows.push(v);
  }
  return rows;
}

export default async (req) => {
  const store = getStore({ name: "huzas", consistency: "strong" });

  if (req.method === "GET") {
    const rows = await readAll(store);
    return json({ drawn: rows.map((r) => r.giver) });
  }
  if (req.method !== "POST") return json({ error: "method" }, 405);

  let body = {};
  try { body = await req.json(); } catch {}
  const giver = NAMES.find((n) => norm(n) === norm(body.name));
  if (!giver) return json({ error: "unknown" }, 400);
  const key = norm(giver);

  for (let attempt = 0; attempt < 6; attempt++) {
    const rows = await readAll(store);
    if (rows.some((r) => r.giver === giver)) return json({ error: "already" }, 409);

    const taken = new Set(rows.map((r) => r.receiver));
    const givers = new Set(rows.map((r) => r.giver));
    givers.add(giver);
    const remG = NAMES.filter((n) => !givers.has(n));
    const cands = NAMES.filter((n) => {
      if (n === giver || taken.has(n)) return false;
      const remR = NAMES.filter((r) => !taken.has(r) && r !== n);
      return !(remG.length === 1 && remR.length === 1 && remG[0] === remR[0]);
    });
    if (!cands.length) return json({ error: "none" }, 409);

    const pick = cands[Math.floor(Math.random() * cands.length)];
    const res = await store.setJSON(key, { giver, receiver: pick }, { onlyIfNew: true });
    if (res && res.modified === false) return json({ error: "already" }, 409);

    // ütközés-ellenőrzés: ha közben más is ugyanazt húzta, visszalépünk és újra próbáljuk
    const after = await readAll(store);
    if (after.filter((r) => r.receiver === pick).length > 1) {
      await store.delete(key);
      await new Promise((r) => setTimeout(r, 150 + Math.random() * 300));
      continue;
    }
    return json({ receiver: pick });
  }
  return json({ error: "busy" }, 503);
};

export const config = { path: "/api/draw" };
