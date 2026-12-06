import http from "node:http";
import { MongoClient } from "mongodb";

const PORT = Number(process.env.MONGO_BRIDGE_PORT || 4010);
const HOST = "127.0.0.1";
const MONGO_URI = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017";
const DB_NAME = process.env.MONGODB_DB || "cinewave_thesis";

const ALLOWED_COLLECTIONS = new Set([
  "movies",
  "users",
  "profiles",
  "watchlist_items",
  "watch_progress",
  "reactions",
  "comments",
  "payments",
  "catalog_sync_logs",
  "trend_snapshots",
  "blog_posts",
  "podcasts",
  "schedules",
  "rewards",
  "analytics_events",
]);

const client = new MongoClient(MONGO_URI);
let db;

async function getDb() {
  if (!db) {
    await client.connect();
    db = client.db(DB_NAME);
  }
  return db;
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);

  if (req.method === "GET" && url.pathname === "/health") {
    try {
      const database = await getDb();
      await database.command({ ping: 1 });
      return sendJson(res, 200, { ok: true, db: DB_NAME, port: PORT });
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  }

  if (req.method === "POST" && (url.pathname === "/query" || url.pathname === "/")) {
    try {
      const body = await readBody(req);
      const collectionName = String(body.collection || "").trim();
      const op = String(body.op || "").trim();

      if (!ALLOWED_COLLECTIONS.has(collectionName)) {
        return sendJson(res, 400, { ok: false, error: `Collection not allowed: ${collectionName}` });
      }

      const database = await getDb();
      const col = database.collection(collectionName);
      const filter = body.filter && typeof body.filter === "object" ? body.filter : {};
      const options = body.options && typeof body.options === "object" ? body.options : {};

      if (op === "find") {
        let cursor = col.find(filter);
        if (options.sort && typeof options.sort === "object") cursor = cursor.sort(options.sort);
        if (typeof options.skip === "number" && options.skip > 0) cursor = cursor.skip(options.skip);
        if (typeof options.limit === "number" && options.limit > 0) cursor = cursor.limit(options.limit);
        const docs = await cursor.toArray();
        return sendJson(res, 200, { ok: true, docs });
      }

      if (op === "findOne") {
        const doc = await col.findOne(filter);
        return sendJson(res, 200, { ok: true, doc });
      }

      if (op === "countDocuments") {
        const count = await col.countDocuments(filter);
        return sendJson(res, 200, { ok: true, count });
      }

      if (op === "insertOne") {
        const doc = body.doc && typeof body.doc === "object" ? body.doc : {};
        const result = await col.insertOne(doc);
        return sendJson(res, 200, { ok: true, insertedId: String(result.insertedId) });
      }

      if (op === "updateOne") {
        const update = body.update && typeof body.update === "object" ? body.update : {};
        const upsertOptions = body.options && typeof body.options === "object" ? body.options : {};
        const result = await col.updateOne(filter, update, upsertOptions);
        return sendJson(res, 200, {
          ok: true,
          matchedCount: result.matchedCount,
          modifiedCount: result.modifiedCount,
          upsertedId: result.upsertedId ? String(result.upsertedId) : null,
        });
      }

      if (op === "updateMany") {
        const update = body.update && typeof body.update === "object" ? body.update : {};
        const upsertOptions = body.options && typeof body.options === "object" ? body.options : {};
        const result = await col.updateMany(filter, update, upsertOptions);
        return sendJson(res, 200, {
          ok: true,
          matchedCount: result.matchedCount,
          modifiedCount: result.modifiedCount,
        });
      }

      if (op === "deleteOne") {
        const result = await col.deleteOne(filter);
        return sendJson(res, 200, { ok: true, deletedCount: result.deletedCount });
      }

      if (op === "deleteMany") {
        const result = await col.deleteMany(filter);
        return sendJson(res, 200, { ok: true, deletedCount: result.deletedCount });
      }

      return sendJson(res, 400, { ok: false, error: `Unsupported op: ${op}` });
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  }

  return sendJson(res, 404, { ok: false, error: "Not found" });
});

server.listen(PORT, HOST, () => {
  console.log(`MongoDB bridge listening on http://${HOST}:${PORT} (${DB_NAME})`);
});
