import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `POST /auth/logout`.
 */
export declare function registerLogoutRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
