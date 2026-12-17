import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `POST /auth/mfa/otp/send`.
 */
export declare function registerMfaOtpSendRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
