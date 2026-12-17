import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `POST /auth/accounts/link`.
 */
export declare function registerAccountsLinkRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
