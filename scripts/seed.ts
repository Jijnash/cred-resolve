try {
  process.loadEnvFile(".env.local");
} catch {
  // .env.local optional if env vars are already set
}

import { seedDatabase } from "../lib/db/seed";
import { pool } from "../lib/db";

async function main() {
  console.log("Seeding database...");
  await seedDatabase();
  console.log("Seed complete.");
  await pool.end();
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
