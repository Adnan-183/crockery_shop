import { DocumentBuilder, SwaggerCustomOptions } from '@nestjs/swagger';
import { ACCESS_COOKIE } from '../modules/auth/auth-cookies';

export const SwaggerConfig = new DocumentBuilder()
  .setTitle('E Commerce')
  .setDescription(
    'Api documentation for e-Commerce Project.\n\n' +
      '**Authentication:** the API reads the JWT from the HttpOnly ' +
      `\`${ACCESS_COOKIE}\` cookie, not an Authorization header. Call ` +
      '`POST /auth/login` from this page first; the browser stores the ' +
      'cookie and sends it with every later "Try it out" request.',
  )
  .setVersion('1.0')
  .addCookieAuth(ACCESS_COOKIE, {
    type: 'apiKey',
    in: 'cookie',
    description: 'Set automatically by POST /auth/login.',
  })
  .addSecurityRequirements('cookie')
  .build();

// swagger-ui-dist assets aren't bundled into serverless functions (e.g.
// Vercel), so the UI loads them from a CDN pinned to the installed version.
const SWAGGER_UI_CDN = 'https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.32.4';

export const SwaggerUiOptions: SwaggerCustomOptions = {
  customSiteTitle: 'E Commerce API',
  customCssUrl: `${SWAGGER_UI_CDN}/swagger-ui.css`,
  customJs: [
    `${SWAGGER_UI_CDN}/swagger-ui-bundle.js`,
    `${SWAGGER_UI_CDN}/swagger-ui-standalone-preset.js`,
  ],
  swaggerOptions: {
    withCredentials: true,
    persistAuthorization: true,
  },
};
