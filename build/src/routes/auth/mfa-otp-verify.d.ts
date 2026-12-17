import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `POST /auth/mfa/otp/verify`.
 */
export declare function registerMfaOtpVerifyRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
