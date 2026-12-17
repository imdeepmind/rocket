import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `POST /auth/accounts/unlink`.
 */
export declare function registerAccountsUnlinkRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
