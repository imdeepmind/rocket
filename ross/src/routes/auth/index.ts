import {FastifyInstance} from 'fastify';

import {registerLoginRoute} from '@/routes/auth/login';
import {registerLogoutRoute} from '@/routes/auth/logout';
import {registerMeRoute} from '@/routes/auth/me';
import {registerRegisterRoute} from '@/routes/auth/register';
import {registerVerifyEmailRoute} from '@/routes/auth/verify-email';
import {registerVerifyEmailSendRoute} from '@/routes/auth/verify-email-send';

import {ResolvedAppConfig} from '@/interfaces/config';

/**
 * Register all enabled authentication routes on the Fastify instance.
 */
export function registerAuthRoutes(
  app: FastifyInstance,
  config: ResolvedAppConfig,
): void {
  if (!config.authentication.enabled) {
    return;
  }

  registerMeRoute(app, config);
  registerLogoutRoute(app, config);

  if (config.authentication.providers.emailAndPassword.enabled) {
    registerRegisterRoute(app, config);
    registerLoginRoute(app, config);
    registerVerifyEmailSendRoute(app, config);
    registerVerifyEmailRoute(app, config);
  }
}
