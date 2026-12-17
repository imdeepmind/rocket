import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `POST /auth/email/change/confirm`.
 */
export declare function registerEmailChangeConfirmRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
