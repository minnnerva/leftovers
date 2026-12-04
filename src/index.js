// West Cambridge Leftover Food board — Cloudflare Worker + Durable Object.
// API:
//   GET  /api/posts              -> active posts (not expired, not marked gone)
//   POST /api/posts              -> create a post
//   POST /api/posts/:id/gone     -> mark "all gone"
//   POST /api/posts/:id/still    -> confirm "still there"
// Everything else is served from ./public.

import { DurableObject } from "cloudflare:workers";

export const BUILDINGS = [
  "Ray Dolby Centre (Cavendish Laboratory)",
  "Cavendish Laboratory – other buildings",
  "Maxwell Centre",
  "William Gates Building (Computer Science)",
  "Roger Needham Building",
  "Chemical Engineering & Biotechnology",
  "Materials Science & Metallurgy",
  "Institute for Manufacturing (IfM)",
  "Civil Engineering Building",
  "Electrical Engineering Building",
  "Whittle Laboratory",
  "Hauser Forum",
  "West Hub",
  "Physics of Medicine",
  "Veterinary School",
  "University Sports Centre",
  "British Antarctic Survey",
  "Other (say where in the details)",
];

const FOODS = [
  "🥪 Sandwiches & wraps", "🍕 Pizza", "🍲 Hot food", "🥗 Salad", "🍣 Sushi",
  "🥐 Pastries", "🍰 Cake & sweets", "🍪 Biscuits & snacks", "🍎 Fruit",
  "🧀 Cheese & crackers", "🥤 Drinks", "➕ Other",
];
const AMOUNTS = ["A little (1–5 people)", "Some (5–15 people)", "Lots (15+ people)"];
const DURATIONS = [30, 60, 120, 180, 360];
const DIETARY = ["Vegetarian", "Vegan", "Gluten-free", "Halal", "Contains nuts"];
const MAX_POSTS_PER_HOUR = 8;
const MAX_HOURS = 6;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

const clean = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      const stub = env.BOARD.get(env.BOARD.idFromName("west-cambridge"));
      return stub.fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};

export class FoodBoard extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
  }

  async loadPosts() {
    const posts = (await this.ctx.storage.get("posts")) || [];
    const now = Date.now();
    // Keep expired/gone posts for 2 hours (so "all gone" shows briefly), then drop them.
    const kept = posts.filter((p) => Math.max(p.until, p.goneAt || 0) > now - 2 * 3600e3);
    if (kept.length !== posts.length) await this.ctx.storage.put("posts", kept);
    return kept;
  }

  async rateLimited(request) {
    const ip = request.headers.get("cf-connecting-ip") || "local";
    const key = "rl:" + ip;
    const now = Date.now();
    const hits = ((await this.ctx.storage.get(key)) || []).filter((t) => t > now - 3600e3);
    if (hits.length >= MAX_POSTS_PER_HOUR) return true;
    hits.push(now);
    await this.ctx.storage.put(key, hits);
    return false;
  }

  async fetch(request) {
    const url = new URL(request.url);
    const parts = url.pathname.split("/").filter(Boolean); // ["api","posts",id?,action?]
    if (parts[1] !== "posts") return json({ error: "Not found" }, 404);

    // List
    if (request.method === "GET" && parts.length === 2) {
      const now = Date.now();
      const posts = (await this.loadPosts())
        .filter((p) => !p.goneAt && p.until > now)
        .sort((a, b) => b.createdAt - a.createdAt);
      return json({ posts, buildings: BUILDINGS, foods: FOODS, amounts: AMOUNTS, durations: DURATIONS, dietary: DIETARY, now });
    }

    if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);

    // Create
    if (parts.length === 2) {
      let body;
      try { body = await request.json(); } catch { return json({ error: "Bad request" }, 400); }

      if (body.website) return json({ ok: true }); // honeypot for bots

      const building = clean(body.building, 80);
      const where = clean(body.where, 80);
      const pick = (arr, allowed) =>
        Array.isArray(arr) ? [...new Set(arr)].filter((x) => allowed.includes(x)) : [];
      const foods = pick(body.foods, FOODS);
      const other = foods.includes("➕ Other") ? clean(body.other, 60) : "";
      const amount = AMOUNTS.includes(body.amount) ? body.amount : "";
      const minutes = DURATIONS.includes(Number(body.minutes)) ? Number(body.minutes) : 60;
      const dietary = pick(body.dietary, DIETARY);

      // Only the building and the room/area are required; everything else is optional.
      if (!BUILDINGS.includes(building)) return json({ error: "Please choose a building." }, 400);
      if (where.length < 2) return json({ error: "Please say where in the building (room or area)." }, 400);
      if (await this.rateLimited(request))
        return json({ error: "You've posted a lot in the last hour — please try again later." }, 429);

      const now = Date.now();
      const post = {
        id: crypto.randomUUID().slice(0, 8),
        building, where, foods, other, amount, dietary,
        createdAt: now,
        until: now + minutes * 60e3,
        stillAt: null,
        goneAt: null,
      };
      const posts = await this.loadPosts();
      posts.push(post);
      await this.ctx.storage.put("posts", posts.slice(-200));
      return json({ ok: true, post }, 201);
    }

    // Gone / still there
    if (parts.length === 4 && (parts[3] === "gone" || parts[3] === "still")) {
      const posts = await this.loadPosts();
      const post = posts.find((p) => p.id === parts[2]);
      if (!post) return json({ error: "That post has already ended." }, 404);
      if (parts[3] === "gone") post.goneAt = Date.now();
      else post.stillAt = Date.now();
      await this.ctx.storage.put("posts", posts);
      return json({ ok: true, post });
    }

    return json({ error: "Not found" }, 404);
  }
}
