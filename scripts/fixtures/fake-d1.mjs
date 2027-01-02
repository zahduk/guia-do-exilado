// Test-only D1 on node:sqlite.
import { DatabaseSync } from 'node:sqlite';

export function fakeD1(schema) {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(schema);
  const stats = { queries: 0 };
  const exec = (sql, args) => {
    stats.queries++;
    const st = db.prepare(sql);
    if (/^\s*(SELECT|WITH)\b/i.test(sql) || /\bRETURNING\b/i.test(sql)) {
      const results = st.all(...args).map((r) => ({ ...r }));
      return { results, success: true, meta: { changes: /^\s*SELECT/i.test(sql) ? 0 : results.length } };
    }
    const r = st.run(...args);
    return { results: [], success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  };
  const stmt = (sql, args = []) => ({
    bind(...a) {
      for (const v of a) if (v === undefined) throw new Error("D1_TYPE_ERROR: Type 'undefined' not supported");
      return stmt(sql, a.map((v) => (typeof v === 'boolean' ? Number(v) : v)));
    },
    async first(col) {
      const row = exec(sql, args).results[0] ?? null;
      return col ? (row ? row[col] : null) : row;
    },
    async all() {
      return exec(sql, args);
    },
    async run() {
      return exec(sql, args);
    },
    sql,
    _exec: () => exec(sql, args),
  });
  return {
    raw: db,
    stats,
    // ms the answer of a batch takes, for two calls at the same moment.
    lag: 0,
    prepare: (sql) => stmt(sql),
    async batch(list) {
      db.exec('BEGIN');
      try {
        const out = list.map((s) => s._exec());
        db.exec('COMMIT');
        if (this.lag) await new Promise((r) => setTimeout(r, this.lag));
        return out;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
  };
}
