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
    /* summary はカードに出す短い概要、icon はカードの写真／
       アイコン（https URL）。どちらも任意で、summary が無ければ
       本体・サイトとも description を概要として使う。
       Hub リポジトリ内 files/ を指す raw URL は実ファイルの
       存在も照合する（リンク切れのまま掲載しない）。 */
    const checkImageUrl = (value, field) => {
      let url = null;
      try { url = new URL(String(value)); } catch (_err) { /* below */ }
      if (!url || url.protocol !== 'https:') {
        errors.push(at + ': ' + field + ' は https の URL にしてください');
        return;
      }
      if (url.hostname === 'raw.githubusercontent.com') {
        const m = /^\/ParadoX-Browser\/ParadoX-Hub\/[^/]+\/(files\/.+)$/
          .exec(url.pathname);
        if (m) {
          const rel = decodeURIComponent(m[1]);
          if (!fs.existsSync(path.join(baseRoot, rel))) {
            errors.push(at + ': ' + field + ' の ' + rel + ' がありません');
          }
        }
      }
    };
    if (e.summary != null &&
        (typeof e.summary !== 'string' || !e.summary.trim() ||
         e.summary.length > 200)) {
      errors.push(at + ': summary は200文字以内の文字列にしてください');
    }
    if (e.icon != null) checkImageUrl(e.icon, 'icon');
    if (e.screenshots != null) {
      if (!Array.isArray(e.screenshots)) {
        errors.push(at + ': screenshots は https URL の配列にしてください');
      } else {
        e.screenshots.forEach((shot) => checkImageUrl(shot, 'screenshots'));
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

  /* カード表示: 表面には写真（icon）・名前（大きな文字）・
     概要（summary、無ければ description。小さな文字）だけを出し、
     押すと詳細（説明全文・作者・バージョン・対応OS・監査状態・
     審査区分・権限・通信申告・ライセンス・リンク・
     スクリーンショット）が開きます。写真が無い掲載物は
     名前の頭文字プレースホルダで崩れないようにします。 */
  const card = (e) => {
    const badge = e.tier === 'verified' ? '審査済み' : 'リンクのみ・自己責任';
    const auditBadge = e.audit === 'verified' ? '監査済み' : '未監査';
    const summaryText = (e.summary && e.summary.trim()) || e.description;
    const initial = Array.from(String(e.name || '?').trim())[0] || '?';
    const icon = '<span class="card-icon">' +
      '<span class="card-icon-placeholder" aria-hidden="true">' +
      esc(initial) + '</span>' +
      (e.icon
        ? '<img src="' + esc(e.icon) + '" alt="" loading="lazy" ' +
          'onerror="this.remove()">'
        : '') +
      '</span>';
    const row = (label, value) => value
      ? '<tr><th>' + label + '</th><td>' + value + '</td></tr>' : '';
    const links = [
      e.download ? '<a href="' + esc(e.download) + '">ダウンロード</a>' : '',
      e.homepage ? '<a href="' + esc(e.homepage) + '">公式ページ</a>' : '',
      e.source ? '<a href="' + esc(e.source) + '">ソース</a>' : ''
    ].filter(Boolean).join('／');
    const shots = Array.isArray(e.screenshots) && e.screenshots.length
      ? '<div class="screenshots">' + e.screenshots.map((shot) =>
          '<img src="' + esc(shot) + '" alt="' + esc(e.name) +
          ' のスクリーンショット" loading="lazy">').join('') + '</div>'
      : '';
    const widgetMeta = e.category === 'widget'
      ? row('種類', esc(e.widgetType)) +
        row('サイズ', esc((e.sizes || []).join('・')) +
          (e.defaultSize ? '（既定 ' + esc(e.defaultSize) + '）' : ''))
      : '';
    const detail = '<div class="card-detail">' +
      '<p class="card-description">' + esc(e.description) + '</p>' +
      '<table class="card-meta">' +
      row('作者', esc(e.author)) +
      row('バージョン', e.version ? 'v' + esc(e.version) : '') +
      row('対応OS', e.platforms && e.platforms.length
        ? esc(e.platforms.join('・')) : '') +
      row('監査状態', auditBadge +
        (e.auditAt ? '（' + esc(e.auditAt) + '）' : '') +
        (e.auditNote ? ' ' + esc(e.auditNote) : '')) +
      row('審査区分', badge) +
      widgetMeta +
      row('権限', e.permissions && e.permissions.length
        ? esc(e.permissions.join(', ')) : '') +
      row('通信申告', e.network ? esc(e.network) : '') +
      row('ライセンス', e.license ? esc(e.license) : '') +
      row('対応ParadoX', e.paradoxRange ? esc(e.paradoxRange) : '') +
      row('ベース', e.baseVersion ? esc(e.baseVersion) : '') +
      row('容量', e.capacity ? esc(e.capacity) : '') +
      row('登録', e.registration ? esc(e.registration) : '') +
      row('言語コード', e.code ? esc(e.code) : '') +
      row('文字列数', e.strings != null ? esc(e.strings) : '') +
      row('リンク', links) +
      '</table>' + shots + '</div>';
    const searchText = [e.name, summaryText, e.description, e.author, e.id]
      .join(' ').toLowerCase();
    return '<article class="card" data-search="' + esc(searchText) + '">' +
      '<details><summary class="card-face">' + icon +
      '<span class="card-name">' + esc(e.name) + '</span>' +
      '<span class="card-summary">' + esc(summaryText) + '</span>' +
      '<span class="card-more">詳細を見る</span>' +
      '</summary>' + detail + '</details></article>';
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
        (list.length ? '<div class="cards">' + list.map(card).join('\n') + '</div>'
          : '<p>まだ掲載がありません。最初の投稿をお待ちしています。</p>');
    } else if (category === 'sync-server') {
      body = '<p>同期サーバーは第三者も作ることができます。' +
        '同期データは端末側で暗号化してから送るため、' +
        'サーバーの運営者が中身を読むことはできません。' +
        'ご自身のサーバーをこのリストへ追加したい場合は、' +
        '<a href="https://github.com/ParadoX-Browser/ParadoX-Hub/issues/new?template=submit-sync-server.yml">' +
        '投稿フォーム</a>からお知らせください。審査を経て掲載します。</p>\n' +
        '<div class="cards">' + list.map(card).join('\n') + '</div>';
    } else {
      body = '<div class="cards">' + list.map(card).join('\n') + '</div>';
    }
    sections += '<section class="category" data-category="' + category +
      '"><h2>' + label + '（<span class="sec-count">' + list.length +
      '</span>）</h2>\n' + body + '</section>\n';
  }
  const html = '<!DOCTYPE html>\n<html lang="ja"><head><meta charset="utf-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    '<title>ParadoX Hub</title>' +
    '<meta name="description" content="ParadoX の派生ブラウザ、拡張機能、ウィジェット、言語ファイル、テーマ、同期サーバーが集まる場所です。">' +
    '<style>' +
    'body{font-family:system-ui,sans-serif;line-height:1.6;margin:1.5em auto;' +
    'max-width:72em;padding:0 1em}' +
    'h1{font-size:2rem}h2{font-size:1.5rem;margin-top:1.6em}' +
    '.search{margin:1.2em 0}.search input{font-size:1rem;padding:.5em .8em;' +
    'width:min(32em,100%);box-sizing:border-box;border:1px solid #8b7fd4;' +
    'border-radius:.5em}.search-count{color:#555;font-size:.9rem}' +
    '.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(15em,1fr));' +
    'gap:1em;align-items:start}' +
    '.card{border:1px solid #c9c2e8;border-radius:.8em;overflow:hidden;' +
    'background:#fff}' +
    '.card-face{display:flex;flex-direction:column;gap:.35em;cursor:pointer;' +
    'padding:1em;list-style:none}.card-face::-webkit-details-marker{display:none}' +
    '.card-icon{position:relative;display:block;aspect-ratio:1/1;' +
    'border-radius:.6em;overflow:hidden;background:linear-gradient(135deg,#7b6fd0,#4a7fd4)}' +
    '.card-icon-placeholder{position:absolute;inset:0;display:flex;' +
    'align-items:center;justify-content:center;color:#fff;font-size:4rem;' +
    'font-weight:700}' +
    '.card-icon img{position:absolute;inset:0;width:100%;height:100%;' +
    'object-fit:cover}' +
    '.card-name{font-size:1.4rem;font-weight:700;line-height:1.3}' +
    '.card-summary{font-size:.9rem;color:#444;line-height:1.5}' +
    '.card-more{font-size:.8rem;color:#5a4fb0}' +
    '.card details[open] .card-more{display:none}' +
    '.card-detail{padding:0 1em 1em;border-top:1px solid #e3def5}' +
    '.card-description{font-size:.95rem}' +
    '.card-meta{border-collapse:collapse;font-size:.85rem;color:#333}' +
    '.card-meta th{text-align:left;vertical-align:top;padding:.15em .8em .15em 0;' +
    'white-space:nowrap;color:#555;font-weight:600}' +
    '.card-meta td{padding:.15em 0;word-break:break-word}' +
    '.screenshots{display:flex;flex-wrap:wrap;gap:.5em;margin-top:.6em}' +
    '.screenshots img{max-width:100%;border-radius:.5em}' +
    '.lineage,.lineage ul{list-style:none;padding-left:1.2em}' +
    '.lineage{padding-left:0}.lineage li{border-left:2px solid #8b7fd4;' +
    'padding-left:1em;margin:.4em 0}.lineage .card{max-width:22em}' +
    '[hidden]{display:none!important}' +
    '@media (prefers-color-scheme:dark){body{background:#16141f;color:#eee}' +
    '.card{background:#221f33;border-color:#453f6e}.card-summary{color:#c9c4e0}' +
    '.card-meta{color:#ddd}.card-meta th{color:#aaa}.card-more{color:#b3a8ff}' +
    '.search-count{color:#aaa}.card-detail{border-top-color:#453f6e}}' +
    '</style>' +
    '</head><body>\n<h1>ParadoX Hub</h1>\n' +
    '<p>派生ブラウザ、拡張機能、ウィジェット、言語ファイル、テーマ、同期サーバーが集まる場所です。' +
    '拡張機能は ParadoX の「…」→「拡張機能」から入れられます。</p>\n' +
    '<p><a href="changelog.html">アップデート履歴（何が変わったか）</a>／' +
    '<a href="https://paradox-browser.github.io/ParadoX/">ダウンロードページ</a></p>\n' +
    '<div class="search"><label>検索 ' +
    '<input type="search" id="hub-search" ' +
    'placeholder="名前・概要・説明・作者で検索できます"></label> ' +
    '<span class="search-count" id="hub-search-count" aria-live="polite"></span>' +
    '<p id="hub-no-results" hidden>該当する掲載物がありません。' +
    '別の言葉でお試しください。</p></div>\n' +
    (history.length
      ? '<section id="hub-history"><h2>アップデート履歴</h2>\n' +
        '<p>最新の更新です。過去の版も含めた一覧は' +
        '<a href="changelog.html">アップデート履歴ページ</a>にあります。</p>\n' +
        changelogArticle(history[0]) + '</section>\n'
      : '') +
    sections +
    '<script>(function(){' +
    'var input=document.getElementById("hub-search");' +
    'var count=document.getElementById("hub-search-count");' +
    'var none=document.getElementById("hub-no-results");' +
    'var history=document.getElementById("hub-history");' +
    'var cards=Array.prototype.slice.call(document.querySelectorAll(".card"));' +
    'var sections=Array.prototype.slice.call(document.querySelectorAll("section.category"));' +
    'function apply(){' +
    'var q=input.value.trim().toLowerCase();' +
    'var terms=q?q.split(/\\s+/):[];' +
    'var shown=0;' +
    'cards.forEach(function(card){' +
    'var text=card.getAttribute("data-search")||"";' +
    'var hit=terms.every(function(t){return text.indexOf(t)!==-1;});' +
    'card.hidden=!hit;if(hit)shown++;});' +
    'document.querySelectorAll(".lineage li").forEach(function(li){' +
    'var any=Array.prototype.some.call(li.querySelectorAll(".card"),' +
    'function(c){return !c.hidden;});li.hidden=!any;});' +
    'sections.forEach(function(sec){' +
    'var visible=Array.prototype.filter.call(' +
    'sec.querySelectorAll(".card"),function(c){return !c.hidden;}).length;' +
    'sec.hidden=visible===0;' +
    'var badge=sec.querySelector(".sec-count");' +
    'if(badge)badge.textContent=visible;});' +
    'if(history)history.hidden=terms.length>0;' +
    'none.hidden=shown!==0;' +
    'count.textContent=terms.length?shown+"件が該当しました":' +
    '"全"+cards.length+"件を掲載しています";}' +
    'input.addEventListener("input",apply);apply();})();</script>\n' +
    '</body></html>\n';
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
