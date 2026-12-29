import EmbeddedPostgres from "embedded-postgres";
import { existsSync, mkdirSync } from "node:fs";

mkdirSync(".local", { recursive: true });

const pg = new EmbeddedPostgres({
  databaseDir: ".local/db",
  user: "kestrel",
  password: "localonly",
  port: 54331,
  persistent: true,
  autoRehydrateSymlinks: true,
  postgresFlags: ["-h", "127.0.0.1"],
});

if (!existsSync(".local/db/PG_VERSION")) {
  await pg.initialise();
}

await pg.start();
console.log("Local PostgreSQL running on postgresql://kestrel:localonly@127.0.0.1:54331/postgres");

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.once(signal, async () => {
    await pg.stop();
    process.exit(0);
  });
}
