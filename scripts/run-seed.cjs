#!/usr/bin/env node
"use strict";

const { spawnSync } = require("node:child_process");
const { existsSync } = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const builtSeed = path.join(root, "dist", "seed.cjs");
const tsSeed = path.join(root, "prisma", "seed.ts");
const args = process.argv.slice(2);

if (existsSync(builtSeed)) {
  const res = spawnSync(process.execPath, [builtSeed, ...args], {
    cwd: root,
    stdio: "inherit",
  });
  process.exit(res.status ?? 1);
}

const tsxBin = path.join(
  root,
  "node_modules",
  ".bin",
  process.platform === "win32" ? "tsx.cmd" : "tsx",
);

if (existsSync(tsxBin)) {
  const res = spawnSync(tsxBin, [tsSeed, ...args], {
    cwd: root,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  process.exit(res.status ?? 1);
}

console.error("Не найден ни dist/seed.cjs, ни tsx для запуска prisma/seed.ts.");
process.exit(1);
