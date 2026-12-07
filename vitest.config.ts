import { defineConfig } from "vitest/config";

// Only this checkout's tests: helper worktrees under .claude/ hold copies of them.
export default defineConfig({ test: { include: ["test/**/*.test.ts"] } });
