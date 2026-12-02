import cookie from '@fastify/cookie';
import {FastifyInstance} from 'fastify';
import fp from 'fastify-plugin';

import {createAuth} from '@/lib/auth/better-auth';

export default fp(
  async (fastify: FastifyInstance) => {
    const {authentication} = fastify.appConfig;

    await fastify.register(cookie);

    if (!authentication.enabled) {
      fastify.decorateRequest('authenticate', async () => {
        throw new Error('Authentication is not enabled');
      });
      return;
    }

    if (fastify.db) {
      fastify.decorate('auth', createAuth(fastify));
    }

    // Replaced by Better Auth session/API key resolution in #264.
    fastify.decorateRequest('authenticate', async () => {
      throw new Error('Authentication middleware is not configured');
    });
  },
  {
    name: 'auth-plugin',
  },
);
