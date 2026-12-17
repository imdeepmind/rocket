import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `POST /auth/password/reset`.
 */
export declare function registerPasswordResetRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
