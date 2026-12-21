import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { createServer } from '../src/server.js';
import { WeeklyService } from '../src/services/weekly.js';
import { WeeklyPublisher } from '../src/services/weekly-publisher.js';
import { writeJsonAtomic } from '../src/storage/json-store.js';

const date = '2027-01-03';
const timezone = 'Asia/Seoul';
const content = { achievements: [{ text: 'Implemented review', dates: [date] }], projects: [], problems: [],
  decisions: [], unfinished: [], nextWeek: [], interview: [] };
let directory: string;
let service: WeeklyService;
function daily(workDate: string, status = 'APPROVED', zone = timezone) {
  const draftId = randomUUID();
  const approved = status === 'APPROVED';
  const now = new Date().toISOString();
  const identity = { draftId, workDate, timezone: zone };
  return { ...identity, revisions: [{ ...identity, version: 1, status, summary: 'summary', nextActions: ['check'],
    workItems: [{ repositoryId: 'f'.repeat(64), sourceEventIds: ['a'.repeat(64)], title: 'Review',
      details: '', verificationStatus: 'UNCONFIRMED' }],
    sourceEventIds: ['a'.repeat(64)], sourceFingerprint: '1'.repeat(64), createdAt: now, updatedAt: now,
    approvedAt: approved ? now : null, approvedVersion: approved ? 1 : null,
    approvalMethod: approved ? 'MCP_ELICITATION' : null, approvalWarnings: [],
  }] };
}
const approved = daily(date);
async function seed(...records: ReturnType<typeof daily>[]) {
  await writeJsonAtomic(join(directory, 'drafts.json'), { version: 1, records });
}
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'weekly-'));
  service = new WeeklyService(directory);
});
afterEach(async () => { await rm(directory, { recursive: true, force: true }); });

it('isolates approved days by week and timezone across New Year', async () => {
  await seed(approved, daily('2026-12-28'), daily('2026-12-27'), daily('2027-01-04'),
    daily('2026-12-29', 'PENDING'), daily('2026-12-30', 'REJECTED'), daily(date, 'APPROVED', 'UTC'));
  const { context } = await service.read(date);
  expect(context.weekStart).toBe('2026-12-28');
  expect(context.weekEnd).toBe(date);
  expect(context.days.map(day => day.date)).toEqual(['2026-12-28', date]);
  expect(context.missingDates).toHaveLength(5);
  expect(context.projects[0]?.items).toHaveLength(2);
  expect(context.warnings).toHaveLength(2);
});

it('rejects unsupported claims, stale revisions and changed approval sources', async () => {
  await expect(service.save(date, timezone, 0, 'a'.repeat(64), content)).rejects.toThrow('NO_APPROVED_DAYS');
  await seed(approved);
  const { context } = await service.read(date);
  await expect(service.save(date, timezone, 0, context.sourceFingerprint, { ...content,
    decisions: [{ text: 'x', dates: ['2026-12-29'] }] })).rejects.toThrow('INVALID_SOURCE');
  const one = await service.save(date, timezone, 0, context.sourceFingerprint, content);
  await expect(service.save(date, timezone, 0, context.sourceFingerprint, content)).rejects.toThrow('VERSION_CONFLICT');
  await seed(approved, daily('2026-12-30'));
  await expect(service.approve(date, timezone, one.id, 1, 'MCP_ELICITATION')).rejects.toThrow('SOURCE_CHANGED');
  const next = await service.read(date);
  await service.save(date, timezone, 1, next.context.sourceFingerprint, content);
  await service.approve(date, timezone, one.id, 2, 'MCP_ELICITATION');
  expect((await service.read(date)).revisions).toHaveLength(2);
  await expect(service.save(date, timezone, 2, next.context.sourceFingerprint, content)).rejects.toThrow('WEEKLY_APPROVED');
});

it('requires approval, exact preview and consent and recovers an ambiguous Notion write', async () => {
  await seed(approved);
  const { context } = await service.read(date);
  const { id } = await service.save(date, timezone, 0, context.sourceFingerprint, content);
  const pages: string[] = [];
  const createPage = vi.fn(async () => { pages.push('page'); throw new Error('lost response'); });
  const publisher = new WeeklyPublisher(service, async () => ({ target: 'test', api: {
    retrieveDataSource: async () => ({ id: 'test', title: 'Weekly Reports', properties: {
      Name: { id: 'n', type: 'title' }, 'Local ID': { id: 'i', type: 'rich_text' }, 'Week Start': { id: 'w', type: 'date' },
    } }), queryDataSource: async () => [...pages], createPage,
  } }));
  const args = [date, timezone, id, 1] as const;
  await expect(publisher.preview(...args)).rejects.toThrow('APPROVAL_REQUIRED');
  await service.approve(...args, 'MCP_ELICITATION');
  const { previewFingerprint } = await publisher.preview(...args);
  await expect(publisher.publish(...args, previewFingerprint, false)).rejects.toThrow('PUBLICATION_NOT_AUTHORIZED');
  await expect(publisher.publish(...args, 'stale', true)).rejects.toThrow('PREVIEW_MISMATCH');
  await expect(publisher.publish(...args, previewFingerprint, true)).rejects.toThrow('lost response');
  await expect(publisher.publish(...args, previewFingerprint, true)).resolves.toMatchObject({ status: 'SYNCED', reused: true });
  await publisher.publish(...args, previewFingerprint, true);
  expect(createPage).toHaveBeenCalledOnce();
});

it('exposes a structured MCP workflow and refuses implicit consent', async () => {
  await seed(approved);
  const server = createServer(directory);
  const client = new Client({ name: 'weekly-test', version: '1' });
  const [left, right] = InMemoryTransport.createLinkedPair();
  await server.connect(right);
  await client.connect(left);
  const call = (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: args });
  try {
    expect((await call('get_weekly_review', { date: '2027-02-31' })).isError).toBe(true);
    const context = (await call('get_weekly_review', { date })).structuredContent!;
    const saved = (await call('save_weekly_review', { date, timezone, expectedVersion: 0,
      sourceFingerprint: context.sourceFingerprint, content })).structuredContent!;
    expect(saved.markdown).toContain('면접 경험');
    const report = (await service.read(date)).report!;
    const args = { date, timezone, id: report.id, version: 1 };
    expect((await call('approve_weekly_review', args)).structuredContent?.code).toBe('INVALID_CONFIRMATION');
    expect((await call('approve_weekly_review', { ...args, confirmation: saved.approvalPhrase })).isError).toBe(false);
  } finally { await client.close(); await server.close(); }
});
