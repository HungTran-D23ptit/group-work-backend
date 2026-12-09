require('reflect-metadata');
const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const {
  Controller, Get, Post, HttpCode, Module, Body, ValidationPipe,
  BadRequestException, UnauthorizedException, ForbiddenException,
  ConflictException, ServiceUnavailableException, InternalServerErrorException,
  StreamableFile,
} = require('@nestjs/common');
const { IsString } = require('class-validator');
const { NestFactory } = require('@nestjs/core');
const { CommonModule } = require('../dist/common/common.module');
const { PublicRoute } = require('../dist/common/decorators/public.decorator');

class ExampleDto {}
IsString()(ExampleDto.prototype, 'name');

class ContractController {
  ok() { return { value: 42 }; }
  created() { return { id: 'report-1' }; }
  empty() { return undefined; }
  noContent() { return { shouldNotBeSent: true }; }
  invalid() { throw new BadRequestException(['First error', 'Second error']); }
  unauthorized() { throw new UnauthorizedException('Login required'); }
  forbidden() { throw new ForbiddenException('Owner required'); }
  conflict() { throw new ConflictException('Already finalized'); }
  unavailable() { throw new ServiceUnavailableException({ status: 'error', database: { status: 'unavailable' } }); }
  unexpected() { throw new Error('private database detail'); }
  explicitInternal() { throw new InternalServerErrorException('private implementation detail'); }
  file() { return new StreamableFile(Buffer.from('report bytes'), { type: 'application/pdf' }); }
  validate(body) { return body; }
}
Controller()(ContractController);
PublicRoute()(ContractController);
for (const name of ['ok', 'empty', 'noContent', 'invalid', 'unauthorized', 'forbidden', 'conflict', 'unavailable', 'unexpected', 'explicitInternal', 'file']) {
  Get(name)(ContractController.prototype, name, Object.getOwnPropertyDescriptor(ContractController.prototype, name));
}
Post('created')(ContractController.prototype, 'created', Object.getOwnPropertyDescriptor(ContractController.prototype, 'created'));
HttpCode(204)(ContractController.prototype, 'noContent', Object.getOwnPropertyDescriptor(ContractController.prototype, 'noContent'));
Post('validate')(ContractController.prototype, 'validate', Object.getOwnPropertyDescriptor(ContractController.prototype, 'validate'));
Body()(ContractController.prototype, 'validate', 0);
Reflect.defineMetadata('design:paramtypes', [ExampleDto], ContractController.prototype, 'validate');

class ContractModule {}
Module({ imports: [CommonModule], controllers: [ContractController] })(ContractModule);

let app;
let baseUrl;
before(async () => {
  app = await NestFactory.create(ContractModule, { logger: false });
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
  await app.listen(0, '127.0.0.1');
  baseUrl = await app.getUrl();
});
after(async () => { if (app) await app.close(); });

test('200 preserves data and uses the shared success envelope', async () => {
  const response = await fetch(`${baseUrl}/ok`);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(Object.keys(body).sort(), ['data', 'message', 'status', 'success']);
  assert.equal(body.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.message, 'Thành công');
  assert.deepEqual(body.data, { value: 42 });
});
test('201 remains Created rather than being forced to 200', async () => {
  const response = await fetch(`${baseUrl}/created`, { method: 'POST' });
  const body = await response.json();
  assert.equal(response.status, 201);
  assert.equal(body.status, 201);
  assert.equal(body.message, 'Tạo thành công');
});
test('undefined data becomes null', async () => {
  const body = await (await fetch(`${baseUrl}/empty`)).json();
  assert.equal(body.data, null);
});
test('204 has no response body', async () => {
  const response = await fetch(`${baseUrl}/noContent`);
  assert.equal(response.status, 204);
  assert.equal(await response.text(), '');
});
for (const [route, status, message] of [
  ['invalid', 400, 'First error, Second error'],
  ['unauthorized', 401, 'Login required'],
  ['forbidden', 403, 'Owner required'],
  ['conflict', 409, 'Already finalized'],
  ['unavailable', 503, null],
  ['unexpected', 500, 'Lỗi máy chủ nội bộ'],
  ['explicitInternal', 500, 'Lỗi máy chủ nội bộ'],
  ['missing', 404, 'Không tìm thấy đường dẫn yêu cầu'],
]) {
  test(`${route}: preserves HTTP ${status} and normalizes the error`, async () => {
    const response = await fetch(`${baseUrl}/${route}`);
    const body = await response.json();
    assert.equal(response.status, status);
    assert.equal(body.status, status);
    assert.equal(body.success, false);
    if (message !== null) assert.equal(body.message, message);
    else assert.equal(typeof body.message, 'string');
    assert.ok(!JSON.stringify(body).includes('private database detail'), 'no internal error details leak');
  });
}
test('DTO validation errors use the same 400 contract', async () => {
  const response = await fetch(`${baseUrl}/validate`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 42 }),
  });
  const body = await response.json();
  assert.equal(response.status, 400);
  assert.equal(body.success, false);
  assert.equal(body.message, 'Dữ liệu nhập vào phải là chuỗi ký tự');
});
test('file exports are not wrapped in JSON', async () => {
  const response = await fetch(`${baseUrl}/file`);
  assert.equal(response.headers.get('content-type'), 'application/pdf');
  assert.equal(await response.text(), 'report bytes');
});
