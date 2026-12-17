import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `POST /auth/email/change/request`.
 */
export declare function registerEmailChangeRequestRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
