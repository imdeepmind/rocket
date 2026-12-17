import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `DELETE /auth/api-keys/:id`.
 */
export declare function registerApiKeysDeleteRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
