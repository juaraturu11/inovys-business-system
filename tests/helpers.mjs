import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("..", import.meta.url));
export const migrationsDir = join(root, "supabase", "migrations");

export function readApp() {
  return readFileSync(join(root, "app.js"), "utf8");
}

export function readMigrations() {
  const files = readdirSync(migrationsDir)
    .filter(file => file.endsWith(".sql"))
    .sort();
  const byName = Object.fromEntries(
    files.map(file => [file, readFileSync(join(migrationsDir, file), "utf8")])
  );
  return {
    files,
    byName,
    all: files.map(file => byName[file]).join("\n")
  };
}

export function matchOrEmpty(source, pattern) {
  return source.match(pattern)?.[0] ?? "";
}

export function unique(values) {
  return [...new Set(values)].sort();
}
