import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { isValidTimeZone, loadConfig } from '../config/index.js';
import { ApprovalMethodSchema, type ApprovalMethod } from '../drafts/types.js';
import { JsonEventStore, withFileLock, writeJsonAtomic } from '../storage/json-store.js';
import { activityForDates, dateInTimeZone, isCalendarDate } from './activity.js';
import { DailyDraftService } from './daily-log.js';

export const weekDate = z.string().refine(isCalendarDate);
const entry = z.object({ text: z.string().trim().min(1).max(2000), dates: z.array(weekDate).min(1).max(7) });
const section = z.array(entry).max(20);
export const weeklyContent = z.object({
  achievements: section, projects: section, problems: section, decisions: section,
  unfinished: section, nextWeek: section, interview: section,
}).refine(value => Object.values(value).some(rows => rows.length > 0), 'Empty report');
const headings = {
  achievements: '주요 성과', projects: '프로젝트별 진행', problems: '문제와 해결 과정',
  decisions: '설계 결정과 근거', unfinished: '미완료 작업', nextWeek: '다음 주 계획', interview: '면접 경험',
};
const revision = z.object({
  id: z.string().uuid(), version: z.number().int().positive(), weekStart: weekDate, weekEnd: weekDate,
  timezone: z.string().refine(isValidTimeZone), sourceFingerprint: z.string().length(64),
  sources: z.array(z.union([
    z.object({ date: weekDate, draftId: z.string().uuid(), version: z.number().int().positive(),
      kind: z.enum(['APPROVED', 'PENDING']).default('APPROVED') }),
    z.object({ date: weekDate, kind: z.literal('GIT'), eventIds: z.array(z.string()).min(1), fingerprint: z.string().length(64) }),
  ])).min(1),
  warnings: z.array(z.string()),
  content: weeklyContent, savedAt: z.string().datetime(),
  status: z.enum(['PENDING', 'APPROVED']), approvedAt: z.string().datetime().optional(),
  approvalMethod: ApprovalMethodSchema.optional(),
}).refine(r => r.status === 'APPROVED' ? !!r.approvedAt && !!r.approvalMethod : !r.approvedAt && !r.approvalMethod);
export type WeeklyReport = z.infer<typeof revision>;
export function hash(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export function renderWeekly(report: WeeklyReport) {
  const lines = [report.weekStart + ' ~ ' + report.weekEnd + ' (' + report.timezone + ')',
    '승인 일지 ' + report.sources.filter(s => s.kind === 'APPROVED').length + '일 / 7일',
    ...report.warnings.map(w => '- 확인 필요: ' + w)];
  for (const [key, heading] of Object.entries(headings)) {
    const rows = report.content[key as keyof typeof headings];
    lines.push('', '## ' + heading, ...rows.map(row => '- ' + row.text + ' (' + row.dates.join(', ') + ')'));
    if (!rows.length) lines.push('근거 부족');
  }
  return lines.join('\n');
}

export async function weeklySources(directory: string, date: string, timezone?: string) {
  const config = await loadConfig(directory);
  const zone = timezone ?? config.timezone;
  const monday = new Date(weekDate.parse(date) + 'T00:00:00Z');
  monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
  const dates = Array.from({ length: 7 }, (_, i) => new Date(monday.getTime() + i * 86400000).toISOString().slice(0, 10));
  const drafts = (await new DailyDraftService(directory).list({ timezone: zone }))
    .filter(d => dates.includes(d.workDate) && d.status !== 'REJECTED');
  const today = dateInTimeZone(new Date().toISOString(), zone);
  const gaps = dates.filter(day => day <= today && !drafts.some(d => d.workDate === day));
  const git = await activityForDates(gaps, directory, zone, config.githubRepositories ?? []);
  const githubCoverage = git[0]?.githubCoverage ?? [];
  const incomplete = githubCoverage.filter(repo => repo.status !== 'COMPLETE');
  const sources: WeeklyReport['sources'] = drafts.map(d => ({ date: d.workDate, draftId: d.draftId,
    version: d.version, kind: d.status === 'APPROVED' ? 'APPROVED' : 'PENDING' }));
  const names = new Map((await new JsonEventStore(directory).read()).map(e => [e.id, e.repositoryName]));
  const draftDays = drafts.map(d => ({
    date: d.workDate, kind: d.status, summary: d.summary, nextActions: d.nextActions,
    warnings: [...d.approvalWarnings, ...(d.status === 'PENDING' ? ['PENDING · 미승인 초안'] : [])],
    workItems: d.workItems.map(item => ({
      repository: item.githubEvidence?.[0]?.repository ?? item.sourceEventIds.map(id => names.get(id)).find(Boolean) ?? item.repositoryId,
      title: item.title, details: item.details, verification: item.verificationStatus,
    })),
  }));
  const gitDays = git.filter(day => day.activities.length).map(day => {
    const eventIds = day.activities.map(a => a.eventId);
    const fingerprint = hash(day.activities.map(a => [a.eventId, a.verification.status, a.commitsTruncated,
      a.source === 'REMOTE_COMMIT' ? a.branches : a.branch, a.commits.map(c => [c.sha, c.subject])]));
    sources.push({ date: day.date, kind: 'GIT', eventIds, fingerprint });
    return { date: day.date, kind: 'GIT', summary: '', nextActions: [],
      warnings: ['GIT · 일지 없이 수집된 근거. Push 성공이나 작업 시간은 추정할 수 없습니다.',
        ...(day.activities.some(a => a.commitsTruncated) ? ['COMMITS_TRUNCATED'] : [])],
      workItems: day.activities.map(a => ({
        repository: a.repository.name, eventId: a.eventId, verification: a.verification.status,
        title: a.source === 'REMOTE_COMMIT' ? 'GitHub 커밋' : '로컬 Push 시도',
        details: a.commits.map(c => c.subject).join('\n'), commits: a.commits.map(({ sha, subject }) => ({ sha, subject })),
        branches: a.source === 'REMOTE_COMMIT' ? a.branches : [a.branch],
      })),
    };
  });
  sources.sort((a, b) => a.date.localeCompare(b.date));
  const days = [...draftDays, ...gitDays].sort((a, b) => a.date.localeCompare(b.date));
  const warnings = days.flatMap(day => [
    ...day.warnings.map(code => day.date + ' ' + code),
    ...day.workItems.filter(item => ['UNCONFIRMED', 'UNKNOWN', 'REMOTE_MISMATCH'].includes(item.verification))
      .map(item => day.date + ' ' + item.repository + ' · 원격 미확인'),
  ]);
  warnings.push(...incomplete.map(repo => repo.repository + ' GitHub ' + repo.status));
  const projects = new Map<string, { date: string; title: string; verification: string }[]>();
  for (const day of days) {
    for (const item of day.workItems) {
      const items = projects.get(item.repository) ?? [];
      items.push({ date: day.date, title: item.title, verification: item.verification });
      projects.set(item.repository, items);
    }
  }
  // Keep v0.8.0 fingerprints for unchanged approved daily evidence.
  const evidence = sources.map(s => s.kind === 'APPROVED' ? { date: s.date, draftId: s.draftId, version: s.version } : s);
  const missingDates = dates.filter(date => !days.some(day => day.date === date));
  return { weekStart: dates[0]!, weekEnd: dates[6]!, timezone: zone, sources, days, warnings, githubCoverage,
    unknownDates: incomplete.length ? missingDates.filter(day => gaps.includes(day)) : [],
    projects: Array.from(projects, ([repository, items]) => ({ repository, items })),
    missingDates, sourceFingerprint: hash([zone, evidence, ...incomplete.map(r => [r.repository, r.status])]) };
}

export class WeeklyService {
  constructor(readonly directory: string) {}

  async read(date: string, timezone?: string) {
    const context = await weeklySources(this.directory, date, timezone);
    return this.history(context);
  }

  private async history(context: Awaited<ReturnType<typeof weeklySources>>) {
    const key = hash([context.weekStart, context.timezone]);
    const file = join(this.directory, 'weekly', key + '.json');
    const raw = await readFile(file, 'utf8').catch(error => {
      if (error.code === 'ENOENT') return '[]';
      throw error;
    });
    const revisions = z.array(revision).parse(JSON.parse(raw));
    if (revisions.some((r, i) => r.version !== i + 1 || r.id !== revisions[0]?.id ||
      r.weekStart !== context.weekStart || r.weekEnd !== context.weekEnd || r.timezone !== context.timezone ||
      (r.status === 'APPROVED' && i !== revisions.length - 1))) throw new Error('INVALID_WEEKLY_HISTORY');
    const report = revisions.at(-1);
    return { context, report, revisions, file, key, sourceChanged: !!report && report.sourceFingerprint !== context.sourceFingerprint };
  }

  async save(date: string, timezone: string, expectedVersion: number, sourceFingerprint: string,
    content: WeeklyReport['content']) {
    const { file, context } = await this.read(date, timezone);
    return withFileLock(file + '.lock', async () => {
      const { report, revisions } = await this.history(context);
      if (report?.status === 'APPROVED') throw new Error('WEEKLY_APPROVED');
      if ((report?.version ?? 0) !== expectedVersion) throw new Error('VERSION_CONFLICT');
      if (!context.sources.length) throw new Error('NO_WEEKLY_SOURCES');
      if (context.sourceFingerprint !== sourceFingerprint) throw new Error('SOURCE_CHANGED');
      const rows = Object.values(weeklyContent.parse(content)).flat();
      if (rows.some(row => row.dates.some(day => !context.sources.some(s => s.date === day)))) throw new Error('INVALID_SOURCE');
      const next = revision.parse({ ...context, content, version: expectedVersion + 1, id: report?.id ?? randomUUID(),
        status: 'PENDING', savedAt: new Date().toISOString() });
      await writeJsonAtomic(file, [...revisions, next]);
      return next;
    });
  }

  async approve(date: string, timezone: string, id: string, version: number, method: ApprovalMethod) {
    const { file, context } = await this.read(date, timezone);
    return withFileLock(file + '.lock', async () => {
      const { report, revisions, sourceChanged } = await this.history(context);
      if (!report || report.id !== id || report.version !== version) throw new Error('VERSION_CONFLICT');
      if (report.status === 'APPROVED') return report;
      if (sourceChanged) throw new Error('SOURCE_CHANGED');
      const approved = revision.parse({ ...report, status: 'APPROVED', approvalMethod: method, approvedAt: new Date().toISOString() });
      await writeJsonAtomic(file, [...revisions.slice(0, -1), approved]);
      return approved;
    });
  }
}
