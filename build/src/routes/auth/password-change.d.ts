import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `POST /auth/password/change`.
 */
export declare function registerPasswordChangeRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
