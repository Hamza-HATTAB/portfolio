import "dotenv/config";
import { defineConfig, env } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: process.argv[2] === "generate"
      ? process.env.DIRECT_URL || "postgresql://unused:unused@localhost:5432/unused"
      : env("DIRECT_URL"),
  },
});
