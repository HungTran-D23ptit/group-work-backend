export const ACTIVITY_SOURCES = ['WORKSPACE', 'WORK', 'ASSESSMENT'] as const;
export type ActivitySource = (typeof ACTIVITY_SOURCES)[number];

export const NOTIFICATION_TARGET_TYPES = [
  'TASK',
  'TASK_RESULT',
  'REQUIREMENT',
  'EVIDENCE',
  'DOCUMENT',
] as const;
export type NotificationTargetType = (typeof NOTIFICATION_TARGET_TYPES)[number];

export const ACTIVITY_ENTITY_TYPES = [
  'PROJECT',
  'MEMBER',
  'REPORT',
  ...NOTIFICATION_TARGET_TYPES,
] as const;
export type ActivityEntityType = (typeof ACTIVITY_ENTITY_TYPES)[number];

export type ActivityMetadataValue = string | number | boolean | null;
export type ActivityMetadata = Record<string, ActivityMetadataValue>;

export interface NotificationTarget {
  type: NotificationTargetType;
  id: string;
  taskId: string | null;
}

export function isMetadataValue(value: unknown): value is ActivityMetadataValue {
  return (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  );
}

export function toMetadata(value: unknown): ActivityMetadata {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, ActivityMetadataValue] =>
      isMetadataValue(entry[1]),
    ),
  );
}
