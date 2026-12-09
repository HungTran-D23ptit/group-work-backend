const {test}=require('node:test');const assert=require('node:assert/strict');
const {AnalyticsPermissionsService,canReadReport,mapWorkspacePermissions}=require('../dist/common/access/analytics-permissions.service');
const {environmentValidationSchema}=require('../dist/common/config/environment.validation');
const user=Object.defineProperty({id:'u',accountRole:'USER'},'authorization',{value:'Bearer t',enumerable:false});
const workspace=(role,permissions,calls=[])=>({getProjectMembership:async(projectId,userId,authorization)=>{calls.push({projectId,userId,authorization});return {role,permissions};}});
test('workspace dynamic permissions map to report permissions without relying on role names', () => {
  const viewer = mapWorkspacePermissions('VIEWER', ['project.read', 'report.read']);
  assert.deepEqual([...viewer].sort(), ['report.export', 'report.read.own', 'report.read.project', 'report.read.shared']);
  assert.ok(!viewer.includes('report.read.member') && !viewer.includes('report.read.all') && !viewer.includes('report.read.draft'));

  const reviewer = mapWorkspacePermissions('MEMBER', ['report.read.member']);
  assert.deepEqual([...reviewer].sort(), ['report.export', 'report.read.member']);

  const manager = mapWorkspacePermissions('MEMBER', ['report.manage']);
  for (const p of ['report.create', 'report.read.all', 'report.read.draft', 'report.update', 'report.delete', 'report.finalize', 'report.publish', 'report.share', 'report.export']) {
    assert.ok(manager.includes(p), p);
  }
  assert.ok(mapWorkspacePermissions('OWNER', []).includes('report.publish'), 'Owner is the protected full-access role');
  assert.deepEqual(mapWorkspacePermissions('MEMBER', ['task.update']), []);
  assert.deepEqual(mapWorkspacePermissions('MEMBER', ['analytics.read']), ['analytics.view']);
});

test('resolve reads members/me with the caller token and fails closed', async () => {
  const calls = [];
  const s = new AnalyticsPermissionsService(workspace('MEMBER', ['report.read'], calls));
  const ctx = await s.resolve(user, 'p1');
  assert.ok(ctx.permissions.includes('report.read.own'));
  assert.deepEqual(calls[0], { projectId: 'p1', userId: 'u', authorization: 'Bearer t' });
  await s.resolve(user, 'p1');
  assert.equal(calls.length, 1, 'short cache avoids repeated workspace calls in one request');
  await assert.rejects(() => s.require(user, 'p1', 'report.create'), (e) => e.status === 403);
  await assert.rejects(() => s.resolve({ id: 'u', accountRole: 'USER' }, 'p1'), (e) => e.status === 401);
  const failing = new AnalyticsPermissionsService({ getProjectMembership: async () => { const e = new Error('Forbidden'); e.status = 403; throw e; } });
  await assert.rejects(() => failing.resolve(user, 'p2'), (e) => e.status === 403);
});

test('read.member sees published personal reports of others but never drafts', () => {
  const ctx = { permissions: ['report.read.member'] };
  assert.equal(canReadReport(ctx, 'u', { type: 'PERSONAL', status: 'PUBLISHED', subjectUserId: 'other' }), true);
  assert.equal(canReadReport(ctx, 'u', { type: 'PERSONAL', status: 'DRAFT', subjectUserId: 'other' }), false);
  assert.equal(canReadReport({ permissions: ['report.read.own'] }, 'u', { type: 'PERSONAL', status: 'PUBLISHED', subjectUserId: 'other' }), false);
});
test('production configuration refuses development permission bypass',()=>{
 assert.ok(environmentValidationSchema.validate({NODE_ENV:'production',ANALYTICS_DEV_MODE:true,MONGO_URI:'mongodb://localhost/test'}).error);
});
test('read-all does not automatically permit unpublished reports',()=>{
 assert.equal(canReadReport({permissions:['report.read.all']},'u',{type:'PROJECT',status:'DRAFT'}),false);
 assert.equal(canReadReport({permissions:['report.read.all','report.read.draft']},'u',{type:'PROJECT',status:'DRAFT'}),true);
});

test('permission codes determine access independently of role names', () => {
  for (const role of ['Owner', 'Member', 'Viewer', 'custom-role']) {
    const report = { type: 'PERSONAL', status: 'PUBLISHED', subjectUserId: 'u' };
    assert.equal(canReadReport({ role, permissions: ['report.read.own'] }, 'u', report), true);
    assert.equal(canReadReport({ role, permissions: [] }, 'u', report), false);
    assert.equal(canReadReport({ role, permissions: ['report.read.own'] }, 'someone-else', report), false);
  }
});
