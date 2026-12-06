type FilterDoc = Record<string, unknown>;
type SortSpec = Record<string, 1 | -1>;

interface CursorOptions {
  sort?: SortSpec;
  skip?: number;
  limit?: number;
}

class MongoCursor {
  private readonly collectionName: string;
  private readonly bridgeUrl: string;
  private readonly filter: FilterDoc;
  private readonly options: CursorOptions = {};

  constructor(collectionName: string, bridgeUrl: string, filter: FilterDoc) {
    this.collectionName = collectionName;
    this.bridgeUrl = bridgeUrl;
    this.filter = filter;
  }

  sort(sortSpec: SortSpec): this {
    this.options.sort = sortSpec;
    return this;
  }

  skip(count: number): this {
    this.options.skip = count;
    return this;
  }

  limit(count: number): this {
    this.options.limit = count;
    return this;
  }

  async toArray<T = Record<string, unknown>>(): Promise<T[]> {
    const res = await fetch(this.bridgeUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        collection: this.collectionName,
        op: "find",
        filter: this.filter,
        options: this.options,
      }),
      cache: "no-store",
    });
    const data = (await res.json()) as { ok?: boolean; docs?: T[]; items?: T[]; error?: string };
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || `Mongo bridge find failed (${res.status})`);
    }
    return data.docs ?? data.items ?? [];
  }
}

class MongoCollectionClient {
  private readonly collectionName: string;
  private readonly bridgeUrl: string;

  constructor(collectionName: string, bridgeUrl: string) {
    this.collectionName = collectionName;
    this.bridgeUrl = bridgeUrl;
  }

  private async callBridge<T = Record<string, unknown>>(
    op: string,
    payload: Record<string, unknown>
  ): Promise<T> {
    const res = await fetch(this.bridgeUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        collection: this.collectionName,
        op,
        ...payload,
      }),
      cache: "no-store",
    });
    const data = (await res.json()) as T & { ok?: boolean; error?: string };
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || `Mongo bridge ${op} failed (${res.status})`);
    }
    return data;
  }

  find(filter: FilterDoc = {}): MongoCursor {
    return new MongoCursor(this.collectionName, this.bridgeUrl, filter);
  }

  async findOne<T = Record<string, unknown>>(filter: FilterDoc): Promise<T | null> {
    const data = await this.callBridge<{ doc?: T | null }>("findOne", { filter });
    return data.doc ?? null;
  }

  async countDocuments(filter: FilterDoc = {}): Promise<number> {
    const data = await this.callBridge<{ count?: number }>("countDocuments", { filter });
    return Number(data.count ?? 0);
  }

  async insertOne(doc: Record<string, unknown>): Promise<{ insertedId?: string }> {
    return this.callBridge<{ insertedId?: string }>("insertOne", { doc });
  }

  async updateOne(
    filter: FilterDoc,
    update: Record<string, unknown>,
    options: { upsert?: boolean } = {}
  ): Promise<{ matchedCount?: number; modifiedCount?: number; upsertedId?: string | null }> {
    return this.callBridge("updateOne", { filter, update, options });
  }

  async updateMany(
    filter: FilterDoc,
    update: Record<string, unknown>,
    options: { upsert?: boolean } = {}
  ): Promise<{ matchedCount?: number; modifiedCount?: number }> {
    return this.callBridge("updateMany", { filter, update, options });
  }

  async deleteOne(filter: FilterDoc): Promise<{ deletedCount?: number }> {
    return this.callBridge("deleteOne", { filter });
  }

  async deleteMany(filter: FilterDoc): Promise<{ deletedCount?: number }> {
    return this.callBridge("deleteMany", { filter });
  }
}

export async function getMongoDb() {
  const bridgeUrl =
    process.env.MONGO_BRIDGE_URL?.trim() || "http://127.0.0.1:4010/query";

  return {
    collection(name: string) {
      return new MongoCollectionClient(name, bridgeUrl);
    },
  };
}
