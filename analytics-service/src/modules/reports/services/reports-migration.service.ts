import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ReportSeries, ReportSeriesDocument } from '../schemas/report-series.schema';
import { Report, ReportDocument } from '../schemas/report.schema';

export interface LegacyReportHeader {
  _id: unknown;
  projectId?: unknown;
  seriesId?: unknown;
  version?: unknown;
  previousReportId?: unknown;
  createdAt?: unknown;
  snapshot?: {
    scope?: unknown;
    dateRange?: unknown;
  } | null;
}

export interface PlannedReportMigrationPatch {
  _id: unknown;
  set: Record<string, unknown>;
}

export interface PlannedSeriesPersistedLink {
  childReportId: string;
  parentReportId: string;
}

export interface PlannedSeriesHighWaterMark {
  projectId: string;
  seriesId: string;
  lastVersion: number;
  persistedLinks?: PlannedSeriesPersistedLink[];
}

export interface LegacyReportMigrationPlan {
  reportPatches: PlannedReportMigrationPatch[];
  seriesHighWaterMarks: PlannedSeriesHighWaterMark[];
}

export interface MigrationExecutionResult {
  scannedReportsCount: number;
  modifiedReportsCount: number;
  syncedSeriesCount: number;
}

export interface ReportBulkUpdateOperation {
  updateOne: {
    filter: { _id: unknown };
    update: { $set: Record<string, unknown> };
  };
}

function toTimestampMs(value: unknown): number {
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : 0;
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const ms = new Date(value).getTime();
    return Number.isFinite(ms) ? ms : 0;
  }
  return 0;
}

function normalizeNonEmptyString(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (
    typeof value === 'object' &&
    value !== null &&
    'toHexString' in value &&
    typeof (value as { toHexString?: unknown }).toHexString === 'function'
  ) {
    return (value as { toHexString(): string }).toHexString();
  }
  return null;
}

function toDocIdString(value: unknown): string {
  return normalizeNonEmptyString(value) ?? String(value);
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1;
}

function compareChronological(a: LegacyReportHeader, b: LegacyReportHeader): number {
  const timeDiff = toTimestampMs(a.createdAt) - toTimestampMs(b.createdAt);
  if (timeDiff !== 0) return timeDiff;
  return toDocIdString(a._id).localeCompare(toDocIdString(b._id));
}

function tryAssignWithKeptVersions(
  orderedDocs: readonly LegacyReportHeader[],
  orderIndexById: ReadonlyMap<string, number>,
  parentInSeries: ReadonlyMap<string, string>,
  childrenInSeries: ReadonlyMap<string, readonly string[]>,
  keptVersions: ReadonlyMap<string, number>,
): Map<string, number> | null {
  const upperBound = new Map<string, number>();
  for (const doc of orderedDocs) {
    const id = toDocIdString(doc._id);
    upperBound.set(id, keptVersions.get(id) ?? Number.POSITIVE_INFINITY);
  }

  for (let i = orderedDocs.length - 1; i >= 0; i -= 1) {
    const id = toDocIdString(orderedDocs[i]._id);
    const currentUpper = upperBound.get(id)!;
    if (currentUpper < 1) {
      return null;
    }
    const pinned = keptVersions.get(id);
    if (pinned !== undefined && pinned > currentUpper) {
      return null;
    }
    const parentId = parentInSeries.get(id);
    if (parentId !== undefined) {
      const parentUpper = upperBound.get(parentId)!;
      const impliedParentUpper = currentUpper - 1;
      if (impliedParentUpper < parentUpper) {
        upperBound.set(parentId, impliedParentUpper);
      }
    }
  }

  const compareReady = (aId: string, bId: string): number => {
    const ua = upperBound.get(aId)!;
    const ub = upperBound.get(bId)!;
    if (ua !== ub) {
      return ua < ub ? -1 : 1;
    }
    return (orderIndexById.get(aId) ?? 0) - (orderIndexById.get(bId) ?? 0);
  };

  const assigned = new Map<string, number>();
  const usedVersions = new Set<number>(keptVersions.values());
  const ready: string[] = [];

  for (const doc of orderedDocs) {
    const id = toDocIdString(doc._id);
    if (!parentInSeries.has(id)) {
      ready.push(id);
    }
  }
  ready.sort(compareReady);

  while (ready.length > 0) {
    const id = ready.shift()!;
    const parentId = parentInSeries.get(id);
    const minAllowed = parentId !== undefined ? assigned.get(parentId)! + 1 : 1;
    const maxAllowed = upperBound.get(id)!;

    const pinned = keptVersions.get(id);
    if (pinned !== undefined) {
      if (pinned < minAllowed || pinned > maxAllowed) {
        return null;
      }
      assigned.set(id, pinned);
    } else {
      let candidate = Math.max(1, minAllowed);
      while (usedVersions.has(candidate)) {
        candidate += 1;
      }
      if (candidate > maxAllowed) {
        return null;
      }
      assigned.set(id, candidate);
      usedVersions.add(candidate);
    }

    const childIds = childrenInSeries.get(id) ?? [];
    if (childIds.length > 0) {
      for (const childId of childIds) {
        ready.push(childId);
      }
      ready.sort(compareReady);
    }
  }

  if (assigned.size !== orderedDocs.length) {
    return null;
  }

  return assigned;
}

function assignSeriesVersions(
  orderedDocs: readonly LegacyReportHeader[],
  rawParentInSeries: ReadonlyMap<string, string>,
): Map<string, number> {
  const orderIndexById = new Map<string, number>();
  orderedDocs.forEach((doc, idx) => {
    orderIndexById.set(toDocIdString(doc._id), idx);
  });

  const parentInSeries = new Map<string, string>();
  const childrenInSeries = new Map<string, string[]>();
  for (const doc of orderedDocs) {
    childrenInSeries.set(toDocIdString(doc._id), []);
  }
  for (const doc of orderedDocs) {
    const id = toDocIdString(doc._id);
    const rawParent = rawParentInSeries.get(id);
    if (
      rawParent !== undefined &&
      (orderIndexById.get(rawParent) ?? Number.POSITIVE_INFINITY) < orderIndexById.get(id)!
    ) {
      parentInSeries.set(id, rawParent);
      childrenInSeries.get(rawParent)!.push(id);
    }
  }

  const existingMap = new Map<string, number>();
  const seenExisting = new Set<number>();
  let allAlreadyValid = true;

  for (const doc of orderedDocs) {
    const id = toDocIdString(doc._id);
    if (!isPositiveInteger(doc.version) || seenExisting.has(doc.version)) {
      allAlreadyValid = false;
      break;
    }
    const parentId = parentInSeries.get(id);
    if (parentId !== undefined && existingMap.get(parentId)! >= doc.version) {
      allAlreadyValid = false;
      break;
    }
    existingMap.set(id, doc.version);
    seenExisting.add(doc.version);
  }

  if (allAlreadyValid) {
    return existingMap;
  }

  const keptVersions = new Map<string, number>();
  const keptValues = new Set<number>();

  for (const doc of orderedDocs) {
    const id = toDocIdString(doc._id);
    if (!isPositiveInteger(doc.version) || keptValues.has(doc.version)) {
      continue;
    }
    const candidateKept = new Map(keptVersions);
    candidateKept.set(id, doc.version);
    if (
      tryAssignWithKeptVersions(
        orderedDocs,
        orderIndexById,
        parentInSeries,
        childrenInSeries,
        candidateKept,
      ) !== null
    ) {
      keptVersions.set(id, doc.version);
      keptValues.add(doc.version);
    }
  }

  return tryAssignWithKeptVersions(
    orderedDocs,
    orderIndexById,
    parentInSeries,
    childrenInSeries,
    keptVersions,
  )!;
}

export function planLegacyReportMigration(
  rawHeaders: readonly LegacyReportHeader[],
): LegacyReportMigrationPlan {
  const byProject = new Map<string, LegacyReportHeader[]>();
  for (const header of rawHeaders) {
    const projectKey = normalizeNonEmptyString(header.projectId) ?? '';
    const bucket = byProject.get(projectKey);
    if (bucket) {
      bucket.push(header);
    } else {
      byProject.set(projectKey, [header]);
    }
  }

  const reportPatches: PlannedReportMigrationPatch[] = [];
  const seriesHighWaterMarks: PlannedSeriesHighWaterMark[] = [];

  for (const [projectKey, projectDocs] of byProject.entries()) {
    const docById = new Map<string, LegacyReportHeader>();
    for (const doc of projectDocs) {
      docById.set(toDocIdString(doc._id), doc);
    }

    const neighbors = new Map<string, Set<string>>();
    for (const doc of projectDocs) {
      neighbors.set(toDocIdString(doc._id), new Set());
    }
    for (const doc of projectDocs) {
      const id = toDocIdString(doc._id);
      const prevId = normalizeNonEmptyString(doc.previousReportId);
      if (!prevId || prevId === id) continue;
      const parent = docById.get(prevId);
      if (!parent) continue;

      const docSeries = normalizeNonEmptyString(doc.seriesId);
      const parentSeries = normalizeNonEmptyString(parent.seriesId);
      if (docSeries && parentSeries && docSeries !== parentSeries) {
        continue;
      }
      neighbors.get(id)!.add(prevId);
      neighbors.get(prevId)!.add(id);
    }

    const resolvedSeriesById = new Map<string, string>();
    const visited = new Set<string>();

    const sortedProjectDocs = [...projectDocs].sort(compareChronological);
    for (const startDoc of sortedProjectDocs) {
      const startId = toDocIdString(startDoc._id);
      if (visited.has(startId)) continue;

      const component: LegacyReportHeader[] = [];
      const queue: string[] = [startId];
      visited.add(startId);

      while (queue.length > 0) {
        const currId = queue.shift()!;
        const currDoc = docById.get(currId)!;
        component.push(currDoc);
        for (const nextId of neighbors.get(currId) ?? []) {
          if (!visited.has(nextId)) {
            visited.add(nextId);
            queue.push(nextId);
          }
        }
      }

      component.sort(compareChronological);
      let sharedSeriesId: string | null = null;
      for (const member of component) {
        const existingSeries = normalizeNonEmptyString(member.seriesId);
        if (existingSeries) {
          sharedSeriesId = existingSeries;
          break;
        }
      }
      if (!sharedSeriesId) {
        sharedSeriesId = toDocIdString(component[0]._id);
      }

      for (const member of component) {
        const memberId = toDocIdString(member._id);
        const explicit = normalizeNonEmptyString(member.seriesId);
        resolvedSeriesById.set(memberId, explicit ?? sharedSeriesId);
      }
    }

    const bySeries = new Map<string, LegacyReportHeader[]>();
    for (const doc of sortedProjectDocs) {
      const seriesId = resolvedSeriesById.get(toDocIdString(doc._id))!;
      const list = bySeries.get(seriesId);
      if (list) {
        list.push(doc);
      } else {
        bySeries.set(seriesId, [doc]);
      }
    }

    for (const [seriesId, seriesDocs] of bySeries.entries()) {
      const seriesDocIds = new Set(seriesDocs.map((d) => toDocIdString(d._id)));
      const inDegree = new Map<string, number>();
      const children = new Map<string, string[]>();
      const rawParentInSeries = new Map<string, string>();

      for (const doc of seriesDocs) {
        const id = toDocIdString(doc._id);
        inDegree.set(id, 0);
        children.set(id, []);
      }

      for (const doc of seriesDocs) {
        const id = toDocIdString(doc._id);
        const prevId = normalizeNonEmptyString(doc.previousReportId);
        if (prevId && prevId !== id && seriesDocIds.has(prevId)) {
          rawParentInSeries.set(id, prevId);
          inDegree.set(id, 1);
          children.get(prevId)!.push(id);
        }
      }

      const orderedDocs: LegacyReportHeader[] = [];
      const ready = seriesDocs
        .filter((d) => inDegree.get(toDocIdString(d._id)) === 0)
        .sort(compareChronological);
      const emitted = new Set<string>();

      while (ready.length > 0) {
        const curr = ready.shift()!;
        const currId = toDocIdString(curr._id);
        if (emitted.has(currId)) continue;
        emitted.add(currId);
        orderedDocs.push(curr);

        for (const childId of children.get(currId) ?? []) {
          const nextDeg = (inDegree.get(childId) ?? 1) - 1;
          inDegree.set(childId, nextDeg);
          if (nextDeg === 0) {
            ready.push(docById.get(childId)!);
            ready.sort(compareChronological);
          }
        }
      }

      if (orderedDocs.length < seriesDocs.length) {
        for (const doc of [...seriesDocs].sort(compareChronological)) {
          const id = toDocIdString(doc._id);
          if (!emitted.has(id)) {
            emitted.add(id);
            orderedDocs.push(doc);
          }
        }
      }

      const assignedVersion = assignSeriesVersions(orderedDocs, rawParentInSeries);

      let maxSeriesVersion = 1;
      const persistedLinks: PlannedSeriesPersistedLink[] = [];
      for (const doc of orderedDocs) {
        const id = toDocIdString(doc._id);
        const targetVersion = assignedVersion.get(id)!;
        maxSeriesVersion = Math.max(maxSeriesVersion, targetVersion);

        const setFields: Record<string, unknown> = {};
        if (doc.seriesId !== seriesId) {
          setFields.seriesId = seriesId;
        }
        if (doc.version !== targetVersion) {
          setFields.version = targetVersion;
        }
        const normalizedPrev = normalizeNonEmptyString(doc.previousReportId);
        if (doc.previousReportId !== normalizedPrev) {
          setFields.previousReportId = normalizedPrev;
        }
        if (normalizedPrev) {
          persistedLinks.push({
            childReportId: id,
            parentReportId: normalizedPrev,
          });
        }
        if (
          doc.snapshot &&
          typeof doc.snapshot === 'object' &&
          !normalizeNonEmptyString(doc.snapshot.scope)
        ) {
          setFields['snapshot.scope'] = doc.snapshot.dateRange ? 'DATE_RANGE' : 'ALL';
        }

        if (Object.keys(setFields).length > 0) {
          reportPatches.push({ _id: doc._id, set: setFields });
        }
      }

      if (projectKey) {
        seriesHighWaterMarks.push({
          projectId: projectKey,
          seriesId,
          lastVersion: maxSeriesVersion,
          persistedLinks,
        });
      }
    }
  }

  return { reportPatches, seriesHighWaterMarks };
}

export function buildCollisionFreeReportBulkOps(
  headers: readonly LegacyReportHeader[],
  reportPatches: readonly PlannedReportMigrationPatch[],
): ReportBulkUpdateOperation[] {
  if (reportPatches.length === 0) {
    return [];
  }

  const headerById = new Map<string, LegacyReportHeader>();
  let maxObservedVersion = 1;
  for (const h of headers) {
    headerById.set(toDocIdString(h._id), h);
    if (typeof h.version === 'number' && Number.isFinite(h.version)) {
      maxObservedVersion = Math.max(maxObservedVersion, Math.trunc(h.version));
    }
  }
  for (const p of reportPatches) {
    if (typeof p.set.version === 'number' && Number.isFinite(p.set.version)) {
      maxObservedVersion = Math.max(maxObservedVersion, Math.trunc(p.set.version));
    }
  }

  const makeSlotKey = (projectId: unknown, seriesId: unknown, version: unknown): string =>
    JSON.stringify([projectId ?? null, seriesId ?? null, version ?? null]);

  const ops: ReportBulkUpdateOperation[] = [];

  interface MovingEntry {
    patch: PlannedReportMigrationPatch;
    projectVal: unknown;
    targetSeriesVal: unknown;
    currentSlot: string;
    targetSlot: string;
    completed: boolean;
  }

  const moving: MovingEntry[] = [];
  for (const patch of reportPatches) {
    const doc = headerById.get(toDocIdString(patch._id));
    const projectVal = doc?.projectId ?? null;
    const oldSeriesVal = doc?.seriesId ?? null;
    const oldVersionVal = doc?.version ?? null;
    const targetSeriesVal = patch.set.seriesId !== undefined ? patch.set.seriesId : oldSeriesVal;
    const targetVersionVal = patch.set.version !== undefined ? patch.set.version : oldVersionVal;

    const currentSlot = makeSlotKey(projectVal, oldSeriesVal, oldVersionVal);
    const targetSlot = makeSlotKey(projectVal, targetSeriesVal, targetVersionVal);

    if (currentSlot === targetSlot) {
      ops.push({
        updateOne: {
          filter: { _id: patch._id },
          update: { $set: patch.set },
        },
      });
    } else {
      moving.push({
        patch,
        projectVal,
        targetSeriesVal,
        currentSlot,
        targetSlot,
        completed: false,
      });
    }
  }

  const slotOccupantCount = new Map<string, number>();
  for (const entry of moving) {
    slotOccupantCount.set(
      entry.currentSlot,
      (slotOccupantCount.get(entry.currentSlot) ?? 0) + 1,
    );
  }

  const releaseSlot = (slot: string): void => {
    const prev = slotOccupantCount.get(slot) ?? 0;
    if (prev <= 1) {
      slotOccupantCount.delete(slot);
    } else {
      slotOccupantCount.set(slot, prev - 1);
    }
  };

  let nextTempVersion = maxObservedVersion + 1_000_000;
  let remaining = moving.length;

  while (remaining > 0) {
    let progressed = false;

    for (const entry of moving) {
      if (entry.completed) continue;
      if (!slotOccupantCount.has(entry.targetSlot)) {
        ops.push({
          updateOne: {
            filter: { _id: entry.patch._id },
            update: { $set: entry.patch.set },
          },
        });
        releaseSlot(entry.currentSlot);
        entry.completed = true;
        remaining -= 1;
        progressed = true;
      }
    }

    if (!progressed && remaining > 0) {
      const cycleEntry = moving.find((e) => !e.completed)!;
      nextTempVersion += 1;
      const tempSet: Record<string, unknown> = {
        ...(cycleEntry.patch.set.seriesId !== undefined
          ? { seriesId: cycleEntry.patch.set.seriesId }
          : {}),
        version: nextTempVersion,
      };
      const tempSlot = makeSlotKey(
        cycleEntry.projectVal,
        cycleEntry.targetSeriesVal,
        nextTempVersion,
      );

      ops.push({
        updateOne: {
          filter: { _id: cycleEntry.patch._id },
          update: { $set: tempSet },
        },
      });

      releaseSlot(cycleEntry.currentSlot);
      cycleEntry.currentSlot = tempSlot;
      slotOccupantCount.set(tempSlot, (slotOccupantCount.get(tempSlot) ?? 0) + 1);
    }
  }

  return ops;
}

@Injectable()
export class ReportsMigrationService implements OnModuleInit {
  private readonly logger = new Logger(ReportsMigrationService.name);

  constructor(
    @InjectModel(Report.name) private readonly reportModel: Model<ReportDocument>,
    @InjectModel(ReportSeries.name) private readonly seriesModel: Model<ReportSeriesDocument>,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.migrateAndSyncIndexes();
  }

  async migrateAndSyncIndexes(): Promise<MigrationExecutionResult> {
    await this.seriesModel.createIndexes();

    const headers = (await this.reportModel.collection
      .find(
        {},
        {
          projection: {
            _id: 1,
            projectId: 1,
            seriesId: 1,
            version: 1,
            previousReportId: 1,
            createdAt: 1,
            'snapshot.scope': 1,
            'snapshot.dateRange': 1,
          },
        },
      )
      .toArray()) as unknown as LegacyReportHeader[];

    const plan = planLegacyReportMigration(headers);

    let modifiedReportsCount = 0;
    if (plan.reportPatches.length > 0) {
      const bulkOps = buildCollisionFreeReportBulkOps(headers, plan.reportPatches);
      await this.reportModel.collection.bulkWrite(
        bulkOps.map((op) => ({
          updateOne: {
            filter: { _id: op.updateOne.filter._id as never },
            update: op.updateOne.update,
          },
        })),
        { ordered: true },
      );
      modifiedReportsCount = plan.reportPatches.length;
      this.logger.log(
        `Backfilled seriesId/version metadata on ${modifiedReportsCount} legacy report document(s).`,
      );
    }

    if (plan.seriesHighWaterMarks.length > 0) {
      const now = new Date();
      await this.seriesModel.collection.bulkWrite(
        plan.seriesHighWaterMarks.map((entry) => ({
          updateOne: {
            filter: { projectId: entry.projectId, seriesId: entry.seriesId },
            update: {
              $max: { lastVersion: entry.lastVersion },
              $setOnInsert: {
                createdAt: now,
                activeLinks: [],
                pendingDeletes: [],
                deletedReportIds: [],
              },
              $set: { updatedAt: now },
            },
            upsert: true,
          },
        })),
        { ordered: false },
      );

      const linkSyncOps = plan.seriesHighWaterMarks.flatMap((entry) =>
        (entry.persistedLinks ?? []).map((link) => ({
          updateOne: {
            filter: {
              projectId: entry.projectId,
              seriesId: entry.seriesId,
              'activeLinks.childReportId': { $ne: link.childReportId },
            },
            update: {
              $push: {
                activeLinks: {
                  linkId: `persisted:${link.childReportId}`,
                  parentReportId: link.parentReportId,
                  childReportId: link.childReportId,
                  createdAt: now,
                  expiresAt: null,
                },
              },
            },
          },
        })),
      );
      if (linkSyncOps.length > 0) {
        await this.seriesModel.collection.bulkWrite(linkSyncOps as never, { ordered: false });
      }
    }

    if (typeof this.seriesModel.collection?.find === 'function') {
      await this.reconcileSeriesLocksOnStartup(headers);
    }

    try {
      const existingIndexes = await this.reportModel.collection.indexes();
      const existingSeriesIdx = existingIndexes.find(
        (idx) => idx.name === 'projectId_1_seriesId_1_version_1',
      );
      if (existingSeriesIdx && existingSeriesIdx.unique !== true) {
        await this.reportModel.collection.dropIndex('projectId_1_seriesId_1_version_1');
      }
    } catch {
    }

    await this.reportModel.createIndexes();

    return {
      scannedReportsCount: headers.length,
      modifiedReportsCount,
      syncedSeriesCount: plan.seriesHighWaterMarks.length,
    };
  }

  private async reconcileSeriesLocksOnStartup(headers: LegacyReportHeader[]): Promise<void> {
    const existingReportIdsByProject = new Map<string, Set<string>>();
    for (const h of headers) {
      const projectId = normalizeNonEmptyString(h.projectId);
      if (!projectId || h._id === undefined || h._id === null) continue;
      let set = existingReportIdsByProject.get(projectId);
      if (!set) {
        set = new Set<string>();
        existingReportIdsByProject.set(projectId, set);
      }
      set.add(toDocIdString(h._id));
    }

    const rawSeriesDocs = (await this.seriesModel.collection.find({}).toArray()) as Array<{
      projectId?: unknown;
      seriesId?: unknown;
      activeLinks?: Array<{
        linkId?: unknown;
        parentReportId?: unknown;
        childReportId?: unknown;
        expiresAt?: unknown;
      }>;
      pendingDeletes?: Array<{
        lockId?: unknown;
        reportId?: unknown;
        expiresAt?: unknown;
      }>;
      deletedReportIds?: unknown[];
    }>;

    const multiInstance = process.env.ANALYTICS_MULTI_INSTANCE === 'true';
    const nowEpoch = Date.now();
    const now = new Date(nowEpoch);

    const shouldReclaim = (expiresAt: unknown): boolean => {
      if (!multiInstance) return true;
      if (!expiresAt) return true;
      const ts =
        expiresAt instanceof Date
          ? expiresAt.getTime()
          : new Date(expiresAt as string | number).getTime();
      if (Number.isNaN(ts)) return true;
      return nowEpoch >= ts;
    };

    const repairOps: Array<{
      updateOne: {
        filter: Record<string, unknown>;
        update: Record<string, unknown>;
      };
    }> = [];

    for (const sDoc of rawSeriesDocs) {
      const projectId = normalizeNonEmptyString(sDoc.projectId);
      const seriesId = normalizeNonEmptyString(sDoc.seriesId);
      if (!projectId || !seriesId) continue;

      const projReports = existingReportIdsByProject.get(projectId) ?? new Set<string>();
      const activeLinks = Array.isArray(sDoc.activeLinks) ? sDoc.activeLinks : [];
      const pendingDeletes = Array.isArray(sDoc.pendingDeletes) ? sDoc.pendingDeletes : [];
      const deletedReportIds = Array.isArray(sDoc.deletedReportIds) ? sDoc.deletedReportIds : [];

      for (const link of activeLinks) {
        if (link.childReportId === null || link.childReportId === undefined) {
          const linkId = normalizeNonEmptyString(link.linkId);
          if (linkId && shouldReclaim(link.expiresAt)) {
            repairOps.push({
              updateOne: {
                filter: { projectId, seriesId },
                update: {
                  $pull: { activeLinks: { linkId, childReportId: null } },
                  $set: { updatedAt: now },
                },
              },
            });
          }
        } else {
          const childId = toDocIdString(link.childReportId);
          if (!projReports.has(childId)) {
            repairOps.push({
              updateOne: {
                filter: { projectId, seriesId },
                update: {
                  $addToSet: { deletedReportIds: childId },
                  $pull: { activeLinks: { childReportId: childId } },
                  $set: { updatedAt: now },
                },
              },
            });
          }
        }
      }

      const keptPendingIds = new Set<string>();
      for (const pd of pendingDeletes) {
        const lockId = normalizeNonEmptyString(pd.lockId);
        const reportId = normalizeNonEmptyString(pd.reportId);
        if (!lockId || !reportId) continue;

        if (!shouldReclaim(pd.expiresAt)) {
          keptPendingIds.add(reportId);
          continue;
        }

        if (projReports.has(reportId)) {
          repairOps.push({
            updateOne: {
              filter: { projectId, seriesId },
              update: {
                $pull: { pendingDeletes: { lockId } },
                $set: { updatedAt: now },
              },
            },
          });
        } else {
          repairOps.push({
            updateOne: {
              filter: { projectId, seriesId },
              update: {
                $addToSet: { deletedReportIds: reportId },
                $pull: {
                  pendingDeletes: { lockId },
                  activeLinks: { childReportId: reportId },
                },
                $set: { updatedAt: now },
              },
            },
          });
        }
      }

      for (const rawDelId of deletedReportIds) {
        const delId = toDocIdString(rawDelId);
        if (!keptPendingIds.has(delId) && projReports.has(delId)) {
          repairOps.push({
            updateOne: {
              filter: { projectId, seriesId, 'pendingDeletes.reportId': { $ne: delId } },
              update: {
                $pull: { deletedReportIds: delId },
                $set: { updatedAt: now },
              },
            },
          });
        }
      }
    }

    if (repairOps.length > 0) {
      await this.seriesModel.collection.bulkWrite(repairOps as never, { ordered: true });
      this.logger.log(`Reconciled ${repairOps.length} stale series lock entry/entries on startup.`);
    }
  }
}
