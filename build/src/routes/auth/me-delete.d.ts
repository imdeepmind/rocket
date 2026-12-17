import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `DELETE /auth/me`.
 */
export declare function registerMeDeleteRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
