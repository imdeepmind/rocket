import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `GET /auth/api-keys`.
 */
export declare function registerApiKeysListRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
