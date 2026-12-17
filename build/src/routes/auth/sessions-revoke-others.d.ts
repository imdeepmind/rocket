import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `POST /auth/sessions/revoke-others`.
 */
export declare function registerSessionsRevokeOthersRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
