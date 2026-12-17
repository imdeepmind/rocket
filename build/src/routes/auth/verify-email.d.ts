import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `POST /auth/verify-email`.
 */
export declare function registerVerifyEmailRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
