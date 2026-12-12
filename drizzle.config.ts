try {
  process.loadEnvFile(".env.local");
} catch {
  // .env.local optional if env vars are already set
}

import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./lib/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL!,
  },
  schemaFilter: ["app", "sandbox"],
});
