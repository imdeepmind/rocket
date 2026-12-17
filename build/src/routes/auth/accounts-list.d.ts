import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `GET /auth/accounts`.
 */
export declare function registerAccountsListRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
