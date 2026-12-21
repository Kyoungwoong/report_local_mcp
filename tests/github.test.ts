import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { saveConfig } from '../src/config/index.js';
import { createServer } from '../src/server.js';
import { getDailyActivity } from '../src/services/activity.js';
import { WeeklyService } from '../src/services/weekly.js';
import { DailyDraftService } from '../src/services/daily-log.js';
import { JsonEventStore } from '../src/storage/json-store.js';

const date = '2026-10-23';
const timezone = 'Asia/Seoul';
const user = { id: 7, login: 'dev' };
const sha = 'a'.repeat(40);
const other = 'b'.repeat(40);
const instant = '2026-10-22T15:00:00Z';
const row = { sha, author: user, commit: { message: 'fix token=private\nbody', committer: { date: instant } } };
const main = { name: 'main', commit: { sha } };
let directory: string;
let branches: typeof main[];
let fail: string;
const api = vi.fn(async (url: string, options: RequestInit) => {
  const { pathname, searchParams } = new URL(url);
  if (options.method !== 'GET' || options.redirect !== 'error') throw new Error('Unsafe request');
  if (pathname === '/user') return Response.json(user);
  if (pathname === '/repos/dev/project') return Response.json({ id: 42 });
  if (pathname.endsWith('/branches')) {
    const start = (Number(searchParams.get('page')) - 1) * 100;
    return Response.json(branches.slice(start, start + 100));
  }
  if (pathname.endsWith('/commits')) {
    if (searchParams.get('sha') === fail) return new Response('private', { status: 429 });
    if (searchParams.get('author') !== user.login) throw new Error('Missing author');
    if (fail === 'page' && searchParams.get('page') === '2') return new Response('', { status: 403 });
    if (fail === 'page') return Response.json(Array(100).fill(row));
    return Response.json([row, { ...row, sha: other, author: { ...user, id: 8 } },
      { ...row, sha: other, commit: { message: 'tomorrow', committer: { date: '2026-10-23T15:00:00Z' } } }]);
  }
  if (pathname.endsWith('/pulls')) return Response.json([{ number: 4, base: { repo: { id: 42 } } }]);
  return new Response('private', { status: 404 });
});

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'devlog-github-'));
  await saveConfig({ version: 1, timezone, repositories: [], githubRepositories: ['Dev/Project'] }, directory);
  branches = [main];
  fail = '';
  vi.stubEnv('LOCAL_DEVLOG_GITHUB_TOKEN', 'mock');
  vi.stubGlobal('fetch', api.mockClear());
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await rm(directory, { recursive: true, force: true });
});

describe('GitHub daily sources', () => {
  it('uses one history scan across weekly Git-only days and detects incomplete evidence', async () => {
    const service = new WeeklyService(directory);
    const { context } = await service.read(date);
    expect(context.days.map(d => [d.date, d.kind])).toEqual([[date, 'GIT'], ['2026-10-24', 'GIT']]);
    expect(api.mock.calls.filter(([url]) => new URL(url).pathname.endsWith('/commits'))).toHaveLength(1);
    const report = await service.save(date, timezone, 0, context.sourceFingerprint, {
      achievements: [{ text: 'Review', dates: [date] }], projects: [], problems: [], decisions: [],
      unfinished: [], nextWeek: [], interview: [],
    });
    expect(report.status).toBe('PENDING');
    branches.push({ name: 'topic', commit: { sha: other } });
    fail = other;
    const updated = await service.read(date);
    expect(updated.context.unknownDates).toContain('2026-10-19');
    expect(updated.sourceChanged).toBe(true);
  });
  it('paginates branches, deduplicates shared history, filters author/date and caches safe fields', async () => {
    branches = Array.from({ length: 101 }, (_, i) => ({ name: 'feature/' + i, commit: { sha: i ? other : sha } }));
    const first = await getDailyActivity(date, directory);
    expect(first.activities).toHaveLength(1);
    expect(first.activities[0]).toMatchObject({ source: 'REMOTE_COMMIT', committedAt: instant,
      githubEvidence: [{ pullRequests: ['https://github.com/dev/project/pull/4'] }] });
    expect(first.activities[0]).not.toHaveProperty('attemptedAt');
    expect(first.activities[0]?.githubEvidence[0]?.branches).toHaveLength(101);
    expect(first.githubCoverage[0]).toMatchObject({ status: 'COMPLETE', branchesScanned: 101 });
    expect((await getDailyActivity(date, directory)).sourceFingerprint).toBe(first.sourceFingerprint);
    expect(api.mock.calls.filter(([url]) => url.includes('/commits?'))).toHaveLength(2);
    const cache = join(directory, 'github-cache');
    for (const file of await readdir(cache)) {
      expect(await readFile(join(cache, file), 'utf8')).not.toMatch(/private|body|mock/);
    }
  });

  it('keeps local attempts and independent repositories when remote lookup fails', async () => {
    await saveConfig({ version: 1, timezone, repositories: [], githubRepositories: ['missing/repo', 'dev/project'] }, directory);
    await new JsonEventStore(directory).append([{
      id: '1'.repeat(64), repositoryId: '2'.repeat(64), repositoryName: 'project', repositoryPath: join(directory, 'missing'),
      remoteUrl: 'git@github.com:Dev/project.git', remoteName: 'origin', recordedAt: instant,
      localRef: 'refs/heads/main', remoteRef: 'refs/heads/main', localSha: sha, remoteSha: '0'.repeat(40),
      commits: [{ sha, subject: 'fix', authorName: 'dev' }], commitsTruncated: false,
    }]);
    branches.push({ name: 'topic', commit: { sha: other } });
    fail = other;
    const result = await getDailyActivity(date, directory);
    expect(result.githubCoverage.map(r => r.status)).toEqual(['UNKNOWN', 'PARTIAL']);
    expect(result.githubCoverage[1]?.warnings).toContain('RATE_LIMIT');
    expect(result.activities).toHaveLength(1);
    expect(result.activities[0]).toMatchObject({ source: 'LOCAL_PUSH_ATTEMPT', githubEvidence: [{ sha }],
      verification: { status: 'UNKNOWN' } });
  });

  it('keeps partial pages without marking incomplete history as cached', async () => {
    fail = 'page';
    const result = await getDailyActivity(date, directory);
    expect(result.githubCoverage[0]).toMatchObject({ status: 'PARTIAL', warnings: ['HTTP_403'] });
    expect(result.activities).toHaveLength(1);
    fail = '';
    expect((await getDailyActivity(date, directory)).githubCoverage[0]?.status).toBe('COMPLETE');
  });

  it('accepts remote-only MCP sources and detects branch changes before approval', async () => {
    const server = createServer(directory);
    const client = new Client({ name: 'test', version: '1' });
    const [left, right] = InMemoryTransport.createLinkedPair();
    await server.connect(right);
    await client.connect(left);
    try {
      const call = await client.callTool({ name: 'get_daily_activity', arguments: { date } });
      const result = await getDailyActivity(date, directory);
      expect(call.structuredContent?.sourceFingerprint).toBe(result.sourceFingerprint);
      const item = result.activities[0]!;
      const input = { workDate: date, timezone, summary: 'fix', nextActions: [], sourceFingerprint: result.sourceFingerprint,
        sourceEventIds: [item.eventId], workItems: [{ title: 'fix', details: '', repositoryId: item.repository.id,
          sourceEventIds: [item.eventId] }] };
      const drafts = new DailyDraftService(directory);
      const { draft } = await drafts.save(input);
      expect(draft.workItems[0]).toMatchObject({ verificationStatus: 'REMOTE_COMMIT', githubEvidence: [{ repository: 'dev/project' }] });
      branches = [{ ...main, name: 'topic' }];
      await expect(drafts.save(input)).rejects.toMatchObject({ code: 'SOURCE_CHANGED' });
      branches = [];
      const approved = await drafts.approve(draft.draftId, 1, 'MCP_ELICITATION');
      expect(approved.draft.approvalWarnings).toContain('SOURCE_CHANGED_AFTER_DRAFT');
      expect(approved.draft.workItems).toEqual(draft.workItems);
    } finally {
      await client.close();
      await server.close();
    }
  });
});

it.skipIf(process.env.RUN_GITHUB_INTEGRATION !== '1')('reads an explicitly selected GitHub repository', async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  const repo = process.env.GITHUB_TEST_REPOSITORY;
  if (!repo) throw new Error('Set GITHUB_TEST_REPOSITORY');
  await saveConfig({ version: 1, timezone, repositories: [], githubRepositories: [repo] }, directory);
  const result = await getDailyActivity(process.env.GITHUB_TEST_DATE ?? date, directory);
  expect(result.githubCoverage[0]?.status).toBe('COMPLETE');
}, 35_000);
