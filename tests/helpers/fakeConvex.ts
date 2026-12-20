/* eslint-disable @typescript-eslint/no-explicit-any */
export type FakeRow = Record<string, any> & { _id: string };

export type FakeDb = {
  tables: Record<string, FakeRow[]>;
  get(id: string): Promise<FakeRow | null>;
  insert(table: string, doc: Record<string, any>): Promise<string>;
  patch(id: string, patch: Record<string, any>): Promise<string>;
  query(table: string): { withIndex(name: string, fn: (q: any) => any): any };
};

/** Runtime tokens used to mock `src/convex/_generated/api` in tests. */
export const apiTokens = {
  reviews: {
    create: "reviews:create",
    get: "reviews:get",
    complete: "reviews:complete",
    fail: "reviews:fail",
    addFinding: "reviews:addFinding",
    addFindings: "reviews:addFindings",
    createAgentRuns: "reviews:createAgentRuns",
    updateAgentRun: "reviews:updateAgentRun",
    listByUser: "reviews:listByUser",
  },
  documents: {
    createDocument: "documents:createDocument",
    updateDocumentStatus: "documents:updateDocumentStatus",
    storeChunks: "documents:storeChunks",
    reserveAssistantQuery: "documents:reserveAssistantQuery",
    markAssistantQueryAnswered: "documents:markAssistantQueryAnswered",
    listDocuments: "documents:listDocuments",
    getChunks: "documents:getChunks",
    ingestFromRepo: "documents:ingestFromRepo",
    ask: "documents:ask",
  },
  aiReview: {
    run: "aiReview:run",
  },
} as const;

export const internalTokens = {
  reviews: {
    claimPending: "reviews:claimPending",
    updateStatus: "reviews:updateStatus",
  },
} as const;

export function createFakeDb(
  seed: Record<string, Array<Record<string, any>>> = {},
): FakeDb {
  const tables: Record<string, FakeRow[]> = {};
  let counter = 0;
  for (const [table, rows] of Object.entries(seed)) {
    tables[table] = rows.map((row) => ({
      ...row,
      _id: String(row._id ?? `${table}_${(counter += 1)}`),
    }));
  }
  const ensure = (table: string) => (tables[table] ??= []);

  const db: FakeDb = {
    tables,
    async get(id) {
      for (const rows of Object.values(tables)) {
        const found = rows.find((row) => row._id === id);
        if (found) return { ...found };
      }
      return null;
    },
    async insert(table, doc) {
      counter += 1;
      const _id = String(doc._id ?? `${table}_${counter}`);
      ensure(table).push({ ...doc, _id });
      return _id;
    },
    async patch(id, patch) {
      for (const rows of Object.values(tables)) {
        const row = rows.find((item) => item._id === id);
        if (row) {
          Object.assign(row, patch);
          return id;
        }
      }
      throw new Error(`Row not found: ${id}`);
    },
    query(table) {
      const rows = ensure(table);
      return {
        withIndex(_name, fn) {
          const filters: Array<{ op: "eq" | "gte"; field: string; value: any }> = [];
          const q = {
            eq(field: string, value: any) {
              filters.push({ op: "eq", field, value });
              return q;
            },
            gte(field: string, value: any) {
              filters.push({ op: "gte", field, value });
              return q;
            },
          };
          fn(q);
          let result = rows.filter((row) =>
            filters.every((filter) =>
              filter.op === "eq"
                ? row[filter.field] === filter.value
                : Number(row[filter.field]) >= Number(filter.value),
            ),
          );
          const chain = {
            order(direction: "asc" | "desc") {
              result = [...result].sort(
                (a, b) => Number(a.createdAt ?? 0) - Number(b.createdAt ?? 0),
              );
              if (direction === "desc") result.reverse();
              return chain;
            },
            async collect() {
              return result.map((row) => ({ ...row }));
            },
            async first() {
              return result.length > 0 ? { ...result[0] } : null;
            },
          };
          return chain;
        },
      };
    },
  };
  return db;
}

export function createMutationCtx(db: FakeDb, userId: string | null) {
  return {
    db,
    auth: {
      getUserIdentity: async () => (userId ? { subject: userId } : null),
    },
  } as any;
}

/** Serializes async tasks the way Convex serializes mutation transactions. */
export function createSerialQueue() {
  let tail: Promise<unknown> = Promise.resolve();
  return function runExclusive<T>(task: () => Promise<T>): Promise<T> {
    const next = tail.then(task, task);
    tail = next.catch(() => undefined);
    return next;
  };
}

export type Handler = (ctx: any, args: any) => Promise<any>;

export function createActionCtx(options: {
  db: FakeDb;
  userId: string | null;
  handlers: Record<string, Handler>;
  vectorSearch?: (
    table: string,
    index: string,
    query: any,
  ) => Promise<Array<{ _id: string; _score: number }>>;
}) {
  const queue = createSerialQueue();
  const mutationLog: string[] = [];
  const ctx = {
    auth: {
      getUserIdentity: async () => (options.userId ? { subject: options.userId } : null),
    },
    async runQuery(ref: string, args: any) {
      const name = String(ref);
      const handler = options.handlers[name];
      if (!handler) throw new Error(`Unhandled query in fake ctx: ${name}`);
      return await handler(createMutationCtx(options.db, options.userId), args);
    },
    async runMutation(ref: string, args: any) {
      const name = String(ref);
      const handler = options.handlers[name];
      if (!handler) throw new Error(`Unhandled mutation in fake ctx: ${name}`);
      mutationLog.push(name);
      return await queue(() => handler(createMutationCtx(options.db, options.userId), args));
    },
    async vectorSearch(table: string, index: string, query: any) {
      if (!options.vectorSearch) return [];
      return await options.vectorSearch(table, index, query);
    },
    mutationLog,
  };
  return ctx;
}

export function evaluateFilter(expr: any, row: FakeRow): boolean {
  if (!expr) return true;
  if (expr.type === "eq") return row[expr.field] === expr.value;
  if (expr.type === "or") {
    return expr.exprs.some((item: any) => evaluateFilter(item, row));
  }
  return false;
}

/** Mimics Convex vector search: apply the index filter before the top-k limit. */
export function createFakeVectorSearch(
  db: FakeDb,
  scores: Record<string, number> = {},
) {
  return async (_table: string, _index: string, query: any) => {
    const expr = query.filter?.({
      eq: (field: string, value: any) => ({ type: "eq", field, value }),
      or: (...exprs: any[]) => ({ type: "or", exprs }),
    });
    const matches = (db.tables.documentChunks ?? []).filter((row) =>
      evaluateFilter(expr, row),
    );
    const ranked = matches
      .map((row) => ({ _id: row._id, _score: scores[row._id] ?? 0.9 }))
      .sort((a, b) => b._score - a._score);
    return ranked.slice(0, typeof query.limit === "number" ? query.limit : 10);
  };
}
