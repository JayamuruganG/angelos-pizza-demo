import { mkdirSync, existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';
import mongoose from 'mongoose';

export async function createStore({ uri, file }) {
  if (uri) {
    const connection = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 8000 }).asPromise();
    const models = {};
    for (const name of ['branches', 'products', 'users', 'orders', 'checkouts', 'payment_events']) {
      const schema = new mongoose.Schema({
        _id: String, code: String, branchId: String, createdAt: String, username: String,
      }, { strict: false, versionKey: false, minimize: false });
      if (name === 'orders') {
        schema.index({ code: 1 }, { unique: true });
        schema.index({ branchId: 1, createdAt: -1 });
      }
      if (name === 'users') schema.index({ username: 1 }, { unique: true });
      if (name === 'checkouts') {
        schema.add({ expiresAt: Date });
        schema.index({ expiresAt: 1 }, { expireAfterSeconds: 3600 });
      }
      models[name] = connection.model(name, schema, name);
      await models[name].init();
    }
    const unpack = ({ _id, ...fields }) => ({ id: _id, ...fields });
    return {
      async get(table, id) {
        const result = await models[table].findById(id).lean();
        return result && unpack(result);
      },
      async find(table, query = {}, limit = 0) {
        const operation = models[table].find(query).lean();
        if (table === 'orders') operation.sort({ createdAt: -1 });
        return (await operation.limit(limit)).map(unpack);
      },
      async insert(table, { id, ...fields }) {
        try {
          await models[table].create({ _id: id, ...fields });
          return true;
        } catch (error) {
          if (error.code === 11000) return false;
          throw error;
        }
      },
      async update(table, id, expected, patch) {
        const result = await models[table].findOneAndUpdate({ _id: id, ...expected }, { $set: patch }, { returnDocument: 'after' }).lean();
        return result && unpack(result);
      },
      async close() { await connection.close(); },
    };
  }

  const tables = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  function save(table, id, value) {
    const next = { ...tables, [table]: { ...tables[table], [id]: value } };
    writeFileSync(`${file}.tmp`, JSON.stringify(next), { mode: 0o600 });
    renameSync(`${file}.tmp`, file);
    tables[table] = next[table];
  }
  function matches(row, query) {
    return Object.entries(query).every(([key, value]) => row[key] === value);
  }
  return {
    async get(table, id) { return structuredClone(Object.hasOwn(tables[table] ?? {}, id) ? tables[table][id] : null); },
    async find(table, query = {}, limit = 0) {
      const rows = Object.values(tables[table] ?? {}).filter((row) => matches(row, query));
      if (table === 'orders') rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return structuredClone(limit ? rows.slice(0, limit) : rows);
    },
    async insert(table, row) {
      const rows = tables[table] ?? {};
      if (Object.hasOwn(rows, row.id) || Object.values(rows).some((other) =>
        (row.code && row.code === other.code) || (row.username && row.username === other.username))) return false;
      save(table, row.id, row);
      return true;
    },
    async update(table, id, expected, patch) {
      const rows = tables[table] ?? {};
      const current = Object.hasOwn(rows, id) ? rows[id] : null;
      if (!current || !matches(current, expected)) return null;
      const revised = structuredClone(current);
      for (const [path, value] of Object.entries(patch)) {
        const [field, child] = path.split('.');
        if (child) revised[field] = { ...revised[field], [child]: value };
        else revised[field] = value;
      }
      save(table, id, revised);
      return structuredClone(revised);
    },
    async close() {},
  };
}
