import {FastifyInstance, FastifyReply, FastifyRequest} from 'fastify';
import fp from 'fastify-plugin';

import {
  buildAuditEntry,
  resolveAuditOperation,
  shouldAuditRequest,
  writeAuditLog,
} from '@/lib/audit';

export default fp(
  async (fastify: FastifyInstance) => {
    async function logAudit(
      request: FastifyRequest,
      reply: FastifyReply,
    ): Promise<void> {
      const auditConfig = fastify.appConfig.audit;
      if (!auditConfig?.enabled || !fastify.db) {
        return;
      }

      const apiIdentifier = request.routeOptions?.config?.apiIdentifier;
      const operation = apiIdentifier
        ? resolveAuditOperation(request.method, apiIdentifier)
        : null;

      if (!shouldAuditRequest(auditConfig, apiIdentifier, operation)) {
        return;
      }

      try {
        const entry = buildAuditEntry(
          request,
          reply,
          operation!,
          apiIdentifier!,
          new Set(auditConfig.fields),
        );
        await writeAuditLog(fastify.db, entry);
      } catch (err) {
        fastify.log.error({err, apiIdentifier}, 'Failed to write audit log');
      }
    }

    fastify.decorate('logAudit', logAudit);
  },
  {
    name: 'audit-plugin',
  },
);
