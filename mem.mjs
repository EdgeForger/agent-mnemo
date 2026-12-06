#!/usr/bin/env node
// mem.mjs — mnemo 最小工具（零依赖，Node ≥ 18）
// 子命令：index | audit | search | view | back | add | rename | relink | delete | restore | trash | okf | skills | env
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync, rmSync, renameSync } from "node:fs";
import { join, basename, dirname, resolve } from "node:path";
import { homedir } from "node:os";

const EXTRA_DIRS = ["logs", ".trash"];   // 非类型目录：日志与回收站

// ---------- 类型注册表 ----------
const BUILTIN = [
  { type: "decision", dir: "decisions", domain: "required", rank: 1 },
  { type: "ref",      dir: "refs",      domain: "required", rank: 2 },
  { type: "record",   dir: "records",   domain: "required", rank: 3 },
  { type: "advisory", dir: "advisories",  domain: "required", rank: 4 },
  { type: "note",     dir: "notes",     domain: "optional", rank: 5 },
  { type: "cat",      dir: "catalogs",       domain: "exempt",   rank: null },
];

function loadRegistry(root) {
  const p = join(root, "catalogs", "types.md");
  if (!existsSync(p)) return BUILTIN;
  const out = [];
  for (const cells of tableRows(readFileSync(p, "utf8"))) {
    if (cells.length < 6 || !/^`?[a-z][a-z0-9-]*`?$/.test(cells[1] || "")) continue;
    const domain = { "必填": "required", "可选": "optional", "豁免": "exempt" }[cells[4]] || "required";
    const rank = cells[5] === "-" ? null : Number(cells[5]);
    if (cells[5] !== "-" && !Number.isFinite(rank)) continue;
    out.push({ type: cells[1].replace(/`/g, ""), dir: cells[2], domain, rank });
  }
  return out.length ? out : BUILTIN;
}

// ---------- 检查级别 / 系统参数（cat 注册表） ----------
function loadChecks(root) {
  const p = join(root, "catalogs", "检查级别.md");
  const out = new Map();
  if (!existsSync(p)) return out;
  for (const cells of tableRows(readFileSync(p, "utf8"))) {
    if (cells.length < 3 || cells[1] === "对象" || cells[1] === "检查" || cells[1] === "---") continue;
    out.set(cells[1], cells[2]);
  }
  return out;
}
function loadParams(root) {
  const p = join(root, "catalogs", "系统参数.md");
  const out = {};
  if (!existsSync(p)) return out;
  for (const cells of tableRows(readFileSync(p, "utf8"))) {
    if (cells.length < 3 || cells[1] === "参数" || cells[1] === "---") continue;
    out[cells[1]] = cells[2];
  }
  return out;
}
// 数字参数的运行时默认（catalogs/系统参数.md 存在时覆盖）
let P = { "摘要截断字符数": 70, "标题权重": 3, "正文权重": 1 };

// 库级格式版本：工具支持的格式版本（随包升级；见 --help「格式版本」段）
const SUPPORTED_FORMAT = 1;
const WRITE_CMDS = new Set(["index", "add", "rename", "relink", "delete", "restore"]);
function guardFormat(cmd) {
  const v = Number(P["格式版本"]);
  const libV = Number.isFinite(v) && v > 0 ? v : 1;
  if (libV > SUPPORTED_FORMAT) {
    console.log(`库格式版本 ${libV} 高于本工具支持的 ${SUPPORTED_FORMAT}：只读模式。`);
    if (WRITE_CMDS.has(cmd)) { console.log("请升级 mnemo 后再做写操作。"); process.exit(1); }
  } else if (libV < SUPPORTED_FORMAT) {
    console.log(`库格式版本 ${libV} 较旧（工具支持 ${SUPPORTED_FORMAT}）：功能向后兼容，建议按 CHANGELOG 迁移。`);
  }
}
const LEN = () => Number(P["摘要截断字符数"]) || 70;

// ---------- frontmatter ----------
function splitFront(text) {
  const m = String(text).replace(/^\uFEFF/, "").match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return { fm: {}, body: text };
  const fm = {};
  for (const line of m[1].split(/\r?\n/)) {
    const i = line.indexOf(":");
    if (i < 0) continue;
    const k = line.slice(0, i).trim();
    let v = line.slice(i + 1).trim();
    if (v.startsWith("[") && v.endsWith("]")) v = v.slice(1, -1).split(",").map(s => s.trim()).filter(Boolean);
    fm[k] = v;
  }
  return { fm, body: text.slice(m[0].length) };
}

function render(fm, body) {
  const lines = ["---"];
  for (const [k, v] of Object.entries(fm)) lines.push(`${k}: ${Array.isArray(v) ? `[${v.join(", ")}]` : v}`);
  lines.push("---", "", body);
  return lines.join("\n") + "\n";
}

const sanitize = s => String(s).replace(/[\\/:*?"<>|]/g, "").replace(/\s+/g, "-").slice(0, 80);

function nowLocalISO() {
  const d = new Date();
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? "+" : "-";
  const pad = n => String(n).padStart(2, "0");
  const tz = `${sign}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`;
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().replace("Z", tz);
}

// ---------- load ----------
function loadEntries(root, reg) {
  const out = [];
  for (const { type, dir } of reg) {
    const d = join(root, dir);
    if (!existsSync(d)) continue;
    for (const f of readdirSync(d).filter(f => f.endsWith(".md") && !/-目录\.md$/.test(f))) {
      const { fm, body } = splitFront(readFileSync(join(d, f), "utf8"));
      out.push({ file: join(d, f), name: f, type, fm, body });
    }
  }
  return out;
}

const CODE_RE = /```[\s\S]*?```|`[^`]*`/g;
const stripBOM = s => String(s).replace(/^\uFEFF/, "");
const stripCode = s => stripBOM(s).replace(CODE_RE, "");
function mapSegments(body, fn) {
  CODE_RE.lastIndex = 0;
  let out = "", last = 0, m;
  while ((m = CODE_RE.exec(body))) { out += fn(body.slice(last, m.index)) + m[0]; last = m.index + m[0].length; }
  return out + fn(body.slice(last));
}
const linksIn = body => [...stripCode(body).matchAll(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g)].map(m => m[1].trim());
const firstLine = body => {
  const l = String(body).split(/\r?\n/).map(s => s.trim())
    .find(x => x && !x.startsWith("#") && !x.startsWith(">") && !x.startsWith("长期有效"));
  return (l || "").replace(/\*\*/g, "").replace(/\s+/g, " ").slice(0, LEN());
};
const summ = e => String(e.fm.summary || firstLine(e.body)).replace(/\s+/g, " ").slice(0, LEN());
const isoDate = s => (s || "").slice(0, 10);

function tableRows(text) {
  return stripBOM(text).split(/\r?\n/).map(line => line.split("|").map(s => s.trim()));
}
function buildBacklinks(entries) {
  const titles = new Set(entries.map(e => e.fm.title));
  const back = new Map([...titles].map(t => [t, []]));
  for (const e of entries) for (const l of linksIn(e.body)) if (back.has(l)) back.get(l).push(e.fm.title);
  return back;
}
function groupByDomain(entries, reg) {
  const exempt = new Set(reg.filter(r => r.domain === "exempt").map(r => r.type));
  const byDomain = new Map();
  for (const e of entries) {
    const d = e.fm.domain || (exempt.has(e.type) ? "导航" : "(未分域)");
    if (!byDomain.has(d)) byDomain.set(d, []);
    byDomain.get(d).push(e);
  }
  return byDomain;
}
function open(root) {
  Object.assign(P, loadParams(root));
  const reg = loadRegistry(root);
  const entries = loadEntries(root, reg);
  return { reg, entries };
}

// pinned 排序：置顶在前（数字=显式序号，true=无数值），组内数字升序，其余按 created 倒序
function pinRank(e) {
  const p = e.fm.pinned;
  if (p === undefined || p === "false") return 2;
  if (p === "true") return 1;
  const n = Number(p);
  return Number.isInteger(n) && n >= 0 ? 0 : 2;   // 非法值按不置顶处理（audit 另行提示）
}
function byPin(e1, e2) {
  const r1 = pinRank(e1), r2 = pinRank(e2);
  if (r1 !== r2) return r1 - r2;
  if (r1 === 0) {
    const n1 = Number(e1.fm.pinned), n2 = Number(e2.fm.pinned);
    if (n1 !== n2) return n1 - n2;
  }
  return String(e2.fm.created).localeCompare(String(e1.fm.created));
}

// 只在代码块之外做链接替换（代码示例不算引用）
function replaceLinks(body, oldT, newT, counter) {
  return mapSegments(body, seg => seg.replace(/\[\[([^\]|]+)(\|[^\]]+)?\]\]/g, (mm, t, alias) => {
    if (t.trim() === oldT) { counter.n++; return `[[${newT}${alias || ""}]]`; }
    return mm;
  }));
}

function registeredDomains(root) {
  const p = join(root, "catalogs", "域列表.md");
  if (!existsSync(p)) return [];
  const out = [];
  for (const line of readFileSync(p, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const m = line.match(/^\|\s*`?([a-z0-9][a-z0-9-]*)`?\s*\|\s*[^|]*\s*\|/);
    if (m) out.push(m[1]);
  }
  return out;
}

// ---------- index ----------
function cmdIndex(root) {
  const { reg, entries } = open(root);
  for (const { dir } of reg) mkdirSync(join(root, dir), { recursive: true });
  for (const d of EXTRA_DIRS) mkdirSync(join(root, d), { recursive: true });
  if (!entries.length) { console.log("没有条目（已确保注册表目录存在）"); return; }

  const byDomain = groupByDomain(entries, reg);

  const lines = ["# 索引（由 mem index 生成，勿手改）", "", `条目 ${entries.length} 个｜生成于 ${new Date().toISOString()}`, ""];
  for (const [d, list] of [...byDomain.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    lines.push(`## ${d}（${list.length}）`, "", "| 日期 | 类型 | 条目 | 摘要 |", "|---|---|---|---|");
    for (const e of list.sort(byPin)) {
      lines.push(`| ${isoDate(e.fm.created)} | ${e.type} | [[${e.fm.title}]] | ${summ(e)} |`);
    }
    lines.push("");
  }
  writeFileSync(join(root, "index.md"), lines.join("\n"), "utf8");

  const back = buildBacklinks(entries);

  console.log(`索引完成：${entries.length} 条，${byDomain.size} 个域`);
  const reused = [...back.entries()].filter(([, v]) => v.length).length;
  console.log(`有反链的条目：${reused} 个；孤立条目：${entries.length - reused} 个`);
}

// ---------- view（合并视图：按需切出单域切片，不落盘） ----------
function cmdView(root, domain) {
  const { reg, entries } = open(root);
  const byDomain = groupByDomain(entries, reg);
  if (!domain) {
    for (const [d, list] of [...byDomain.entries()].sort((a, b) => a[0].localeCompare(b[0])))
      console.log(`  ${d}（${list.length}）`);
    return;
  }
  if (!byDomain.has(domain)) { console.log(`域不存在：${domain}`); process.exitCode = 1; return; }
  const rows = byDomain.get(domain).sort(byPin);
  console.log(`## ${domain}（${rows.length}）`);
  console.log("");
  console.log("| 日期 | 类型 | 条目 | 摘要 |");
  console.log("|---|---|---|---|");
  for (const e of rows) console.log(`| ${isoDate(e.fm.created)} | ${e.type} | [[${e.fm.title}]] | ${summ(e)} |`);
}

// ---------- audit ----------
function cmdAudit(root) {
  if (!existsSync(root)) { console.log(`目录不存在: ${root}`); process.exitCode = 1; return; }
  const { reg, entries } = open(root);
  const titles = new Map();
  const problems = [];
  const soft = [];
  const rule = t => (reg.find(r => r.type === t) || { domain: "required" }).domain;

  const dirs = new Set([...reg.map(r => r.dir), ...EXTRA_DIRS]);
  const missingDirs = reg.map(r => r.dir).filter(d => !existsSync(join(root, d)));
  if (missingDirs.length) problems.push(`[缺目录] ${missingDirs.join(" / ")}（跑一次 index 可补建）`);
  for (const d of readdirSync(root, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name)) {
    if (!dirs.has(d)) {
      if (d === "skills") problems.push(`[未知目录] skills（skills/ 应与 memory/ 平级；audit 应对 memory/ 运行）`);
      else problems.push(`[未知目录] ${d}（未在 catalogs/types.md 注册，工具不会扫描它）`);
    }
  }

  const domains = new Set(registeredDomains(root));

  // 仲裁序号：互不相同的非负整数；不参与仲裁的类型（cat）不得有序号
  const rankOwner = new Map();
  for (const r of reg) {
    if (r.rank == null) continue;
    if (!Number.isInteger(r.rank) || r.rank < 0) { problems.push(`[仲裁序号非法] ${r.type} → ${r.rank}`); continue; }
    if (rankOwner.has(r.rank)) problems.push(`[仲裁序号重复] ${r.rank}（${rankOwner.get(r.rank)} 与 ${r.type}）`);
    else rankOwner.set(r.rank, r.type);
  }
  if (reg.find(r => r.type === "cat")?.rank != null) problems.push(`[cat 参与仲裁] cat 是目录与注册表，仲裁列必须为 -`);

  // 审核级别表：级别取值须合法
  const rv = join(root, "catalogs", "审核级别.md");
  if (existsSync(rv)) {
    for (const cells of tableRows(readFileSync(rv, "utf8"))) {
      if (cells.length < 3 || cells[1] === "对象" || cells[1] === "---") continue;
      if (!/强制确认|建议确认|免审/.test(cells[2])) soft.push(`[审核级别非法] ${cells[1]} → ${cells[2]}（只认 强制确认/建议确认/免审）`);
    }
  }

  // 词表：同一词出现在多个域的常用词列 → 提示（防同形词漏加限定词）
  const wordOwner = new Map();
  const dl2 = join(root, "catalogs", "域列表.md");
  if (existsSync(dl2)) {
    for (const cells of tableRows(readFileSync(dl2, "utf8"))) {
      if (cells.length < 4 || !/^`?[a-z0-9-]+`?$/.test(cells[1] || "")) continue;
      const dom = cells[1].replace(/`/g, "");
      for (const w of cells[3].split(/[、,，/]+/).map(s => s.trim()).filter(Boolean)) {
        if (w === "—" || w === "-") continue;
        if (wordOwner.has(w) && wordOwner.get(w) !== dom)
          soft.push(`[常用词重复] ${w}（${wordOwner.get(w)} 与 ${dom} 都登记了；同形词应带限定词分开列）`);
        else if (!wordOwner.has(w)) wordOwner.set(w, dom);
      }
    }
  }

  for (const e of entries) {
    const t = e.fm.title;
    if (!t) problems.push(`[缺 title] ${e.name}`);
    else {
      if (titles.has(t)) problems.push(`[重名] ${t}（${titles.get(t)} 与 ${e.name}）`);
      else titles.set(t, e.name);
    }
    if (!e.fm.created) problems.push(`[缺 created] ${t || e.name}`);
    if (!e.fm.type) problems.push(`[缺 type] ${t || e.name}`);
    else if (e.fm.type !== e.type) problems.push(`[类型与目录不符] ${t}：字段 ${e.fm.type}，目录 ${e.type}`);
    const dr = rule(e.type);
    if (dr === "required") {
      if (!e.fm.domain) problems.push(`[缺 domain] ${t}`);
      else if (domains.size && !domains.has(e.fm.domain)) problems.push(`[域未登记] ${t} → ${e.fm.domain}`);
    } else if (dr === "optional" && !e.fm.domain) {
      soft.push(`[note 未分域] ${t}（可后补 domain，暂不参与域检索）`);
    }
    if (e.type === "ref" && !e.fm.source) problems.push(`[ref 缺 source] ${t}`);
    if ((e.type === "record" || e.type === "ref") && !e.fm.summary)
      soft.push(`[缺 summary] ${t}（该类型的首句是「发生：/采集：」元信息行，进域目录会丢结果；建议写 summary）`);
    const p = e.fm.pinned;
    if (p !== undefined && p !== "true" && p !== "false") {
      const n = Number(p);
      if (!(Number.isInteger(n) && n >= 0)) soft.push(`[pinned 非法] ${t} → ${p}（只认 true / false / 非负整数；当前按不置顶处理）`);
    }
    const ra = e.fm["review-after"];
    if (ra !== undefined && ra !== "" && !/^\d{4}-\d{2}-\d{2}$/.test(String(ra)))
      soft.push(`[review-after 非法] ${t} → ${ra}（应为 YYYY-MM-DD 或留空）`);
    if (ra && /^\d{4}-\d{2}-\d{2}$/.test(String(ra)) && String(ra) < new Date().toISOString().slice(0, 10))
      soft.push(`[过期] ${t}（review-after ${ra}）`);
    if (e.type === "record" && !/^环境[:：][^\n]*\S/m.test(e.body))
      soft.push(`[缺环境快照] ${t}（record 应写「环境：」语境快照行；无运行环境时写语境）`);
  }
  for (const e of entries) {
    if (e.fm.env && !titles.has(e.fm.env)) problems.push(`[env 指针悬空] ${e.fm.title} → ${e.fm.env}`);
  }
  let dangling = 0;
  const META_WORDS = ["链接", "标题", "正文", "类型", "域"];
  for (const e of entries) for (const l of linksIn(e.body)) {
    if (/[<>]/.test(l)) continue;
    if (!titles.has(l)) {
      dangling++;
      const hint = META_WORDS.includes(l) ? "（疑似元语言示例：请用行内代码或全角括号，见规范「元语言约定」）" : "";
      problems.push(`[死链] ${e.fm.title} → ${l}${hint}`);
    }
  }

  // 严重度路由：按 catalogs/检查级别.md 覆盖默认（硬/软/关）
  const checks = loadChecks(root);
  const hardOut = [], softOut = [];
  const route = (msg, def) => {
    const m = msg.match(/^\[([^\]]+)\]/);
    const tag = m ? m[1] : "";
    const sev = checks.has(tag) ? checks.get(tag) : def;
    if (sev === "关") return;
    (sev === "硬" ? hardOut : softOut).push(msg);
  };
  for (const p of problems) route(p, "硬");
  for (const p of soft) route(p, "软");
  for (const [tag, sev] of checks) {
    if (!["硬", "软", "关"].includes(sev)) softOut.push(`[检查级别非法] ${tag} → ${sev}（只认 硬/软/关）`);
  }
  for (const [k, v] of Object.entries(loadParams(root))) {
    if (v !== "-" && v !== "" && !/^\d+$/.test(String(v))) softOut.push(`[参数非法] ${k} → ${v}（应为非负整数）`);
  }

  console.log(`条目 ${entries.length} 个；硬问题 ${hardOut.length} 项（死链 ${dangling}），提示 ${softOut.length} 项`);
  for (const p of hardOut) console.log("  " + p);
  for (const p of softOut) console.log("  [提示] " + p);
  if (!hardOut.length && !softOut.length) console.log("  无");
  process.exitCode = hardOut.length ? 1 : 0;
}

// ---------- back（反链按需查询，不落盘） ----------
function cmdBack(root, title) {
  const { reg, entries } = open(root);
  if (process.argv.includes("--all")) {
    const back = buildBacklinks(entries);
    for (const [t, from] of [...back.entries()].sort((a, b) => b[1].length - a[1].length)) {
      console.log(`[[${t}]] ← ${from.length ? from.map(x => `[[${x}]]`).join("、") : "（无）"}`);
    }
    return;
  }
  if (!title) { console.log("用法: mem.mjs back <dir> <标题>  或  mem.mjs back <dir> --all"); process.exitCode = 1; return; }
  const target = entries.find(e => e.fm.title === title);
  if (!target) { console.log(`找不到标题：${title}`); process.exitCode = 1; return; }
  const from = entries.filter(e => e !== target && linksIn(e.body).includes(title))
    .sort((x, y) => String(y.fm.created).localeCompare(String(x.fm.created)));
  console.log(`[[${title}]] ← ${from.length} 条`);
  for (const e of from) console.log(`  [${e.type}] ${e.fm.title}`);
}

// ---------- search ----------
function cmdSearch(root, q) {
  const { reg, entries } = open(root);
  const rankOf = new Map(reg.map(r => [r.type, r.rank != null ? r.rank : 99]));
  const words = String(q || "").toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) { console.log("用法: mem.mjs search <dir> \"<词>\""); return; }
  const wT = Number(P["标题权重"]) || 3, wB = Number(P["正文权重"]) || 1;
  const hits = [];
  for (const e of entries) {
    const title = String(e.fm.title || "").toLowerCase();
    const body = String(e.body).toLowerCase();
    if (!words.every(w => title.includes(w) || body.includes(w))) continue;
    const score = words.reduce((s, w) => s + (title.includes(w) ? wT : 0) + (body.includes(w) ? wB : 0), 0);
    hits.push({ e, score });
  }
  hits.sort((a, b) => b.score - a.score || (rankOf.get(a.e.type) ?? 99) - (rankOf.get(b.e.type) ?? 99));
  console.log(`命中 ${hits.length} 条`);
  for (const { e } of hits) console.log(`  [${e.type}] ${e.fm.title}  (${isoDate(e.fm.created)})`);
}

// ---------- add（写前校验） ----------
function cmdAdd(root, type, title, domain, source) {
  const { reg, entries } = open(root);
  const r = reg.find(x => x.type === type);
  if (!r) { console.log(`类型未注册：${type}（注册表：${reg.map(x => x.type).join(" / ")}）`); process.exitCode = 1; return; }
  if (!title) { console.log("用法: mem.mjs add <dir> <type> <标题> <domain|-> [source]"); process.exitCode = 1; return; }
  if (entries.some(e => e.fm.title === title)) { console.log(`标题已存在：${title}`); process.exitCode = 1; return; }
  const doms = registeredDomains(root);
  const d = (domain && domain !== "-") ? domain : undefined;
  if (r.domain === "required") {
    if (!d) { console.log(`类型 ${type} 的 domain 必填`); process.exitCode = 1; return; }
    if (doms.length && !doms.includes(d)) { console.log(`域未登记：${d}（域列表：${doms.join(" / ")}）`); process.exitCode = 1; return; }
  } else if (d && doms.length && !doms.includes(d)) {
    console.log(`域未登记：${d}（域列表：${doms.join(" / ")}）`); process.exitCode = 1; return;
  }
  const now = nowLocalISO();
  if (type === "ref" && !source) { console.log(`ref 必须带 source（用法：add <dir> ref <标题> <domain> <source>）`); process.exitCode = 1; return; }
  const fm = { title, type, created: now };
  if (d) fm.domain = d;
  if (type === "ref" && source) fm.source = source;
  mkdirSync(join(root, r.dir), { recursive: true });
  const path = join(root, r.dir, `${now.slice(0, 10)}-${sanitize(title)}.md`);
  if (existsSync(path)) { console.log(`目标文件已存在：${path}`); process.exitCode = 1; return; }
  writeFileSync(path, render(fm, "\n（首段写一句能独立成立的结论。）\n"), "utf8");
  console.log(`已创建：${path}`);
  if (type === "record" || type === "ref") console.log("  提醒：建议写 summary，否则域目录摘要退化为首句。");
}

// ---------- rename（原子：改标题 + 改文件名 + 重写入链） ----------
function cmdRename(root, oldTitle, newTitle) {
  if (!oldTitle || !newTitle) { console.log("用法: mem.mjs rename <dir> <旧标题> <新标题>"); process.exitCode = 1; return; }
  const { reg, entries } = open(root);
  const hits = entries.filter(e => e.fm.title === oldTitle);
  if (!hits.length) { console.log(`找不到标题：${oldTitle}`); process.exitCode = 1; return; }
  if (hits.length > 1) { console.log(`标题重复：${oldTitle}（请先处理重名）`); process.exitCode = 1; return; }
  const e = hits[0];
  if (entries.some(x => x !== e && x.fm.title === newTitle)) { console.log(`新标题已存在：${newTitle}`); process.exitCode = 1; return; }

  e.fm.title = newTitle;
  if (e.fm.env === oldTitle) e.fm.env = newTitle;
  writeFileSync(e.file, render(e.fm, e.body), "utf8");
  const dir = join(root, reg.find(x => x.type === e.type).dir);
  const newPath = join(dir, `${isoDate(e.fm.created) || "0000-00-00"}-${sanitize(newTitle)}.md`);
  if (newPath !== e.file) { renameSync(e.file, newPath); }

  const counter = { n: 0 };
  for (const x of entries) {
    if (x === e) continue;
    let changed = false;
    if (x.body.includes(oldTitle)) { x.body = replaceLinks(x.body, oldTitle, newTitle, counter); changed = true; }
    if (x.fm["superseded-by"] === oldTitle) { x.fm["superseded-by"] = newTitle; changed = true; }
    if (x.fm.env === oldTitle) { x.fm.env = newTitle; changed = true; }
    if (changed) writeFileSync(x.file, render(x.fm, x.body), "utf8");
  }
  console.log(`已重命名：${oldTitle} → ${newTitle}（重写入链 ${counter.n} 处）`);
  cmdIndex(root);
  cmdAudit(root);
}

// 把链接引用改为纯文本（跳过代码块）：[[旧T|显示]] → 显示；[[旧T]] → 旧T
function replaceLinksWithText(body, oldT, counter) {
  return mapSegments(body, seg => seg.replace(/\[\[([^\]|]+)(\|[^\]]+)?\]\]/g, (mm, t, alias) => {
    if (t.trim() === oldT) { counter.n++; return alias ? alias.slice(1) : t.trim(); }
    return mm;
  }));
}

// ---------- relink（断链：改指替代条目 / 转纯文本；不改标题与文件名） ----------
function cmdRelink(root, title) {
  const argv = process.argv.slice(2);
  const toIdx = argv.indexOf("--to");
  const toTitle = toIdx >= 0 ? argv[toIdx + 1] : undefined;
  const textMode = argv.includes("--text");
  const dryRun = argv.includes("--dry-run");
  const usage = "用法: mem.mjs relink <dir> <标题> (--to <新标题> | --text) [--dry-run]";
  if (!title) { console.log(usage); process.exitCode = 1; return; }
  if (textMode && toTitle) { console.log("--to 与 --text 互斥"); process.exitCode = 2; return; }
  if (!textMode && !toTitle) { console.log(usage); process.exitCode = 2; return; }
  if (toTitle === title) { console.log("新旧标题相同"); process.exitCode = 2; return; }
  const { reg, entries } = open(root);
  const e = entries.find(x => x.fm.title === title);
  if (!e) { console.log(`找不到标题：${title}`); process.exitCode = 1; return; }
  if (toTitle && !entries.some(x => x.fm.title === toTitle)) { console.log(`新标题不存在：${toTitle}`); process.exitCode = 1; return; }
  const refs = entries.filter(x => x !== e && linksIn(x.body).includes(title));
  const envRefs = entries.filter(x => x.fm.env === title);
  if (textMode && envRefs.length) console.log(`警告：${envRefs.length} 条条目的 env: 指针指向该标题，--text 不会自动处理，请手工改指`);
  if (!refs.length) { console.log(`无引用者（${title}）`); if (textMode && envRefs.length) process.exitCode = 1; return; }
  let files = 0, total = 0;
  for (const r of refs) {
    const counter = { n: 0 };
    const nb = textMode ? replaceLinksWithText(r.body, title, counter) : replaceLinks(r.body, title, toTitle, counter);
    if (!counter.n) continue;
    files++; total += counter.n;
    if (dryRun) { console.log(`  [dry-run] ${r.fm.title}（${counter.n} 处）`); continue; }
    r.body = nb;
    if (!textMode && r.fm.env === title) r.fm.env = toTitle;
    writeFileSync(r.file, render(r.fm, r.body), "utf8");
    console.log(`  改写：${r.fm.title}（${counter.n} 处）`);
  }
  if (!dryRun && !textMode) {
    for (const r of envRefs) {
      if (r.fm.env !== title) continue;
      r.fm.env = toTitle;
      writeFileSync(r.file, render(r.fm, r.body), "utf8");
      console.log(`  改写 env 指针：${r.fm.title}`);
    }
  }
  if (!dryRun) cmdIndex(root);
  console.log(`${dryRun ? "[dry-run] " : ""}${textMode ? "转纯文本" : `改指 ${toTitle}`}：${files} 个引用者、${total} 处（${title}）`);
}

// ---------- delete / restore / trash（软删除 + 回收站） ----------
function cmdDelete(root, title) {
  if (!title) { console.log("用法: mem.mjs delete <dir> <标题> [--force]"); process.exitCode = 1; return; }
  const { reg, entries } = open(root);
  const e = entries.find(x => x.fm.title === title);
  if (!e) { console.log(`找不到标题：${title}`); process.exitCode = 1; return; }
  const back = entries.filter(x => x !== e).filter(x => linksIn(x.body).includes(title));
  console.log(`反向链接 ${back.length} 条：${back.map(x => x.fm.title).join("、") || "（无）"}`);
  if (back.length && !process.argv.includes("--force")) {
    console.log("存在反向链接；确认要删再加 --force。"); process.exitCode = 1; return;
  }
  const trash = join(root, ".trash");
  mkdirSync(trash, { recursive: true });
  let dest = join(trash, e.name);
  if (existsSync(dest)) dest = join(trash, `${nowLocalISO().replace(/[:.]/g, "")}-${e.name}`);
  renameSync(e.file, dest);
  console.log(`已软删除到 .trash/：${title}（restore 可恢复；跑 index 重建目录）`);
  cmdIndex(root);
}

function cmdRestore(root, title) {
  if (!title) { console.log("用法: mem.mjs restore <dir> <标题>"); process.exitCode = 1; return; }
  const reg = loadRegistry(root);
  const trash = join(root, ".trash");
  if (!existsSync(trash)) { console.log("回收站为空"); process.exitCode = 1; return; }
  let hit = null, fm = null;
  for (const f of readdirSync(trash).filter(f => f.endsWith(".md"))) {
    const parsed = splitFront(readFileSync(join(trash, f), "utf8"));
    if (parsed.fm.title === title) { hit = f; fm = parsed.fm; break; }
  }
  if (!hit) { console.log(`回收站里找不到：${title}`); process.exitCode = 1; return; }
  const r = reg.find(x => x.type === fm.type);
  if (!r) { console.log(`类型 ${fm.type} 不在注册表，无法确定目录`); process.exitCode = 1; return; }
  mkdirSync(join(root, r.dir), { recursive: true });
  const dest = join(root, r.dir, hit);
  if (existsSync(dest)) { console.log(`恢复冲突：${r.dir}/ 已有同名文件 ${hit}，请先处理`); process.exitCode = 1; return; }
  renameSync(join(trash, hit), dest);
  console.log(`已恢复：${title} → ${r.dir}/`);
  cmdIndex(root);
}

function cmdTrash(root) {
  const trash = join(root, ".trash");
  if (!existsSync(trash)) { console.log("回收站为空"); return; }
  const fs = readdirSync(trash).filter(f => f.endsWith(".md"));
  if (!fs.length) { console.log("回收站为空"); return; }
  for (const f of fs) {
    const { fm } = splitFront(readFileSync(join(trash, f), "utf8"));
    console.log(`  [${fm.type || "?"}] ${fm.title || f}`);
  }
}

// ---------- skills（安装与一致性：仓库是权威源，本机 skill 根是安装位） ----------
function cmdSkills(root, mode, skillRoot) {
  const srcDir = join(root, "skills");
  const dest = skillRoot ? resolve(skillRoot) : join(process.env.USERPROFILE || "", ".dsh", "skills");
  if (!existsSync(srcDir)) { console.log(`仓库下没有 skills/ 目录：${srcDir}`); process.exitCode = 1; return; }
  const skills = [];
  for (const f of readdirSync(srcDir)) {
    const p = join(srcDir, f, "SKILL.md");
    if (existsSync(p)) {
      const { fm } = splitFront(readFileSync(p, "utf8"));
      skills.push({ folder: f, name: fm.name || f, file: p });
    }
  }
  if (!skills.length) { console.log("skills/ 下没有技能（<名字>/SKILL.md）"); return; }
  let drift = 0;
  if (mode === "check") {
    const raw = loadParams(join(root, "memory"))["技能数量上限"];
    const cap = (raw === undefined || raw === "" || raw === "-") ? 30 : Number(raw);
    if (Number.isFinite(cap) && skills.length > cap) console.log(`  技能数 ${skills.length} 超过上限 ${cap}（考虑清理或调高 catalogs/系统参数.md）`);
  }
  for (const s of skills) {
    const target = join(dest, s.name, "SKILL.md");
    const same = existsSync(target) && readFileSync(target, "utf8") === readFileSync(s.file, "utf8");
    if (mode === "check") {
      if (!existsSync(target)) { drift++; console.log(`  缺失   ${s.name}`); }
      else if (!same) { drift++; console.log(`  漂移   ${s.name}`); }
      else console.log(`  一致   ${s.name}`);
    } else { // sync
      if (same) console.log(`  一致   ${s.name}`);
      else if (existsSync(target) && !process.argv.includes("--force")) { drift++; console.log(`  漂移   ${s.name}（与仓库不同；--force 覆盖）`); }
      else {
        mkdirSync(join(dest, s.name), { recursive: true });
        writeFileSync(target, readFileSync(s.file), "utf8");
        console.log(`  安装   ${s.name}`);
      }
    }
  }
  if (mode === "check" && drift) { console.log(`${drift} 个技能不一致（mem skills sync 修复）`); process.exitCode = 1; }
}

// ---------- okf export（OKF v0.2 bundle，导出层投影，不改原生格式） ----------
function relLink(fromRel, toRel) {
  const a = fromRel.split("/"), b = toRel.split("/");
  let i = 0;
  while (i < a.length - 1 && i < b.length - 1 && a[i] === b[i]) i++;
  return "../".repeat(a.length - 1 - i) + b.slice(i).join("/");
}
function convertLinks(body, fromRel, byTitle, fileMap) {
  return mapSegments(body, seg => seg.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (mm, t, disp) => {
    const e = byTitle.get(t.trim());
    if (!e) return mm;
    return `[${disp || t.trim()}](${relLink(fromRel, fileMap.get(e))})`;
  }));
}
function cmdOkfExport(root, out) {
  if (!out) { console.log("用法: mem.mjs okf <memory_dir> <out_dir> [--force]"); process.exitCode = 1; return; }
  if (resolve(out) === resolve(root) || resolve(out) === resolve(dirname(root))) {
    console.log(`输出目录不能覆盖 memory 目录：${out}`); process.exitCode = 1; return;
  }
  if (existsSync(out)) {
    const n = readdirSync(out).length;
    if (n && !process.argv.includes("--force")) { console.log(`输出目录非空（${n} 项）：${out}（确认后加 --force 清空重建）`); process.exitCode = 1; return; }
    rmSync(out, { recursive: true, force: true });
  }
  mkdirSync(out, { recursive: true });

  const { reg, entries } = open(root);
  const byTitle = new Map(entries.map(e => [e.fm.title, e]));
  const fileMap = new Map();
  // 一律用正斜杠（URL 风格），Windows 反斜杠会破坏 relLink 与 markdown 链接标准
  for (const e of entries) fileMap.set(e, basename(dirname(e.file)) + "/" + basename(e.file));

  for (const e of entries) {
    const rel = fileMap.get(e);
    const dest = join(out, rel);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, render(e.fm, convertLinks(e.body, rel, byTitle, fileMap)), "utf8");
  }

  const lines = ["---", 'okf_version: "0.2"', `mnemo_format_version: ${Number(P["格式版本"]) || 1}`, "title: mnemo 导出", "---", "",
    "# mnemo 导出（OKF v0.2）", "",
    `由 \`mem.mjs okf\` 生成，勿手改；生成于 ${new Date().toISOString()}。概念 ${entries.length} 个。`, ""];
  for (const t of [...new Set(entries.map(e => e.type))]) {
    lines.push(`## ${t}`, "");
    for (const e of entries.filter(x => x.type === t)) {
      lines.push(`- [${e.fm.title}](${relLink("index.md", fileMap.get(e))})`);
    }
    lines.push("");
  }
  writeFileSync(join(out, "index.md"), lines.join("\n"), "utf8");

  console.log(`OKF 导出完成：${entries.length} 个概念 + index.md → ${out}`);
  console.log("映射：type/created/domain 原样保留；review-after 等作自定义键；wikilink 已转相对 markdown 链接。");
}

// ---------- 帮助 ----------
const USAGE = `
mem.mjs — mnemo 最小工具（零依赖，Node >= 18）

用法：
  node mem.mjs <子命令> [参数]

子命令：
  index   <memory_dir>
      生成 index.md（合并视图：全部域的分组清单，唯一生成物）。
      缺失的类型目录、logs/、.trash/ 会被补建。

  audit   <memory_dir>
      只读检查，不写任何文件。硬问题退出码 1；「提示」类不影响退出码。

  search  <memory_dir> "<词...>"
      全局检索。空格分隔的多个词为 AND；标题权重 3、正文权重 1；同分按仲裁顺序。

  view    <memory_dir> [域]
      按需输出单域切片（排序与摘要规则同 index.md）；不带域则列出各域计数。不落盘。

  back    <memory_dir> <标题>
      按需查询反链（谁引用了这条）；--all 输出全量反链表。不落盘。

  add     <memory_dir> <type> <标题> <domain|-> [source]
      写前校验并生成合法条目模板：type 须在注册表、domain 须在域列表（note 可传 -）、
      标题不得重名。ref 必须带第 5 参 source（否则拒绝）。

  rename  <memory_dir> <旧标题> <新标题>
      原子重命名：改标题 + 改文件名 + 重写全部入链（跳过代码块）+ 重建索引 + audit。

  relink  <memory_dir> <标题> (--to <新标题> | --text) [--dry-run]
      断链：--to 把全部入链改指替代条目（校验新标题存在）；--text 把引用转纯文本
      （有别名用别名，跳过代码块）；--dry-run 只预演。不改标题与文件名（rename 的事）。
      delete 保持「有入链拒绝」，删除前先 relink。

  delete  <memory_dir> <标题> [--force]
      软删除到 .trash/；有反向链接时须加 --force。先报引用清单。

  restore <memory_dir> <标题>
      从 .trash/ 恢复（按 frontmatter 的 type 确定目录）。

  trash   <memory_dir>
      列出回收站。

  okf     <memory_dir> <out_dir> [--force]
      导出 OKF v0.2 bundle：wikilink 转相对 markdown 链接、type 原样保留、
      根 index.md 写 okf_version；输出目录非空需 --force 清空。
      导出是「知识视角」的投影：仲裁阶梯、审核/检查级别、系统参数不随导出迁移。

  skills  <sync|check> <repo_root> [skill_root]
      把仓库 skills/<名字>/SKILL.md 安装到本机 skill 根（默认 ~/.dsh/skills）。
      sync 复制缺失/漂移项（漂移需 --force 覆盖）；check 只读比对，漂移退出码 1，
      另按 catalogs/系统参数「技能数量上限」提示超限。
      技能名取 frontmatter 的 name（与文件夹名无关）；仓库是权威源，本机是安装位。

  env  status  <memory_dir> [--json]
      列出环境基线 ref 的身份字段（标题 / HOSTNAME / OS / MACHINE_ID / review-after / 状态），
      供 agent 与当前环境比对；只读，不采集、不改文件。--json 输出数组。
      无环境基线 ref 时退出码 2。

  --help, -h, 无参数
      打印本说明。

格式版本：
  <memory_dir>/catalogs/系统参数.md 的「格式版本」声明库格式版本（缺省 1）。
  mem.mjs 读写前校验：库版本高于工具支持版本 → 只读模式，写命令拒绝（退出码 1）；
  库版本低于工具支持版本 → 提示按 CHANGELOG 迁移，功能向后兼容。
  格式版本只记库级；条目不携带版本字段（溯源用 git）。

类型与目录：
  唯一出处是 <memory_dir>/catalogs/types.md（注册表）。缺省六类：
    decision(1) ref(2) record(3) advisory(4) note(5) cat(-)
  增删类型 = 改注册表加一行，不改代码；未注册的目录会被 audit 报「未知目录」。

条目文件约定：
  <memory_dir>/<注册表目录>/<yyyy-mm-dd>-<标题>.md
  frontmatter 必须从文件第一行开始（UTF-8，容忍 BOM）：
    title / type / created [必填]
    domain：按注册表（必填 / 可选 / 豁免）
    source（ref 必填）；review-after（环境/配置类 ref 必填，其他对象按能力，见 [[引用规范]]）；summary（record/ref 建议写）；superseded-by / tags [可选]
    pinned（可选，true 置顶或非负整数显式排序；缺省按 created 倒序）

摘要规则：优先取 summary；缺省取正文首句（跳过标题/状态行/「长期有效」样板句）。

audit 检查项：
  [缺目录] [未知目录] [缺 title] [缺 created] [缺 domain] [缺 type]
  [类型与目录不符] [重名] [域未登记] [ref 缺 source] [死链]
  [仲裁序号非法] [仲裁序号重复] [cat 参与仲裁] [env 指针悬空]
  提示类（不影响退出码）：[note 未分域] [缺 summary] [pinned 非法] [审核级别非法] [常用词重复] [过期] [review-after 非法] [缺环境快照]
  严重度可经 <memory_dir>/catalogs/检查级别.md 逐项调整（硬/软/关），默认如上。
  数字参数（降级轮数/检索权重/摘要长度等）见 <memory_dir>/catalogs/系统参数.md。

示例：
  node mem.mjs add     ./memory decision "新决策" doc
  node mem.mjs view    ./memory doc
  node mem.mjs rename  ./memory "新决策" "更好的名字"
  node mem.mjs relink  ./memory "旧标题" --to "新标题"
  node mem.mjs delete  ./memory "旧记录" --force
  node mem.mjs restore ./memory "旧记录"

退出码：0 正常；1 audit 硬错误 / skills check 漂移；2 未知子命令 / 用法错误。
`;

// ---------- env status ----------
function cmdEnvStatus(root, flag) {
  if (!root || !existsSync(root)) { console.log("用法: mem.mjs env status <memory_dir> [--json]"); process.exitCode = 2; return; }
  const { entries } = open(root);
  const today = new Date().toISOString().slice(0, 10);
  const rows = [];
  for (const e of entries) {
    if (e.type !== "ref") continue;
    const body = e.body || "";
    if (!/HOSTNAME|MACHINE_ID/.test(body)) continue;
    const cell = (name) => {
      const m = body.match(new RegExp("^\\|\\s*" + name + "\\s*\\|([^|]*)\\|", "m"));
      return m ? m[1].trim().replace(/`/g, "") : "";
    };
    const ra = e.fm["review-after"] || "";
    const status = !ra ? "缺 review-after" : (String(ra) < today ? "过期" : "ok");
    rows.push({ title: e.fm.title, hostname: cell("HOSTNAME"), os: cell("OS"), machine_id: cell("MACHINE_ID"), review_after: ra, status });
  }
  if (flag === "--json") console.log(JSON.stringify(rows, null, 2));
  else if (!rows.length) console.log("无环境基线 ref（按 HOSTNAME/MACHINE_ID 识别）");
  else {
    console.log("| 标题 | HOSTNAME | OS | MACHINE_ID | review-after | 状态 |");
    console.log("|---|---|---|---|---|---|");
    for (const r of rows) console.log(`| ${r.title} | ${r.hostname} | ${r.os} | ${r.machine_id} | ${r.review_after || "-"} | ${r.status} |`);
  }
  if (!rows.length) process.exitCode = 2;
}

// ---------- main ----------
const [cmd, a, b, c, d, e] = process.argv.slice(2);
const guardRoot = (!cmd || cmd === "--help" || cmd === "-h" || cmd === "skills") ? null : a;
if (guardRoot) { Object.assign(P, loadParams(guardRoot)); guardFormat(cmd); }
if (!cmd || cmd === "--help" || cmd === "-h") console.log(USAGE);
else if (cmd === "index") cmdIndex(a);
else if (cmd === "audit") cmdAudit(a);
else if (cmd === "search") cmdSearch(a, b);
else if (cmd === "view") cmdView(a, b);
else if (cmd === "back") cmdBack(a, b);
else if (cmd === "add") cmdAdd(a, b, c, d, e);
else if (cmd === "rename") cmdRename(a, b, c);
else if (cmd === "relink") cmdRelink(a, b);
else if (cmd === "delete") cmdDelete(a, b);
else if (cmd === "restore") cmdRestore(a, b);
else if (cmd === "env") (a === "status" ? cmdEnvStatus(b, c) : (console.log("用法: mem.mjs env status <memory_dir> [--json]"), process.exitCode = 2));
else if (cmd === "trash") cmdTrash(a);
else if (cmd === "okf") cmdOkfExport(a, b);
else if (cmd === "skills") cmdSkills(b, a, c);
else { console.log(`未知子命令：${cmd}`); console.log(USAGE); process.exitCode = 2; }
