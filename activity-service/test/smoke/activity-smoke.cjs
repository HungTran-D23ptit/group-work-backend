const token =
  process.env.INTERNAL_SERVICE_TOKEN || 'ptit_groupwork_internal_token_2026';
const activityUrl = process.env.ACTIVITY_URL || 'http://localhost:3003';
const boardUrl = process.env.BOARD_URL || 'http://localhost:3002';
const gatewayUrl = process.env.GATEWAY_URL || 'http://localhost:3000';
const user = { 'x-user-id': 'member-1', authorization: 'Bearer smoke' };

async function call(label, url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { 'content-type': 'application/json', ...(options.headers || {}) },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  console.log(`${response.status}  ${label}  ${text.slice(0, 160)}`);
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

const eventId = `smoke-${Date.now()}`;
const event = {
  eventId,
  source: 'WORK',
  projectId: 'project-smoke',
  actorId: 'owner-1',
  actorName: 'Owner',
  action: 'DOCUMENT_UPLOADED',
  entityType: 'DOCUMENT',
  entityId: '507f1f77bcf86cd799439011',
  summary: 'Owner uploaded a document',
  metadata: { sizeBytes: 1024 },
  occurredAt: new Date().toISOString(),
  notification: {
    recipientIds: ['member-1', 'owner-1'],
    type: 'DOCUMENT_UPLOADED',
    title: 'New document',
    target: { type: 'DOCUMENT', id: '507f1f77bcf86cd799439011' },
  },
};
const internal = { 'x-internal-token': token };

(async () => {
  await call('activity health', `${activityUrl}/health`);
  await call('ingest without token', `${activityUrl}/internal/activities`, { method: 'POST', body: event });
  await call('ingest invalid action', `${activityUrl}/internal/activities`, { method: 'POST', headers: internal, body: { ...event, action: 'bad action' } });
  await call('ingest first', `${activityUrl}/internal/activities`, { method: 'POST', headers: internal, body: event });
  await call('ingest duplicate', `${activityUrl}/internal/activities`, { method: 'POST', headers: internal, body: event });
  const list = await call('my notifications', `${activityUrl}/notifications?projectId=project-smoke`, { headers: user });
  await call('unread count', `${activityUrl}/notifications/unread-count?projectId=project-smoke`, { headers: user });
  const id = list && list.items && list.items[0] && list.items[0].id;
  await call('open (workspace check)', `${activityUrl}/notifications/${id}/open`, { method: 'POST', headers: user });
  await call('mark read', `${activityUrl}/notifications/${id}/read`, { method: 'PATCH', headers: user });
  await call('other user cannot read it', `${activityUrl}/notifications/${id}/read`, { method: 'PATCH', headers: { ...user, 'x-user-id': 'member-2' } });
  await call('read-all', `${activityUrl}/notifications/read-all`, { method: 'PATCH', headers: user });
  await call('no user header', `${activityUrl}/notifications`);
  await call('activity log (workspace check)', `${activityUrl}/activities/projects/project-smoke`, { headers: user });
  await call('board object lookup missing', `${boardUrl}/internal/projects/project-smoke/objects/DOCUMENT/507f1f77bcf86cd799439011`, { headers: internal });
  await call('board object lookup bad type', `${boardUrl}/internal/projects/project-smoke/objects/USER/1`, { headers: internal });
  await call('gateway notifications no JWT', `${gatewayUrl}/api/notifications`);
  await call('gateway activities no JWT', `${gatewayUrl}/api/activities/projects/project-smoke`);
})();
