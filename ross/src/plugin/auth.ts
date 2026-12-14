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

      if (session?.user) {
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
        return;
      }

      const allowBearer =
        !authentication.delivery ||
        authentication.delivery === 'bearer' ||
        authentication.delivery === 'both';
      const authHeader = this.headers.authorization;
      const bearerToken =
        typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
          ? authHeader.slice(7).trim()
          : '';

      if (authentication.jwt?.enabled && allowBearer && bearerToken) {
        const verifyFn = (
          fastify.auth.api as unknown as {
            verifyJWT?: (opts: {
              body: {token: string};
            }) => Promise<{payload: Record<string, unknown> | null}>;
          }
        ).verifyJWT;
        if (verifyFn) {
          try {
            const verified = await verifyFn({body: {token: bearerToken}});
            if (verified?.payload?.sub) {
              const payload = verified.payload;
              const rolePayload = extractRolePayload(
                payload,
                fastify.appConfig.rbac,
              );
              this.user = {
                ...payload,
                ...rolePayload,
                id: String(payload.sub),
                email: typeof payload.email === 'string' ? payload.email : null,
              };
              return;
            }
          } catch {
            // Fall through to 401 below
          }
        }
      }

      throw Object.assign(
        new Error('Invalid or expired authentication token'),
        {statusCode: 401},
      );
    });
  },
  {
    name: 'auth-plugin',
  },
);
