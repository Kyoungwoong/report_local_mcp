import { readFile, unlink } from 'node:fs/promises';
import { z } from 'zod';
import { NotionAdapterError, SdkNotionApi, type NotionApi } from '../adapters/notion.js';
import { weeklyNotionConfig } from '../config/notion.js';
import { withFileLock, writeJsonAtomic } from '../storage/json-store.js';
import { hash, renderWeekly, type WeeklyService } from './weekly.js';

const receipt = z.object({ fingerprint: z.string(), pageId: z.string().optional() });
type Target = { target: string; api: Pick<NotionApi, 'retrieveDataSource' | 'queryDataSource' | 'createPage'> };
async function connect(): Promise<Target> {
  const { token, target } = await weeklyNotionConfig();
  return { target, api: new SdkNotionApi(token, undefined, 1) };
}

export class WeeklyPublisher {
  constructor(private service: WeeklyService, private connection = connect) {}

  private async prepare(date: string, timezone: string, id: string, version: number) {
    const { report, key, file, sourceChanged } = await this.service.read(date, timezone);
    if (report?.status !== 'APPROVED') throw new Error('APPROVAL_REQUIRED');
    if (report.id !== id || report.version !== version) throw new Error('VERSION_CONFLICT');
    const { target, api } = await this.connection();
    const { properties, title } = await api.retrieveDataSource(target);
    if (properties.Name?.type !== 'title' || properties['Week Start']?.type !== 'date'
      || properties['Local ID']?.type !== 'rich_text') throw new Error('WEEKLY_SCHEMA_MISMATCH');
    const page = { target, title, id, version, weekStart: report.weekStart, timezone,
      localId: 'weekly:' + key, name: '주간 개발 회고 | ' + report.weekStart + ' ~ ' + report.weekEnd,
      markdown: renderWeekly(report) };
    const fingerprint = hash(page);
    const path = file + '.publication.json';
    const state = await readFile(path, 'utf8').then(text => receipt.parse(JSON.parse(text))).catch(error => {
      if (error.code === 'ENOENT') return undefined;
      throw error;
    });
    const ids = await api.queryDataSource(target, 'Local ID', page.localId);
    if (ids.length > 1 || (ids.length && !state) || (state && state.fingerprint !== fingerprint)
      || (state?.pageId && state.pageId !== ids[0])) throw new Error('WEEKLY_PUBLICATION_CONFLICT');
    return { api, path, state, fingerprint, preview: { ...page, sourceChanged, pageId: ids[0],
      previewFingerprint: hash([fingerprint, sourceChanged]), status: ids.length ? 'EXISTING' : state ? 'UNCERTAIN' : 'CREATE' } };
  }

  async preview(date: string, timezone: string, id: string, version: number) {
    return (await this.prepare(date, timezone, id, version)).preview;
  }

  async publish(date: string, timezone: string, id: string, version: number, previewFingerprint: string, authorized: boolean) {
    if (!authorized) throw new Error('PUBLICATION_NOT_AUTHORIZED');
    const { api, path, state, fingerprint, preview } = await this.prepare(date, timezone, id, version);
    if (previewFingerprint !== preview.previewFingerprint) throw new Error('PREVIEW_MISMATCH');
    let pageId = preview.pageId;
    if (!pageId) {
      // Reserve before the network call. An uncertain write must be reconciled, never blindly retried.
      await withFileLock(path + '.lock', async () => {
        if (state) throw new Error('WEEKLY_WRITE_UNCERTAIN');
        const existing = await readFile(path).catch(error => {
          if (error.code !== 'ENOENT') throw error;
        });
        if (existing) throw new Error('WEEKLY_WRITE_UNCERTAIN');
        await writeJsonAtomic(path, { fingerprint });
      });
      pageId = await api.createPage({
        parent: { type: 'data_source_id', data_source_id: preview.target },
        properties: {
          Name: { title: [{ text: { content: preview.name } }] },
          'Week Start': { date: { start: preview.weekStart } },
          'Local ID': { rich_text: [{ text: { content: preview.localId } }] },
        },
        markdown: preview.markdown,
      }).catch(async error => {
        if (error instanceof NotionAdapterError && ['RATE_LIMITED', 'AUTHENTICATION_FAILED', 'OBJECT_NOT_FOUND'].includes(error.code)) {
          await unlink(path);
        }
        throw error;
      });
    }
    await writeJsonAtomic(path, { fingerprint, pageId });
    return { status: 'SYNCED', pageId, reused: !!preview.pageId };
  }
}
