import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `GET /auth/sessions`.
 */
export declare function registerSessionsListRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
