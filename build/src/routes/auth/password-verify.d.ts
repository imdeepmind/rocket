import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `POST /auth/password/verify`.
 */
export declare function registerPasswordVerifyRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
