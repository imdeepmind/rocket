import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `GET /auth/sso/callback/:id`.
 */
export declare function registerSsoCallbackRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
