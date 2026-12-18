import mysql from "mysql2/promise";
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { DB_HOST, DB_NAME, DB_PASSWORD, DB_PORT, DB_USER } from "astro:env/server";

let pool: Pool | undefined;

export function getPool(): Pool {
  pool ??= mysql.createPool({
    host: DB_HOST,
    port: DB_PORT,
    database: DB_NAME,
    user: DB_USER,
    password: DB_PASSWORD,
    charset: "utf8mb4",
    connectionLimit: 10,
    // SUM()/AVG() return DECIMAL; we want plain JS numbers
    decimalNumbers: true,
    supportBigNumbers: true,
    bigNumberStrings: false,
    // the existing data stores datetimes as naive UTC (Django's convention)
    timezone: "Z",
    dateStrings: false,
  });
  return pool;
}

type Params = unknown[] | Record<string, unknown>;
type Executor = Pick<Pool, "query">;

export async function query<T = Record<string, any>>(sql: string, params: Params = [], db: Executor = getPool()): Promise<T[]> {
  const [rows] = await db.query<RowDataPacket[]>(sql, params as any);
  return rows as T[];
}

export async function queryOne<T = Record<string, any>>(sql: string, params: Params = [], db: Executor = getPool()): Promise<T | undefined> {
  const rows = await query<T>(sql, params, db);
  return rows[0];
}

export async function execute(sql: string, params: Params = [], db: Executor = getPool()): Promise<ResultSetHeader> {
  const [result] = await db.query<ResultSetHeader>(sql, params as any);
  return result;
}

export async function transaction<T>(fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

/** Current time, stored as naive UTC like the existing rows. */
export const now = () => new Date();
