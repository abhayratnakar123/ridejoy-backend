import { NestFactory, Reflector } from '@nestjs/core';
import { ValidationPipe, ClassSerializerInterceptor } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';
import { ResponseInterceptor } from './common/interceptors/response.interceptor';
import { AppLogger } from './common/logger/app-logger';
import helmet from 'helmet';
import { getCorsOrigins } from './config/cors';
async function bootstrap() {
  // Outside development, Nest's per-route bootstrap logging is several hundred
  // lines before the app serves anything — enough on its own to hit a hosted
  // log quota and get real errors dropped. See AppLogger.
  const isProd = process.env.NODE_ENV === 'production';
  const app = await NestFactory.create(AppModule, {
    rawBody: true, // Required for Stripe webhook signature verification
    logger: new AppLogger(isProd),
  });
  const reflector = app.get(Reflector);

  // Railway fronts the app with one proxy hop; without this req.ip is the proxy
  // for everyone and per-IP rate limits would lock all users out together.
  app.getHttpAdapter().getInstance().set('trust proxy', 1);

  app.use(
    helmet({
      hsts: isProd ? { maxAge: 31536000, includeSubDomains: true } : false,
      // JSON API: a CSP adds nothing and would break the inline scripts in Swagger UI.
      contentSecurityPolicy: false,
      // Clients on other origins load files/images served by this API.
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  app.setGlobalPrefix('api/v1');

  app.enableCors({
    origin: getCorsOrigins(),
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: false,
      forbidNonWhitelisted: false,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
      stopAtFirstError: false,
    }),
  );

  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalInterceptors(new LoggingInterceptor());
  app.useGlobalInterceptors(new ResponseInterceptor());
  app.useGlobalInterceptors(new ClassSerializerInterceptor(app.get(Reflector)));

  const swaggerBuilder = new DocumentBuilder()
    .setTitle('RideJoy API')
    .setDescription('Unified RideJoy backend — parks, auth, hosts, properties')
    .setVersion('1.0.0')
    .addBearerAuth(
      { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      'bearer',
    )
    .addTag('Auth')
    .addTag('Parks')
    .addTag('Host Profile')
    // .addTag('Business Profile')
    .addTag('Forms')
    .addTag('Admin - Forms')
    .addTag('Co-Hosts')
    .addTag('Traveler — Browse Listings')
    .addTag('Traveler — Bookings')
    .addTag('Host — Booking Management')
    .addTag('Stripe Webhooks')
    .addTag('Messaging');
  // No hardcoded fallback: only advertise a server entry when one is configured.
  if (process.env.FRONTEND_URL) {
    swaggerBuilder.addServer(process.env.FRONTEND_URL);
  }
  const swaggerConfig = swaggerBuilder.build();

  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document, {
    jsonDocumentUrl: 'api/docs.json',
  });

  const port = Number(process.env.PORT ?? 4000);
  await app.listen(port, '0.0.0.0');
  console.log(`RideJoy API listening on 0.0.0.0:${port}`);
  console.log(`Swagger docs: http://localhost:${port}/api/docs`);
}
bootstrap();
