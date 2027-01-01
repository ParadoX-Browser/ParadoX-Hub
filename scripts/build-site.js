'use strict';
/* registry/ のエントリを検証し、published のものだけから
   site/index.html と site/registry.json を生成する。
   あわせて changelog.json から site/changelog.html
   （アップデート履歴）を生成する。履歴の追記手順は
   README.md の「アップデート履歴の書き方」を参照。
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
  ['derivatives', 'derivative', '派生ブラウザ（血統ツリー）'],
  ['extensions', 'extension', '拡張機能'],
  ['widgets', 'widget', 'ウィジェット'],
  ['languages', 'language', '言語ファイル'],
  ['themes', 'theme', 'テーマ・ユーザーCSS'],
  ['sync-servers', 'sync-server', '同期サーバー']
];
const REQUIRED = ['id', 'category', 'name', 'author', 'description', 'tier', 'status'];
const TIERS = ['verified', 'community'];
const STATUSES = ['published', 'pending-approval', 'unlisted'];
const ID_RE = /^[a-z0-9][a-z0-9-]*$/;
const SHA256_RE = /^[0-9a-f]{64}$/;
/* ウィジェットは本体組み込みの型＋宣言的な設定だけを受け付ける。
   任意コードの実行は拡張機能の担当で、ウィジェット定義には
   コードを含められない（安全側に倒す）。 */
const WIDGET_TYPES = ['clock', 'calendar', 'memo', 'todo', 'stopwatch',
  'timer', 'calculator', 'links', 'search'];
const WIDGET_SIZES = ['1x1', '2x1', '1x2', '2x2'];
const PLATFORMS = ['windows', 'linux', 'macos', 'android', 'ios'];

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
    /* Lineage: a derivative's parent must be another derivative
       entry (the root, ParadoX itself, has parent: null). */
    if (e.category === 'derivative' && e.parent != null) {
      const parent = entries.find((x) => x.id === e.parent);
      if (!parent || parent.category !== 'derivative') {
        errors.push(at + ': parent が派生ブラウザのエントリを指していません: ' + e.parent);
      } else if (parent.id === e.id) {
        errors.push(at + ': parent が自分自身を指しています');
      }
    }
    if (e.category === 'sync-server' && e.status === 'published') {
      let url = null;
      try {
        url = new URL(String(e.homepage || ''));
      } catch (_err) {
        /* reported below */
      }
      if (!url || url.protocol !== 'https:') {
        errors.push(at + ': published な同期サーバーは https の homepage が必須です');
      }
    }
    if (e.permissions != null &&
        (!Array.isArray(e.permissions) ||
         e.permissions.some((p) => typeof p !== 'string'))) {
      errors.push(at + ': permissions は文字列の配列にしてください');
    }
    if (e.sha256 != null && !SHA256_RE.test(String(e.sha256))) {
      errors.push(at + ': sha256 の形式が不正です');
    }
    if (e.platforms != null &&
        (!Array.isArray(e.platforms) ||
         e.platforms.some((p) => !PLATFORMS.includes(p)))) {
      errors.push(at + ': platforms が不正です');
    }
    /* 対応OSは投稿者が決める。拡張／ウィジェットは必須で、
       本体は自分のOSを含まないものを未対応として扱う。 */
    if ((e.category === 'extension' || e.category === 'widget') &&
        (!Array.isArray(e.platforms) || e.platforms.length === 0)) {
      errors.push(at + ': 拡張／ウィジェットは対応OS（platforms）が必須です');
    }
    /* 監査状態は全エントリ必須。未監査は本体がダウンロード時に
       警告を出す。 */
    if (e.audit !== 'verified' && e.audit !== 'unverified') {
      errors.push(at + ': audit は verified / unverified のどちらかが必要です');
    }
    if (e.auditAt != null && !/^\d{4}-\d{2}-\d{2}$/.test(String(e.auditAt))) {
      errors.push(at + ': auditAt は YYYY-MM-DD で書いてください');
    }
    if (e.category === 'widget') {
      if (!WIDGET_TYPES.includes(e.widgetType)) {
        errors.push(at + ': widgetType が不正です: ' + e.widgetType);
      }
      if (!Array.isArray(e.sizes) || e.sizes.length === 0 ||
          e.sizes.some((s) => !WIDGET_SIZES.includes(s))) {
        errors.push(at + ': sizes は 1x1/2x1/1x2/2x2 の配列にしてください');
      }
      if (e.defaultSize != null &&
          (!WIDGET_SIZES.includes(e.defaultSize) ||
           (Array.isArray(e.sizes) && !e.sizes.includes(e.defaultSize)))) {
        errors.push(at + ': defaultSize は sizes の中から選んでください');
      }
      if (!Array.isArray(e.platforms) || e.platforms.length === 0) {
        errors.push(at + ': ウィジェットは platforms が必須です');
      }
      /* 宣言的な定義のみ。コード実行や外部通信を要するものは
         拡張機能として投稿してもらう。 */
      if (e.network != null && e.network !== 'none') {
        errors.push(at + ': ウィジェットの network は none のみです' +
          '（外部通信が要るものは拡張機能で投稿してください）');
      }
    }
    /* Published extensions/widgets are installed by the browser
       itself, so the download must be https and pinned by
       SHA-256. A file hosted in this repo (files/) is also
       checked against the recorded digest, so a stale hash
       cannot ship. */
    if ((e.category === 'extension' || e.category === 'widget') &&
        e.status === 'published') {
      if (!e.version) errors.push(at + ': version がありません');
      let url = null;
      try {
        url = new URL(String(e.download || ''));
      } catch (_err) {
        /* reported below */
      }
      if (!url || url.protocol !== 'https:') {
        errors.push(at + ': published な拡張／ウィジェットは https の download が必須です');
      }
      if (!SHA256_RE.test(String(e.sha256 || ''))) {
        errors.push(at + ': published な拡張／ウィジェットは sha256 が必須です');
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

/* アップデート履歴: changelog.json の entries を検証する。
   公開済みの版だけを書くこと（未公開版を載せない）。
   文言は敬語で、個人情報を入れない。 */
const CHANGELOG_LISTS = [
  ['added', '追加'],
  ['changed', '変更'],
  ['fixed', '修正'],
  ['limitations', '既知の制限・未検証'],
  ['notes', 'ご注意']
];
function loadChangelog(baseRoot) {
  const file = path.join(baseRoot, 'changelog.json');
  if (!fs.existsSync(file)) return { entries: [], errors: [] };
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    return { entries: [], errors: ['changelog.json: JSONとして読めません: ' + err.message] };
  }
  const errors = [];
  const entries = Array.isArray(data.entries) ? data.entries : null;
  if (!entries) {
    return { entries: [], errors: ['changelog.json: entries の配列がありません'] };
  }
  entries.forEach((e, i) => {
    const at = 'changelog.json entries[' + i + ']';
    for (const key of ['version', 'date', 'title']) {
      if (typeof e[key] !== 'string' || !e[key].trim()) {
        errors.push(at + ': 必須フィールド ' + key + ' がありません');
      }
    }
    if (e.date && !/^\d{4}-\d{2}-\d{2}$/.test(e.date)) {
      errors.push(at + ': date は YYYY-MM-DD で書いてください: ' + e.date);
    }
    if (!Array.isArray(e.platforms) || e.platforms.length === 0 ||
        e.platforms.some((p) => typeof p !== 'string' || !p.trim())) {
      errors.push(at + ': platforms は文字列の配列にしてください');
    }
    if (e.releaseUrl != null && e.releaseUrl !== '') {
      let url = null;
      try { url = new URL(String(e.releaseUrl)); } catch (_err) { /* below */ }
      if (!url || url.protocol !== 'https:') {
        errors.push(at + ': releaseUrl は https にしてください');
      }
    }
    let items = 0;
    for (const [key] of CHANGELOG_LISTS) {
      if (e[key] == null) continue;
      if (!Array.isArray(e[key]) ||
          e[key].some((s) => typeof s !== 'string' || !s.trim())) {
        errors.push(at + ': ' + key + ' は文字列の配列にしてください');
      } else {
        items += e[key].length;
      }
    }
    if (items === 0) {
      errors.push(at + ': 何が変わったかを added/changed/fixed 等に書いてください');
    }
  });
  return { entries, errors };
}

function changelogArticle(e) {
  const meta = esc(e.date) + ' / ' + esc((e.platforms || []).join('・'));
  const title = e.releaseUrl
    ? '<a href="' + esc(e.releaseUrl) + '">' + esc(e.version) + '</a>'
    : esc(e.version);
  let body = '';
  for (const [key, label] of CHANGELOG_LISTS) {
    const list = e[key] || [];
    if (!list.length) continue;
    body += '<h4>' + label + '</h4>\n<ul>\n' +
      list.map((s) => '<li>' + esc(s) + '</li>').join('\n') + '\n</ul>\n';
  }
  return '<article class="release"><h3>' + title + '</h3>\n' +
    '<p class="meta">' + meta + '</p>\n<p>' + esc(e.title) + '</p>\n' +
    body + '</article>';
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
  const changelog = loadChangelog(baseRoot);
  const errors = validateEntries(entries, baseRoot).concat(changelog.errors);
  if (errors.length) return { errors };
  /* 履歴は新しい版を上に表示する（データは古い順に追記する）。 */
  const history = [...changelog.entries].reverse();
  const published = publishedEntries(entries);

  const card = (e) => {
    const badge = e.tier === 'verified' ? '審査済み' : 'リンクのみ・自己責任';
    const auditBadge = e.audit === 'verified' ? '監査済み' : '未監査';
    const link = e.download || e.homepage || e.source || '';
    const title = link
      ? '<a href="' + esc(link) + '">' + esc(e.name) + '</a>'
      : esc(e.name);
    const version = e.version ? ' v' + esc(e.version) : '';
    const perms = e.permissions && e.permissions.length
      ? '<p>権限: ' + esc(e.permissions.join(', ')) + '</p>' : '';
    const capacity = e.capacity
      ? '<p>容量: ' + esc(e.capacity) + '</p>' : '';
    const registration = e.registration
      ? '<p>登録: ' + esc(e.registration) + '</p>' : '';
    const widgetMeta = e.category === 'widget'
      ? '<p>種類: ' + esc(e.widgetType) +
        ' / サイズ: ' + esc((e.sizes || []).join('・')) +
        (e.defaultSize ? '（既定 ' + esc(e.defaultSize) + '）' : '') +
        ' / 対応: ' + esc((e.platforms || []).join('・')) + '</p>' : '';
    const source = e.source && e.source !== link
      ? '<p><a href="' + esc(e.source) + '">ソース</a></p>' : '';
    return '<article><h3>' + title + version + '</h3><p>' +
      esc(e.description) + '</p><p>作者: ' + esc(e.author) +
      ' / ' + badge + ' / ' + auditBadge +
      (e.platforms && e.platforms.length
        ? ' / 対応OS: ' + esc(e.platforms.join('・')) : '') +
      '</p>' + widgetMeta + perms + capacity +
      registration + source + '</article>';
  };
  /* Lineage tree: derivatives nest under their parent entry.
     Roots are entries with no parent (or a parent that is not
     published); children follow registry order. */
  const lineage = (list) => {
    const byId = new Map(list.map((e) => [e.id, e]));
    const children = new Map();
    const roots = [];
    for (const e of list) {
      if (e.parent && byId.has(e.parent)) {
        if (!children.has(e.parent)) children.set(e.parent, []);
        children.get(e.parent).push(e);
      } else {
        roots.push(e);
      }
    }
    const render = (e, seen) => {
      if (seen.has(e.id)) return '';
      seen.add(e.id);
      const kids = (children.get(e.id) || [])
        .map((k) => render(k, seen)).join('\n');
      return '<li>' + card(e) +
        (kids ? '\n<ul>\n' + kids + '\n</ul>' : '') + '</li>';
    };
    return '<ul class="lineage">\n' +
      roots.map((e) => render(e, new Set())).join('\n') + '\n</ul>';
  };
  let sections = '';
  for (const [, category, label] of cats) {
    const list = published.filter((e) => e.category === category);
    /* ウィジェット置き場は、掲載が空でも投稿口として見せる。 */
    if (list.length === 0 && category !== 'widget') continue;
    let body;
    if (category === 'derivative') {
      body = '<p>ParadoXから派生したブラウザの系譜です。' +
        '派生ブラウザは自分の名前とロゴを使い、' +
        '「ParadoXベース」であることを明記しています。</p>\n' +
        lineage(list);
    } else if (category === 'widget') {
      body = '<p>ホーム画面のタイルとして置けるウィジェットの置き場です。' +
        '定義は本体組み込みの種類（時計・カレンダー・メモ・今日の予定・' +
        'ストップウォッチ・タイマー・計算機・リンク集・検索ボックス）と' +
        '宣言的な設定だけで構成され、任意のコードは実行されません。' +
        '外部通信が要るものは拡張機能として投稿してください。' +
        'ご自身のウィジェットを掲載したい場合は、' +
        '<a href="https://github.com/ParadoX-Browser/ParadoX-Hub/issues/new?template=submit-widget.yml">' +
        '投稿フォーム</a>からお知らせください。審査を経て掲載します。</p>\n' +
        (list.length ? list.map(card).join('\n')
          : '<p>まだ掲載がありません。最初の投稿をお待ちしています。</p>');
    } else if (category === 'sync-server') {
      body = '<p>同期サーバーは第三者も作ることができます。' +
        '同期データは端末側で暗号化してから送るため、' +
        'サーバーの運営者が中身を読むことはできません。' +
        'ご自身のサーバーをこのリストへ追加したい場合は、' +
        '<a href="https://github.com/ParadoX-Browser/ParadoX-Hub/issues/new?template=submit-sync-server.yml">' +
        '投稿フォーム</a>からお知らせください。審査を経て掲載します。</p>\n' +
        list.map(card).join('\n');
    } else {
      body = list.map(card).join('\n');
    }
    sections += '<section><h2>' + label + '（' + list.length +
      '）</h2>\n' + body + '</section>\n';
  }
  const html = '<!DOCTYPE html>\n<html lang="ja"><head><meta charset="utf-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    '<title>ParadoX Hub</title>' +
    '<meta name="description" content="ParadoX の派生ブラウザ、拡張機能、ウィジェット、言語ファイル、テーマ、同期サーバーが集まる場所です。">' +
    '<style>.lineage,.lineage ul{list-style:none;padding-left:1.2em}' +
    '.lineage{padding-left:0}.lineage li{border-left:2px solid #8b7fd4;' +
    'padding-left:1em;margin:.4em 0}</style>' +
    '</head><body>\n<h1>ParadoX Hub</h1>\n' +
    '<p>派生ブラウザ、拡張機能、ウィジェット、言語ファイル、テーマ、同期サーバーが集まる場所です。' +
    '拡張機能は ParadoX の「…」→「拡張機能」から入れられます。</p>\n' +
    '<p><a href="changelog.html">アップデート履歴（何が変わったか）</a>／' +
    '<a href="https://paradox-browser.github.io/ParadoX/">ダウンロードページ</a></p>\n' +
    (history.length
      ? '<section><h2>アップデート履歴</h2>\n' +
        '<p>最新の更新です。過去の版も含めた一覧は' +
        '<a href="changelog.html">アップデート履歴ページ</a>にあります。</p>\n' +
        changelogArticle(history[0]) + '</section>\n'
      : '') +
    sections + '</body></html>\n';
  const changelogHtml = '<!DOCTYPE html>\n<html lang="ja"><head><meta charset="utf-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    '<title>アップデート履歴 | ParadoX Hub</title>' +
    '<meta name="description" content="ParadoX の各バージョンで何が変わったか（追加・変更・修正・既知の制限）の一覧です。">' +
    '<style>.release{border-left:2px solid #8b7fd4;padding-left:1em;margin:1.2em 0}' +
    '.meta{color:#666}</style>' +
    '</head><body>\n<h1>アップデート履歴</h1>\n' +
    '<p>ParadoX の各バージョンで何が変わったかを、追加・変更・修正・既知の制限に分けて書いています。' +
    'バージョン名の先頭の文字はプラットフォームを表します（A=Android、L=Linux、I=iOS、W=Windows）。</p>\n' +
    '<p><a href="./">ParadoX Hub トップへ戻る</a>／' +
    '<a href="https://paradox-browser.github.io/ParadoX/">ダウンロードページ</a></p>\n' +
    history.map(changelogArticle).join('\n') +
    '\n<p>本ソフトウェアはAIを使用して開発しています。個人開発のため、セキュリティ更新が遅れる可能性があります。</p>\n' +
    '</body></html>\n';
  const registry = {
    generatedAt: (now || new Date()).toISOString(),
    entries: published
  };
  const siteDir = path.join(baseRoot, 'site');
  fs.mkdirSync(siteDir, { recursive: true });
  fs.writeFileSync(path.join(siteDir, 'index.html'), html);
  fs.writeFileSync(path.join(siteDir, 'changelog.html'), changelogHtml);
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
  console.log('site/index.html + site/changelog.html + site/registry.json generated (' +
    result.count + ' published entries)');
}

module.exports = { loadEntries, validateEntries, publishedEntries, loadChangelog, build };
