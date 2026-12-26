'use strict';
/* registry/ のエントリを検証し、published のものだけから
   site/index.html と site/registry.json を生成する。
   registry.json は ParadoX 本体が取得する機械可読の一覧
   （拡張機能ダイアログの Hub 一覧）。pending-approval /
   unlisted はどちらにも載せない。
   検証に失敗したら何も生成せず終了コード1で落ちる
   （PR の CI でも同じ検証が走る）。 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const cats = [
  ['derivatives', 'derivative', '派生ブラウザ'],
  ['extensions', 'extension', '拡張機能'],
  ['languages', 'language', '言語ファイル'],
  ['themes', 'theme', 'テーマ・ユーザーCSS']
];
const REQUIRED = ['id', 'category', 'name', 'author', 'description', 'tier', 'status'];
const TIERS = ['verified', 'community'];
const STATUSES = ['published', 'pending-approval', 'unlisted'];
const ID_RE = /^[a-z0-9][a-z0-9-]*$/;
const SHA256_RE = /^[0-9a-f]{64}$/;

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);

function loadEntries(baseRoot) {
  const entries = [];
  for (const [dir, category] of cats) {
    const dirPath = path.join(baseRoot, 'registry', dir);
    if (!fs.existsSync(dirPath)) continue;
    for (const f of fs.readdirSync(dirPath).filter((x) => x.endsWith('.json')).sort()) {
      const file = 'registry/' + dir + '/' + f;
      let entry;
      try {
        entry = JSON.parse(fs.readFileSync(path.join(dirPath, f), 'utf8'));
      } catch (err) {
        entries.push({ _file: file, _category: category, _parseError: err.message });
        continue;
      }
      entries.push({ ...entry, _file: file, _category: category });
    }
  }
  return entries;
}

function validateEntries(entries, baseRoot) {
  const errors = [];
  const seen = new Map();
  for (const e of entries) {
    const at = e._file || '(unknown)';
    if (e._parseError) {
      errors.push(at + ': JSONとして読めません: ' + e._parseError);
      continue;
    }
    for (const key of REQUIRED) {
      if (typeof e[key] !== 'string' || !e[key].trim()) {
        errors.push(at + ': 必須フィールド ' + key + ' がありません');
      }
    }
    if (e.id && !ID_RE.test(e.id)) {
      errors.push(at + ': id の形式が不正です: ' + e.id);
    }
    if (e.id) {
      if (seen.has(e.id)) {
        errors.push(at + ': id が重複しています: ' + e.id + '（' + seen.get(e.id) + '）');
      } else {
        seen.set(e.id, at);
      }
    }
    if (e.category && e.category !== e._category) {
      errors.push(at + ': category が置き場所と合いません: ' + e.category);
    }
    if (e.tier && !TIERS.includes(e.tier)) {
      errors.push(at + ': tier が不正です: ' + e.tier);
    }
    if (e.status && !STATUSES.includes(e.status)) {
      errors.push(at + ': status が不正です: ' + e.status);
    }
    if (e.permissions != null &&
        (!Array.isArray(e.permissions) ||
         e.permissions.some((p) => typeof p !== 'string'))) {
      errors.push(at + ': permissions は文字列の配列にしてください');
    }
    if (e.sha256 != null && !SHA256_RE.test(String(e.sha256))) {
      errors.push(at + ': sha256 の形式が不正です');
    }
    /* Published extensions are installed by the browser itself,
       so the download must be https and pinned by SHA-256.
       A zip hosted in this repo (files/) is also checked
       against the recorded digest, so a stale hash cannot ship. */
    if (e.category === 'extension' && e.status === 'published') {
      if (!e.version) errors.push(at + ': version がありません');
      let url = null;
      try {
        url = new URL(String(e.download || ''));
      } catch (_err) {
        /* reported below */
      }
      if (!url || url.protocol !== 'https:') {
        errors.push(at + ': published な拡張は https の download が必須です');
      }
      if (!SHA256_RE.test(String(e.sha256 || ''))) {
        errors.push(at + ': published な拡張は sha256 が必須です');
      }
      const local = url && /\/files\/([^/]+)$/.exec(url.pathname);
      if (local && SHA256_RE.test(String(e.sha256 || ''))) {
        const filePath = path.join(baseRoot, 'files', decodeURIComponent(local[1]));
        if (!fs.existsSync(filePath)) {
          errors.push(at + ': files/' + local[1] + ' がありません');
        } else {
          const digest = crypto.createHash('sha256')
            .update(fs.readFileSync(filePath)).digest('hex');
          if (digest !== e.sha256) {
            errors.push(at + ': files/' + local[1] + ' の sha256 が記録と合いません');
          }
        }
      }
    }
  }
  return errors;
}

function publishedEntries(entries) {
  return entries
    .filter((e) => e.status === 'published' && !e._parseError)
    .map(({ _file, _category, ...e }) => e)
    .sort((a, b) =>
      a.category.localeCompare(b.category) ||
      a.name.localeCompare(b.name, 'ja'));
}

function build(baseRoot, now) {
  const entries = loadEntries(baseRoot);
  const errors = validateEntries(entries, baseRoot);
  if (errors.length) return { errors };
  const published = publishedEntries(entries);

  let sections = '';
  for (const [, category, label] of cats) {
    const list = published.filter((e) => e.category === category);
    const cards = list.map((e) => {
      const badge = e.tier === 'verified' ? '審査済み' : 'リンクのみ・自己責任';
      const link = e.download || e.homepage || e.source || '';
      const title = link
        ? '<a href="' + esc(link) + '">' + esc(e.name) + '</a>'
        : esc(e.name);
      const version = e.version ? ' v' + esc(e.version) : '';
      const perms = e.permissions && e.permissions.length
        ? '<p>権限: ' + esc(e.permissions.join(', ')) + '</p>' : '';
      return '<article><h3>' + title + version + '</h3><p>' +
        esc(e.description) + '</p><p>作者: ' + esc(e.author) +
        ' / ' + badge + '</p>' + perms + '</article>';
    }).join('\n');
    sections += '<section><h2>' + label + '（' + list.length +
      '）</h2>\n' + cards + '</section>\n';
  }
  const html = '<!DOCTYPE html>\n<html lang="ja"><head><meta charset="utf-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    '<title>ParadoX Hub</title></head><body>\n<h1>ParadoX Hub</h1>\n' +
    '<p>派生ブラウザ、拡張機能、言語ファイル、テーマが集まる溜まり場。' +
    '拡張機能は ParadoX の「…」→「拡張機能」から入れられます。</p>\n' +
    sections + '</body></html>\n';
  const registry = {
    generatedAt: (now || new Date()).toISOString(),
    entries: published
  };
  const siteDir = path.join(baseRoot, 'site');
  fs.mkdirSync(siteDir, { recursive: true });
  fs.writeFileSync(path.join(siteDir, 'index.html'), html);
  fs.writeFileSync(
    path.join(siteDir, 'registry.json'),
    JSON.stringify(registry, null, 2) + '\n'
  );
  return { errors: [], count: published.length };
}

if (require.main === module) {
  const result = build(root);
  if (result.errors.length) {
    for (const e of result.errors) console.error('error: ' + e);
    process.exit(1);
  }
  console.log('site/index.html + site/registry.json generated (' +
    result.count + ' published entries)');
}

module.exports = { loadEntries, validateEntries, publishedEntries, build };
