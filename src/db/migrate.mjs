import "dotenv/config";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { pool } from "./pool.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const schemaSql = readFileSync(join(__dirname, "schema.sql"), "utf8");

export async function migrate() {
  await pool.query(schemaSql);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await migrate();
    console.log("Database schema migrated successfully.");
  } finally {
    await pool.end();
  }
}
