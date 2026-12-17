import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `POST /auth/mfa/totp/verify`.
 */
export declare function registerMfaTotpVerifyRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
