import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `POST /auth/api-keys`.
 */
export declare function registerApiKeysCreateRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
