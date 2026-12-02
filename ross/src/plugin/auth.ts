import cookie from '@fastify/cookie';
import {fromNodeHeaders} from 'better-auth/node';
import {FastifyInstance} from 'fastify';
import fp from 'fastify-plugin';

import {createAuth} from '@/lib/auth/better-auth';
import {extractRolePayload} from '@/lib/rbac';

export default fp(
  async (fastify: FastifyInstance) => {
    const {authentication} = fastify.appConfig;

    await fastify.register(cookie);
    fastify.decorateRequest('user', undefined);

    if (!authentication.enabled) {
      fastify.decorateRequest('authenticate', async () => {
        throw new Error('Authentication is not enabled');
      });
      return;
    }

    if (fastify.db) {
      fastify.decorate('auth', createAuth(fastify));
    }

    fastify.decorateRequest('authenticate', async function authenticate() {
      if (!fastify.auth) {
        throw new Error('Authentication is not configured');
      }

      const session = await fastify.auth.api.getSession({
        headers: fromNodeHeaders(this.headers),
      });

      if (!session?.user) {
        throw Object.assign(
          new Error('Invalid or expired authentication token'),
          {statusCode: 401},
        );
      }

      const rolePayload = extractRolePayload(
        session.user as Record<string, unknown>,
        fastify.appConfig.rbac,
      );

      this.user = {
        ...session.user,
        ...rolePayload,
        id: session.user.id,
        email: session.user.email ?? null,
      };
    });
  },
  {
    name: 'auth-plugin',
  },
);
