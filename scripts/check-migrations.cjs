#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports -- Standalone CommonJS script run by GitHub Actions. */
// supabase/migrations 파일 이름 검사 — GitHub Actions가 운영 DB에 자동 적용하기 전에 돌린다.
// Supabase CLI는 파일 이름 앞의 숫자를 "버전"으로 쓰고, 버전 순서대로 한 번씩만 적용한다.
// - 이름: <14자리 버전 YYYYMMDDHHMMSS>_<소문자·숫자·_>.sql
// - 버전은 겹치면 안 된다 (같은 버전이면 둘 중 하나만 기록돼 다른 하나가 적용되지 않거나 실패)
// - 새 파일은 마지막 버전보다 커야 한다 (더 작으면 운영 적용 단계에서 CLI가 거부한다)
const fs = require("node:fs");
const path = require("node:path");

const dir = path.join(__dirname, "..", "supabase", "migrations");
const files = fs.readdirSync(dir).filter((name) => !name.startsWith("."));
const problems = [];
const seen = new Map();

for (const name of files) {
  const match = name.match(/^(\d{14})_[a-z0-9_]+\.sql$/);
  if (!match) {
    problems.push(`이름 형식이 틀려요: ${name} (예: 20261220093000_add_something.sql)`);
    continue;
  }
  const version = match[1];
  if (seen.has(version)) {
    problems.push(`버전이 겹쳐요: ${seen.get(version)} / ${name}`);
  }
  seen.set(version, name);
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}

const versions = [...seen.keys()].sort();
console.log(`migration ${versions.length}개 이름 OK (마지막 버전 ${versions.at(-1)})`);
