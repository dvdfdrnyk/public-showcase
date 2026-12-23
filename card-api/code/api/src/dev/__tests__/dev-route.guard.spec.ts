/**
 * DevRouteGuard: the /dev/* routes are unauthenticated by design (seed step,
 * CLI scripts, e2e fixtures), so they must not be reachable from a web page
 * the developer happens to visit: no cross-site browser request, no DNS
 * rebinding through a foreign Host name. Callers with no Origin header on a
 * local host name pass.
 */
import { Controller, Get, INestApplication, Post, UseGuards } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { DevRouteGuard } from '../dev-route.guard';
import { DevController } from '../dev.controller';

@UseGuards(DevRouteGuard)
@Controller('dev')
class ProbeController {
  @Post('reset')
  reset() {
    return { reset: true };
  }

  @Get('roster')
  roster() {
    return [];
  }
}

describe('DevRouteGuard', () => {
  let app: INestApplication;
  const saved = { cors: process.env.DEMO_CORS_ORIGINS, hosts: process.env.DEV_ALLOWED_HOSTS };

  beforeAll(async () => {
    process.env.DEMO_CORS_ORIGINS = 'http://localhost:5173,http://localhost:8000';
    delete process.env.DEV_ALLOWED_HOSTS;
    const moduleRef = await Test.createTestingModule({ controllers: [ProbeController] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    if (saved.cors === undefined) delete process.env.DEMO_CORS_ORIGINS;
    else process.env.DEMO_CORS_ORIGINS = saved.cors;
    if (saved.hosts === undefined) delete process.env.DEV_ALLOWED_HOSTS;
    else process.env.DEV_ALLOWED_HOSTS = saved.hosts;
  });

  it('is applied to the real DevController', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, DevController)).toContain(DevRouteGuard);
  });

  it('lets a script, the seed container and curl through (no Origin, local Host)', async () => {
    for (const host of ['localhost:8080', '127.0.0.1:8080', 'api:8080', '[::1]:8080']) {
      await request(app.getHttpServer()).post('/dev/reset').set('Host', host).expect(201);
    }
  });

  it('lets the monitor through (allowed Origin)', async () => {
    await request(app.getHttpServer())
      .post('/dev/reset')
      .set('Host', 'localhost:8080')
      .set('Origin', 'http://localhost:8000')
      .expect(201);
  });

  it('refuses a cross-site browser request, even a body-less "simple" POST', async () => {
    await request(app.getHttpServer())
      .post('/dev/reset')
      .set('Host', 'localhost:8080')
      .set('Origin', 'https://attacker.example')
      .expect(403);
    await request(app.getHttpServer())
      .post('/dev/reset')
      .set('Host', 'localhost:8080')
      .set('Origin', 'null')
      .expect(403);
  });

  it('refuses a DNS-rebound request (foreign Host, same-origin GET with no Origin)', async () => {
    await request(app.getHttpServer())
      .get('/dev/roster')
      .set('Host', 'rebind.attacker.example:8080')
      .expect(403);
  });

  it('accepts extra host names listed in DEV_ALLOWED_HOSTS', async () => {
    process.env.DEV_ALLOWED_HOSTS = 'devbox.internal';
    try {
      await request(app.getHttpServer())
        .get('/dev/roster')
        .set('Host', 'devbox.internal:8080')
        .expect(200);
    } finally {
      delete process.env.DEV_ALLOWED_HOSTS;
    }
  });
});
