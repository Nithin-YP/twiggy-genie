import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
    // Unit tests never query the DB; PrismaClient only needs a syntactically valid URL to construct.
    env: { DATABASE_URL: process.env.DATABASE_URL ?? "postgresql://unused:unused@localhost:5432/unused" },
  },
});
