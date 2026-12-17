import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `POST /auth/sessions/revoke-all`.
 */
export declare function registerSessionsRevokeAllRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
