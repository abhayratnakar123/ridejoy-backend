import 'dotenv/config';
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';

describe('Parks (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({ transform: true, whitelist: true }),
    );
    await app.init();
  });

  afterAll(() => app.close());

  it('GET /api/v1/parks returns a paginated list', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/parks?limit=3');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
  });

  it('GET /api/v1/parks/yell returns Yellowstone detail (requires seeded data)', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/parks/yell');
    if (res.status === 404) {
      console.warn(
        'Skipping: parks not seeded. Run `npm run sync:parks` first.',
      );
      return;
    }
    expect(res.status).toBe(200);
    expect(res.body.parkCode).toBe('yell');
  });
});
