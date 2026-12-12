/**
 * Why this file exists:
 * Loads sandbox source/config/logs safely, overlays merged PR patches from Postgres
 * (so sandbox mutations work on read-only serverless filesystems), and executes
 * sandbox code and tests inside node:vm with a 2-second timeout.
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import assert from "node:assert/strict";
import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { patches, pullRequests } from "@/lib/db/schema";

const SANDBOX_ROOT = path.resolve(process.cwd(), "sandbox");

export function resolveSandboxPath(relPath: string): string {
  const clean = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
  if (clean.includes("..")) {
    throw new Error("Path traversal '..' is not allowed");
  }
  const full = path.resolve(process.cwd(), clean);
  if (!full.startsWith(SANDBOX_ROOT + path.sep) && full !== SANDBOX_ROOT) {
    throw new Error("Path must stay inside sandbox/");
  }
  return full;
}

export async function getMergedPatchOverlays(): Promise<Record<string, string>> {
  try {
    const merged = await db
      .select({
        path: patches.path,
        newContent: patches.newContent,
      })
      .from(pullRequests)
      .innerJoin(patches, eq(pullRequests.patchId, patches.id))
      .where(eq(pullRequests.status, "merged"))
      .orderBy(desc(pullRequests.reviewedAt));

    const map: Record<string, string> = {};
    for (const row of merged) {
      const key = row.path.replace(/\\/g, "/");
      if (!(key in map)) {
        map[key] = row.newContent;
      }
    }
    return map;
  } catch {
    return {};
  }
}

export async function readSandboxFile(
  relPath: string,
  overlays?: Record<string, string>
): Promise<string> {
  const normalized = relPath.replace(/\\/g, "/");
  const activeOverlays = overlays ?? (await getMergedPatchOverlays());
  if (normalized in activeOverlays) {
    return activeOverlays[normalized];
  }
  const full = resolveSandboxPath(normalized);
  return fs.readFileSync(full, "utf8");
}

export function listSandboxFiles(service: string): string[] {
  const serviceDir = resolveSandboxPath(`sandbox/${service}`);
  const out: string[] = [];
  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else {
        out.push(
          path.relative(process.cwd(), full).replace(/\\/g, "/")
        );
      }
    }
  }
  walk(serviceDir);
  return out;
}

export function loadSandboxModuleInVm(
  relEntryPath: string,
  fileOverrides: Record<string, string> = {}
): Record<string, unknown> {
  const cache: Record<string, { exports: unknown }> = {};

  function localRequire(fromRelPath: string, spec: string): unknown {
    if (spec === "node:assert/strict" || spec === "assert/strict") {
      return assert;
    }
    if (!spec.startsWith(".")) {
      throw new Error(`Sandbox module cannot require external package: ${spec}`);
    }
    const baseDir = path.posix.dirname(fromRelPath.replace(/\\/g, "/"));
    let target = path.posix.normalize(path.posix.join(baseDir, spec));
    if (!target.endsWith(".js") && !target.endsWith(".json")) {
      target += ".js";
    }
    if (cache[target]) return cache[target].exports;

    const code =
      target in fileOverrides
        ? fileOverrides[target]
        : fs.readFileSync(resolveSandboxPath(target), "utf8");

    if (target.endsWith(".json")) {
      const parsed = JSON.parse(code);
      cache[target] = { exports: parsed };
      return parsed;
    }

    const mod = { exports: {} as Record<string, unknown> };
    cache[target] = mod;
    const wrapped = `(function(exports, require, module) {\n${code}\n})`;
    const fn = vm.runInNewContext(
      wrapped,
      {
        Date,
        Intl,
        Math,
        Number,
        String,
        Boolean,
        Array,
        Object,
        JSON,
        Error,
        RegExp,
        console,
      },
      { timeout: 2000, filename: target }
    ) as (
      exports: unknown,
      require: (s: string) => unknown,
      module: { exports: unknown }
    ) => void;

    fn(mod.exports, (childSpec: string) => localRequire(target, childSpec), mod);
    return mod.exports;
  }

  return localRequire(
    "sandbox/root.js",
    "../" + relEntryPath.replace(/\\/g, "/")
  ) as Record<string, unknown>;
}

export async function runSandboxTests(params: {
  service: string;
  overridePath?: string;
  overrideContent?: string;
}): Promise<{
  passed: number;
  failed: number;
  results: Array<{ name: string; ok: boolean; error?: string }>;
  durationMs: number;
}> {
  const start = Date.now();
  const overlays = await getMergedPatchOverlays();
  if (params.overridePath && params.overrideContent !== undefined) {
    overlays[params.overridePath.replace(/\\/g, "/")] = params.overrideContent;
  }

  const testRelPath =
    params.service === "collections-service"
      ? "sandbox/collections-service/tests/dashboard.test.js"
      : `sandbox/${params.service}/tests/index.test.js`;

  const testMod = loadSandboxModuleInVm(testRelPath, overlays) as {
    tests?: Array<{ name: string; fn: () => void }>;
  };

  const suite = testMod.tests ?? [];
  const results: Array<{ name: string; ok: boolean; error?: string }> = [];
  let passed = 0;
  let failed = 0;

  for (const t of suite) {
    try {
      t.fn();
      passed++;
      results.push({ name: t.name, ok: true });
    } catch (err) {
      failed++;
      results.push({
        name: t.name,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return {
    passed,
    failed,
    results,
    durationMs: Date.now() - start,
  };
}

export function computeSimpleDiff(oldText: string, newText: string): string {
  const oldLines = oldText.split("\n");
  const newLines = newText.split("\n");
  const max = Math.max(oldLines.length, newLines.length);
  const diffLines: string[] = [];
  for (let i = 0; i < max; i++) {
    const a = oldLines[i];
    const b = newLines[i];
    if (a === b) {
      if (a !== undefined) diffLines.push(`  ${a}`);
    } else {
      if (a !== undefined) diffLines.push(`- ${a}`);
      if (b !== undefined) diffLines.push(`+ ${b}`);
    }
  }
  return diffLines.join("\n");
}

export function validateSandboxSql(sqlQuery: string): {
  valid: boolean;
  reason?: string;
} {
  const trimmed = sqlQuery.trim();
  if (!trimmed) {
    return { valid: false, reason: "Empty SQL query" };
  }
  if (trimmed.includes(";")) {
    return { valid: false, reason: "Multiple statements (semicolons) are not allowed" };
  }
  if (!/^(select|with)\b/i.test(trimmed)) {
    return { valid: false, reason: "Only SELECT queries are allowed" };
  }
  if (/\b(insert|update|delete|drop|alter|create|truncate|grant|revoke|into)\b/i.test(trimmed)) {
    return { valid: false, reason: "Write or DDL keywords are not allowed" };
  }
  if (/\bapp\./i.test(trimmed)) {
    return { valid: false, reason: "Access to app schema is forbidden; only sandbox schema is allowed" };
  }
  return { valid: true };
}
