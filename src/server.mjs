import "dotenv/config";
import { createApp } from "./app.mjs";
import { pool } from "./db/pool.mjs";

const port = Number(process.env.PORT || 4330);
const host = process.env.HOST || "127.0.0.1";

const app = createApp();
const server = app.listen(port, host, () => {
  console.log(`Kestrel Supply running at http://${host}:${port}`);
});

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.once(signal, () => {
    server.close(async () => {
      await pool.end();
      process.exit(0);
    });
  });
}
