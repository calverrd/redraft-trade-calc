// Every inline <script> of every page compiles (a syntax error would blank the live site after a push).
// Usage: node tests/site/check_syntax.mjs [repo root]
import fs from 'fs'; import path from 'path'; import vm from 'vm';
const ROOT = path.resolve(process.argv[2] || '.');
const pages = fs.readdirSync(ROOT).filter(f => f.endsWith('.html'));
const bad = [];
let n = 0;
for (const f of pages) {
  const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
  for (const m of s.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/g)) {
    const attrs = m[1] || '', code = m[2];
    if (/type="(application\/json|application\/ld\+json|text\/template)"/.test(attrs) || !code.trim()) continue;
    n++;
    if (/type="module"/.test(attrs)) continue;   // none today; vm.Script can't parse import / export
    try { new vm.Script(code, { filename: f }); }
    catch (e) { bad.push(`${f}, script starting line ${s.slice(0, m.index).split('\n').length}: ${String(e.message).slice(0, 200)}`); }
  }
}
const md = `## Script syntax: ${bad.length ? `${bad.length} failed` : `all ${n} inline scripts in ${pages.length} pages compile`}\n${bad.map(b => `- ${b}`).join('\n')}\n`;
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n');
process.exit(bad.length ? 1 : 0);
