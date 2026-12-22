#!/usr/bin/env node
// 把一张知识卡片通过 PushPlus 以可视化 HTML 推送到微信（服务号）。
// 用法：node tools/wechat-push.mjs --card knowledge/cards/2026-12-22.md [--title ...] [--dry-run] [--html-out preview.html]
// token 读取顺序：环境变量 PUSHPLUS_TOKEN → .local/pushplus-token

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);

function argValue(name, fallback = '') {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function inlineMd(text) {
  let s = escapeHtml(text.trim());
  s = s.replace(/`([^`]+)`/g, '<code style="font-size:13px;background-color:#f1f5f9;color:#475569;padding:1px 4px;border-radius:4px;">$1</code>');
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong style="font-weight:700;">$1</strong>');
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" style="color:#6d28d9;text-decoration:underline;">$1</a>');
  return s.replace(/\n/g, '<br>');
}

function isMiniHeading(line) {
  return /^\*\*[^*]+\*\*[：:]?$/.test(line);
}

function renderRichLines(lines, pStyle, listStyle = pStyle) {
  const out = [];
  let paragraph = [];
  let list = null;

  const flushParagraph = () => {
    if (!paragraph.length) return;
    const text = paragraph.join('\n').trim();
    if (text) out.push(`<p style="${pStyle}">${inlineMd(text)}</p>`);
    paragraph = [];
  };
  const flushList = () => {
    if (!list) return;
    const tag = list.type === 'ol' ? 'ol' : 'ul';
    out.push(`<${tag} style="${listStyle}">${list.items.map((item) => `<li style="margin:0 0 6px;">${inlineMd(item)}</li>`).join('')}</${tag}>`);
    list = null;
  };

  for (const raw of lines) {
    const t = raw.trim();
    if (!t) {
      flushParagraph();
      flushList();
      continue;
    }
    if (isMiniHeading(t)) {
      flushParagraph();
      flushList();
      const heading = t.replace(/^\*\*|\*\*$/g, '').replace(/[：:]$/, '');
      out.push(`<div style="font-size:14px;font-weight:700;color:#6d28d9;margin:2px 0 8px;">${inlineMd(heading)}</div>`);
      continue;
    }
    const bullet = t.match(/^[-*]\s+(.+)$/);
    const numbered = t.match(/^\d+[.)]\s+(.+)$/);
    if (bullet || numbered) {
      flushParagraph();
      const type = numbered ? 'ol' : 'ul';
      if (!list || list.type !== type) {
        flushList();
        list = { type, items: [] };
      }
      list.items.push((bullet || numbered)[1].trim());
      continue;
    }
    flushList();
    paragraph.push(t);
  }
  flushParagraph();
  flushList();
  return out.join('');
}

function parseCard(markdown) {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const result = { date: '', domain: '', term: '', sections: {}, bodyLines: [] };

  for (const line of lines) {
    const t = line.trim();
    if (!t) {
      result.bodyLines.push('');
      continue;
    }

    const titleMatch = t.match(/^\*\*知识卡片\s*[·•]\s*(\d{4}-\d{2}-\d{2})\*\*$/);
    if (titleMatch) {
      result.date = titleMatch[1];
      continue;
    }
    const altTitle = t.match(/^#?\s*知识卡片\s*[·•]\s*(\d{4}-\d{2}-\d{2})/);
    if (altTitle) {
      result.date = altTitle[1];
      continue;
    }

    const bothMeta = t.match(/^\*\*领域[：:]\*\*\s*(.*?)\s*[·•]\s*\*\*名词[：:]\*\*\s*(.+)$/);
    if (bothMeta) {
      result.domain = bothMeta[1].trim();
      result.term = bothMeta[2].trim();
      continue;
    }
    if (!result.domain) {
      const domainMatch = t.match(/^\*\*领域[：:]\*\*\s*(.+)$/);
      if (domainMatch) {
        result.domain = domainMatch[1].trim();
        continue;
      }
    }
    if (!result.term) {
      const termMatch = t.match(/^\*\*名词[：:]\*\*\s*(.+)$/);
      if (termMatch) {
        result.term = termMatch[1].trim();
        continue;
      }
    }

    result.bodyLines.push(line);
  }

  let current = null;
  for (const line of result.bodyLines) {
    const t = line.trim();
    const h1 = t.match(/^\*\*(名词解释|知识简答|一句话记住)[：:]?\*\*$/);
    const h2 = t.match(/^##\s*(名词解释|知识简答|一句话记住)\s*$/);
    const heading = (h1 || h2 || [])[1];
    if (heading) {
      current = heading;
      if (!result.sections[current]) result.sections[current] = [];
      continue;
    }
    if (current) result.sections[current].push(line);
  }

  return result;
}

function qaBadgeAndRow(label, num, text) {
  const isQ = label === 'Q';
  const badge = `${label}${num || ''}`;
  const bg = isQ ? '#ede9fe' : '#e0f2fe';
  const fg = isQ ? '#6d28d9' : '#0369a1';
  const color = isQ ? '#312e81' : '#475569';
  const weight = isQ ? '700' : '400';
  const fontSize = isQ ? '15px' : '14px';
  return `<table cellpadding="0" cellspacing="0" style="width:100%;margin:0 0 12px;"><tr><td style="width:38px;vertical-align:top;padding-top:1px;"><span style="display:inline-block;height:22px;line-height:22px;text-align:center;border-radius:11px;background-color:${bg};color:${fg};font-weight:700;font-size:11px;padding:0 7px;">${badge}</span></td><td style="font-size:${fontSize};line-height:1.75;color:${color};font-weight:${weight};">${inlineMd(text)}</td></tr></table>`;
}

function renderQaSection(lines) {
  const text = lines.join('\n').trim();
  if (!text) return '';
  const parts = text
    .split(/(?=^\s*\*\*[QA]\s*\d*\s*[：:]\*\*)/m)
    .map((part) => part.trim())
    .filter(Boolean);
  const items = [];
  for (const part of parts) {
    const m = part.match(/^\*\*([QA])\s*(\d*)\s*[：:]\*\*\s*([\s\S]*)$/);
    if (m) items.push({ type: m[1], num: m[2], text: m[3].trim() });
  }
  if (!items.length) {
    return renderRichLines(lines, 'margin:0 0 12px;font-size:15px;line-height:1.8;color:#334155;', 'margin:0 0 12px;padding-left:20px;font-size:15px;line-height:1.8;color:#334155;');
  }
  let out = '';
  for (let i = 0; i < items.length; ) {
    const item = items[i];
    if (item.type === 'Q') {
      const answer = items[i + 1] && items[i + 1].type === 'A' ? items[i + 1] : null;
      out += qaBadgeAndRow('Q', item.num, item.text);
      if (answer) {
        out += qaBadgeAndRow('A', answer.num, answer.text);
        i += 2;
      } else {
        i += 1;
      }
    } else {
      out += qaBadgeAndRow('A', item.num, item.text);
      i += 1;
    }
  }
  return out;
}

function sectionHeading(text, color) {
  return `<div style="font-size:15px;font-weight:700;color:${color};margin:0 0 10px;padding-left:10px;border-left:4px solid ${color};line-height:1.3;">${text}</div>`;
}

function buildCardFragment(parsed) {
  const { date, domain, term, sections, bodyLines } = parsed;

  const headerMeta = [date, domain].filter(Boolean).map(escapeHtml).join(' · ');
  const header = `<div style="background-color:#5b21b6;background-image:linear-gradient(135deg,#4c1d95 0%,#7c3aed 55%,#c026d3 100%);padding:24px 22px 22px;color:#ffffff;">
    <div style="font-size:11px;letter-spacing:2px;opacity:0.82;">每日知识卡片 · DAILY KNOWLEDGE</div>
    ${headerMeta ? `<div style="font-size:12px;opacity:0.85;margin-top:8px;">${headerMeta}</div>` : ''}
    <div style="font-size:23px;font-weight:700;line-height:1.4;margin-top:6px;">${escapeHtml(term || '知识卡片')}</div>
  </div>`;

  const pieces = [];

  const explain = (sections['名词解释'] || []).join('\n').trim();
  if (explain) {
    pieces.push(`<div style="margin:0 0 20px;">${sectionHeading('名词解释', '#6d28d9')}<div style="background-color:#faf9ff;border:1px solid #ede9fe;border-radius:14px;padding:14px 16px 4px;">${renderRichLines(sections['名词解释'], 'margin:0 0 10px;font-size:15px;line-height:1.8;color:#334155;', 'margin:0 0 12px;padding-left:20px;font-size:15px;line-height:1.8;color:#334155;')}</div></div>`);
  }

  const qa = (sections['知识简答'] || []).join('\n').trim();
  if (qa) {
    pieces.push(`<div style="margin:0 0 20px;">${sectionHeading('知识简答', '#0891b2')}<div style="background-color:#f8fdff;border:1px solid #dbeafe;border-radius:14px;padding:14px 16px 2px;">${renderQaSection(sections['知识简答'])}</div></div>`);
  }

  const takeaway = (sections['一句话记住'] || []).join('\n').trim();
  if (takeaway) {
    pieces.push(`<div style="margin:0 0 20px;">${sectionHeading('一句话记住', '#b45309')}<div style="background-color:#fffbeb;border-left:4px solid #f59e0b;border-radius:12px;padding:14px 16px 4px;">${renderRichLines(sections['一句话记住'], 'margin:0 0 10px;font-size:14px;line-height:1.8;color:#78350f;', 'margin:0 0 12px;padding-left:20px;font-size:14px;line-height:1.8;color:#78350f;')}</div></div>`);
  }

  if (!pieces.length) {
    const fallback = renderRichLines(bodyLines, 'margin:0 0 12px;font-size:15px;line-height:1.8;color:#334155;', 'margin:0 0 12px;padding-left:20px;font-size:15px;line-height:1.8;color:#334155;');
    pieces.push(`<div style="margin:0 0 12px;">${fallback || '<p style="margin:0;font-size:15px;line-height:1.8;color:#334155;">（卡片内容为空）</p>'}</div>`);
  }

  const footer = `<div style="padding:0 18px 20px;text-align:center;color:#a7a3c2;font-size:11px;line-height:1.7;">每天 08:30 · 用 1 分钟认识一个概念</div>`;

  return `<div style="margin:0;padding:16px 12px;background-color:#f1edff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Hiragino Sans GB','Microsoft YaHei',sans-serif;">
    <div style="max-width:600px;margin:0 auto;background-color:#ffffff;border-radius:18px;overflow:hidden;box-shadow:0 6px 24px rgba(76,29,149,0.12);">
      ${header}
      <div style="padding:20px 18px 4px;background-color:#ffffff;">${pieces.join('')}</div>
      ${footer}
    </div>
  </div>`;
}

function buildStandaloneHtml(fragment, title) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;background-color:#f1edff;">
${fragment}
</body>
</html>`;
}

const cardArg = argValue('--card');
if (!cardArg) {
  console.error('用法：node tools/wechat-push.mjs --card knowledge/cards/YYYY-MM-DD.md [--title ...] [--dry-run] [--html-out preview.html]');
  process.exit(1);
}

const cardPath = path.isAbsolute(cardArg) ? cardArg : path.join(ROOT, cardArg);
if (!fs.existsSync(cardPath)) {
  console.error(`找不到知识卡片：${cardPath}`);
  process.exit(1);
}

const markdown = fs.readFileSync(cardPath, 'utf8').trim();
if (!markdown) {
  console.error('卡片内容为空');
  process.exit(1);
}

const parsed = parseCard(markdown);
const base = path.basename(cardPath, path.extname(cardPath));
let title = argValue('--title');
if (!title) {
  title = parsed.date
    ? `知识卡片 · ${parsed.date}${parsed.term ? ` · ${parsed.term}` : ''}`
    : `知识卡片 · ${base}`;
}

const html = buildCardFragment(parsed);
const htmlOut = argValue('--html-out');
if (htmlOut) {
  const outPath = path.isAbsolute(htmlOut) ? htmlOut : path.join(ROOT, htmlOut);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, buildStandaloneHtml(html, title), 'utf8');
  console.log(`HTML 预览已写入：${outPath}`);
}

const dryRun = args.includes('--dry-run');
const tokenPath = path.join(ROOT, '.local', 'pushplus-token');
let token = (process.env.PUSHPLUS_TOKEN || '').trim();
if (!token && fs.existsSync(tokenPath)) token = fs.readFileSync(tokenPath, 'utf8').trim();

if (dryRun) {
  console.log(JSON.stringify({
    title,
    template: 'html',
    channel: 'wechat',
    htmlLength: html.length,
    tokenConfigured: !!token,
    htmlOut: htmlOut || null,
  }, null, 2));
  process.exit(0);
}

if (!token) {
  console.error('未配置 PushPlus token：请把 token 保存到 .local/pushplus-token（或设置环境变量 PUSHPLUS_TOKEN）。');
  process.exit(2);
}

let resp;
try {
  resp = await fetch('https://www.pushplus.plus/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, title, content: html, template: 'html', channel: 'wechat' }),
    signal: AbortSignal.timeout(20000),
  });
} catch (err) {
  console.error(`PushPlus 请求失败：${err.message}`);
  process.exit(1);
}

const text = await resp.text();
let data = null;
try { data = JSON.parse(text); } catch { /* ignore non-JSON */ }
if (!resp.ok || !data || Number(data.code) !== 200) {
  console.error(`PushPlus 推送失败：HTTP ${resp.status} ${data ? JSON.stringify(data) : text.slice(0, 300)}`);
  process.exit(1);
}

console.log(`已推送到微信：${title}（流水号 ${data.data ?? '-'}）`);
