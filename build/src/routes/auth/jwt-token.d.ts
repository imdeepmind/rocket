import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `GET /auth/token`.
 */
export declare function registerJwtTokenRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
