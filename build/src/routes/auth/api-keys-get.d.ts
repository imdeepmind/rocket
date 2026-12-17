import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `GET /auth/api-keys/:id`.
 */
export declare function registerApiKeysGetRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
