import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { GithubRepositorySchema } from '../config/index.js';
import { redactCommitSubject } from '../git/reader.js';
import { writeJsonAtomic } from '../storage/json-store.js';

const sha = z.string().regex(/^[a-f0-9]{40}$/);
const branch = z.object({ name: z.string(), commit: z.object({ sha }) });
const identity = z.object({ id: z.number().int().positive(), login: z.string().min(1) });
const commit = z.object({
  sha, author: identity.nullable(),
  commit: z.object({ message: z.string(), committer: z.object({ date: z.string().datetime({ offset: true }) }).nullable() }),
});
const cachedCommit = z.object({ sha, subject: z.string(), committedAt: z.string().datetime({ offset: true }) });
const snapshot = z.object({ checkedAt: z.string().datetime(), commits: z.array(cachedCommit) });
export type RemoteCommit = z.infer<typeof cachedCommit> & {
  repository: string; repositoryKey: string; authorName: string; branches: string[]; pullRequests: string[];
};
type Coverage = {
  repository: string; status: 'COMPLETE' | 'PARTIAL' | 'UNKNOWN'; checkedAt: string;
  branchesScanned: number; warnings: string[];
};

function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

export function githubTokenKey(name: string) {
  return 'LOCAL_DEVLOG_GITHUB_TOKEN_' + Buffer.from(name.toLowerCase()).toString('hex').toUpperCase();
}

async function credential(name: string) {
  const key = githubTokenKey(name);
  const configured = process.env[key] || process.env.LOCAL_DEVLOG_GITHUB_TOKEN;
  if (configured) return configured.trim();
  try {
    const { stdout } = await promisify(execFile)('gh', ['auth', 'token', '--hostname', 'github.com'],
      { timeout: 3000, env: { ...process.env, GH_PROMPT_DISABLED: '1' } });
    if (stdout.trim()) return stdout.trim();
  } catch { /* Never forward subprocess output. */ }
  throw new Error('AUTH_REQUIRED');
}

export async function readGithubDay(names: string[], date: string, timezone: string, directory: string,
  dayOf: (timestamp: string, timezone: string) => string, request = fetch, endDate = date) {
  const inRange = (timestamp: string) => {
    const day = dayOf(timestamp, timezone);
    return day >= date && day <= endDate;
  };
  const coverage: Coverage[] = [];
  const results: RemoteCommit[] = [];
  const stopAt = Date.now() + 25_000;
  const repositories = [...new Set(names.map(value => GithubRepositorySchema.parse(value).toLowerCase()))];
  for (const [index, name] of repositories.entries()) {
    const deadline = Date.now() + Math.floor((stopAt - Date.now()) / (repositories.length - index));
    const report: Coverage = { repository: name, status: 'UNKNOWN', checkedAt: new Date().toISOString(),
      branchesScanned: 0, warnings: [] };
    coverage.push(report);
    const bySha = new Map<string, RemoteCommit>();
    let remaining = 150;
    const warn = (code: string) => {
      if (!report.warnings.includes(code)) report.warnings.push(code);
    };
    try {
      if (Date.now() >= deadline) throw new Error('LIMIT');
      const token = await credential(name);
      async function get(path: string): Promise<unknown> {
        const ms = deadline - Date.now();
        if (--remaining < 0 || ms <= 0) throw new Error('LIMIT');
        const response = await request('https://api.github.com' + path, {
          method: 'GET', redirect: 'error', signal: AbortSignal.timeout(Math.min(ms, 6000)),
          headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' },
        });
        if (response.status === 429 || response.headers.get('x-ratelimit-remaining') === '0' && !response.ok
          || response.status === 403 && response.headers.has('retry-after')) throw new Error('RATE_LIMIT');
        if (!response.ok) throw new Error('HTTP_' + response.status);
        return response.json();
      }
      async function* pages<T>(path: string, schema: z.ZodType<T>) {
        for (let page = 1; ; page++) {
          const rows = z.array(schema).parse(await get(path + (path.includes('?') ? '&' : '?') + 'per_page=100&page=' + page));
          yield rows;
          if (rows.length < 100) break;
        }
      }
      const user = identity.parse(await get('/user'));
      const base = '/repos/' + name;
      const repo = z.object({ id: z.number().int().positive() }).parse(await get(base));
      const repositoryKey = digest('github.com:' + repo.id);
      // UTC padding covers all IANA offsets, including DST transitions. Filter exactly below.
      const midnight = Date.parse(date + 'T00:00:00Z');
      const params = new URLSearchParams({ author: user.login, since: new Date(midnight - 86400000).toISOString(),
        until: new Date(Date.parse(endDate + 'T00:00:00Z') + 172800000).toISOString() });
      const heads = new Map<string, string[]>();
      async function scanTip(tip: string, branches: string[]) {
        const key = digest(JSON.stringify([repositoryKey, user.id, tip, date, timezone, endDate]));
        const file = join(directory, 'github-cache', key + '.json');
        const cached = await readFile(file, 'utf8').then(text => snapshot.parse(JSON.parse(text))).catch(() => undefined);
        const commits = cached?.commits ?? [];
        const merge = (entry: z.infer<typeof cachedCommit>) => {
          if (!inRange(entry.committedAt)) return;
          const found = bySha.get(entry.sha);
          if (found) found.branches.push(...branches);
          else bySha.set(entry.sha, { ...entry, repository: name, repositoryKey, authorName: user.login,
            branches: [...branches], pullRequests: [] });
        };
        if (cached && Date.now() - Date.parse(cached.checkedAt) < 300_000) {
          commits.forEach(merge);
        } else {
          commits.length = 0;
          for await (const rows of pages(base + '/commits?sha=' + tip + '&' + params, commit)) {
            for (const row of rows) {
              if (row.author?.id !== user.id) continue;
              const committedAt = row.commit.committer?.date;
              if (!committedAt) { warn('MISSING_DATE'); continue; }
              if (!inRange(committedAt)) continue;
              const subject = redactCommitSubject(row.commit.message.split(/[\r\n]/, 1)[0]!).slice(0, 500);
              const entry = { sha: row.sha, committedAt, subject };
              commits.push(entry);
              merge(entry);
            }
          }
          if (!report.warnings.includes('MISSING_DATE')) {
            await writeJsonAtomic(file, { checkedAt: report.checkedAt, commits }).catch(() => warn('CACHE_WRITE_FAILED'));
          }
        }
      }
      for await (const rows of pages(base + '/branches', branch)) {
        for (const row of rows) {
          const list = heads.get(row.commit.sha) ?? [];
          list.push(redactCommitSubject(row.name));
          heads.set(row.commit.sha, list);
        }
        for (const [tip, branches] of heads) {
          try {
            await scanTip(tip, branches);
            report.branchesScanned += branches.length;
          } catch (error) {
            if (!(error instanceof Error) || !['HTTP_404', 'HTTP_409', 'HTTP_422'].includes(error.message)) throw error;
            warn('BRANCH_UNAVAILABLE');
          }
        }
        heads.clear();
      }
      report.status = report.warnings.some(code => code !== 'CACHE_WRITE_FAILED') ? 'PARTIAL' : 'COMPLETE';
      for (const item of bySha.values()) {
        if (remaining <= 0 || Date.now() >= deadline) { warn('PR_LOOKUP_LIMIT'); break; }
        try {
          const pulls = z.array(z.object({ number: z.number().int().positive(),
            base: z.object({ repo: z.object({ id: z.number() }) }) }))
            .parse(await get(base + '/commits/' + item.sha + '/pulls?per_page=100'));
          item.pullRequests = pulls.filter(p => p.base.repo.id === repo.id)
            .map(p => 'https://github.com/' + name + '/pull/' + p.number).sort();
          if (pulls.length === 100) warn('PR_LOOKUP_LIMIT');
        } catch { warn('PR_LOOKUP_UNAVAILABLE'); break; }
      }
    } catch (error) {
      report.status = bySha.size || report.branchesScanned ? 'PARTIAL' : 'UNKNOWN';
      warn(error instanceof Error && /^(AUTH_REQUIRED|HTTP_\d{3}|LIMIT|RATE_LIMIT)$/.test(error.message)
        ? error.message : 'GITHUB_UNAVAILABLE');
    }
    for (const item of bySha.values()) {
      item.branches = [...new Set(item.branches)].sort();
      results.push(item);
    }
  }
  return { coverage, results: results.sort((a, b) => a.committedAt.localeCompare(b.committedAt) || a.sha.localeCompare(b.sha)) };
}
