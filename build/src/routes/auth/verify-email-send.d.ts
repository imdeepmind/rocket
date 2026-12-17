import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `POST /auth/verify-email/send`.
 */
export declare function registerVerifyEmailSendRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
