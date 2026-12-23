#!/usr/bin/env node
// 每天从预制卡片池取一张，替换日期、推送到微信、记录历史并从池中移出。
// 用法：node scripts/daily-push.mjs [--date YYYY-MM-DD] [--dry-run] [--wait-until HH:MM]
// --wait-until：北京时间早于 HH:MM 时先等到该时间再推送（供定时任务提前触发时使用）。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);

function argValue(name) {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : '';
}

function beijingDate() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const pick = (type) => parts.find((part) => part.type === type)?.value || '';
  return `${pick('year')}-${pick('month')}-${pick('day')}`;
}

function waitMsUntilBeijing(hhmm) {
  const [hh, mm] = hhmm.split(':').map(Number);
  const now = new Date();
  const beijing = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  const target = Date.UTC(
    beijing.getUTCFullYear(),
    beijing.getUTCMonth(),
    beijing.getUTCDate(),
    hh,
    mm,
    0,
    0,
  ) - 8 * 60 * 60 * 1000;
  return Math.max(0, target - now.getTime());
}

function escapeCell(value) {
  return String(value).replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
}

function extractMeta(markdown) {
  const meta = markdown.match(/^\*\*领域[：:]\*\*\s*(.+?)\s*[·•]\s*\*\*名词[：:]\*\*\s*(.+)$/m);
  return meta ? { domain: meta[1].trim(), term: meta[2].trim() } : { domain: '', term: '' };
}

const dateArg = argValue('--date');
if (dateArg && !/^\d{4}-\d{2}-\d{2}$/.test(dateArg)) {
  console.error('日期格式应为 YYYY-MM-DD');
  process.exit(1);
}
const date = dateArg || beijingDate();
const dryRun = args.includes('--dry-run');
const waitUntil = argValue('--wait-until');
if (waitUntil && !/^([01]\d|2[0-3]):[0-5]\d$/.test(waitUntil)) {
  console.error('--wait-until 格式应为 HH:MM（24 小时制）');
  process.exit(1);
}

const cardsDir = path.join(ROOT, 'knowledge', 'cards');
const poolDir = path.join(ROOT, 'knowledge', 'pool');
const readmePath = path.join(ROOT, 'knowledge', 'README.md');
const cardPath = path.join(cardsDir, `${date}.md`);

fs.mkdirSync(cardsDir, { recursive: true });

if (fs.existsSync(cardPath)) {
  console.log(`今天（${date}）已经推送过卡片，跳过。`);
  process.exit(0);
}

// 定时任务可能在 08:30 前被触发；此时先等到 08:30，再推送。
if (!dryRun && waitUntil && date === beijingDate()) {
  const waitMs = waitMsUntilBeijing(waitUntil);
  if (waitMs > 0) {
    console.log(`北京时间 ${waitUntil} 前不推送，等待约 ${Math.ceil(waitMs / 60000)} 分钟……`);
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    if (fs.existsSync(cardPath)) {
      console.log(`今天（${date}）已经推送过卡片，跳过。`);
      process.exit(0);
    }
  }
}

const poolFiles = fs.existsSync(poolDir)
  ? fs.readdirSync(poolDir).filter((name) => name.endsWith('.md')).sort()
  : [];
if (!poolFiles.length) {
  console.error('卡片池 knowledge/pool/ 里已经没有卡片了，请补充新的预制卡片。');
  process.exit(1);
}

const poolFile = path.join(poolDir, poolFiles[0]);
let card = fs.readFileSync(poolFile, 'utf8').replace(/\r\n?/g, '\n').trim();
if (!card.includes('{{DATE}}')) {
  console.error(`卡片 ${poolFiles[0]} 缺少 {{DATE}} 占位符。`);
  process.exit(1);
}
card = `${card.replaceAll('{{DATE}}', date)}\n`;

const meta = extractMeta(card);
if (!meta.domain || !meta.term) {
  console.error(`卡片 ${poolFiles[0]} 缺少领域/名词元信息。`);
  process.exit(1);
}
const title = `知识卡片 · ${date} · ${meta.term}`;

if (dryRun) {
  console.log(JSON.stringify({
    date,
    pool: poolFiles[0],
    domain: meta.domain,
    term: meta.term,
    title,
    poolRemainingAfter: poolFiles.length - 1,
    cardPath,
  }, null, 2));
  process.exit(0);
}

// 先把卡片写到临时位置，推送成功后再改仓库，避免失败时消耗池中卡片。
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-card-'));
const tmpCard = path.join(tmpDir, `${date}.md`);
fs.writeFileSync(tmpCard, card, 'utf8');
const push = spawnSync(
  process.execPath,
  [path.join(ROOT, 'scripts', 'wechat-push.mjs'), '--card', tmpCard, '--title', title],
  { stdio: 'inherit', env: process.env },
);
fs.rmSync(tmpDir, { recursive: true, force: true });
if (push.status !== 0) {
  console.error('PushPlus 推送失败，本次不消耗卡片池。');
  process.exit(push.status ?? 1);
}

fs.writeFileSync(cardPath, card, 'utf8');

let readme = fs.existsSync(readmePath)
  ? fs.readFileSync(readmePath, 'utf8')
  : '# 已推送的知识卡片\n\n每天 08:30 自动生成并推送一张知识卡片；这里记录日期、领域和概念。\n\n| 日期 | 领域 | 概念 | 卡片 |\n| --- | --- | --- | --- |\n';
if (!readme.endsWith('\n')) readme += '\n';
if (!new RegExp(`^\\|\\s*${date}\\s*\\|`, 'm').test(readme)) {
  readme += `| ${date} | ${escapeCell(meta.domain)} | ${escapeCell(meta.term)} | [查看](cards/${date}.md) |\n`;
  fs.writeFileSync(readmePath, readme, 'utf8');
}

fs.unlinkSync(poolFile);

console.log(`已推送：${date} · ${meta.domain} · ${meta.term}`);
console.log(`卡片池剩余：${poolFiles.length - 1} 张`);
