import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `POST /auth/sessions/revoke`.
 */
export declare function registerSessionsRevokeRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
