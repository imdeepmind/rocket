import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `POST /auth/mfa/enable`.
 */
export declare function registerMfaEnableRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
