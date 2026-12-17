import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `PATCH /auth/me`.
 */
export declare function registerMeUpdateRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
