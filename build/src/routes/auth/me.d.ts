import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `GET /auth/me`.
 */
export declare function registerMeRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
