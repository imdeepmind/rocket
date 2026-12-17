import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `PATCH /auth/api-keys/:id`.
 */
export declare function registerApiKeysUpdateRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
