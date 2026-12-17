import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `POST /auth/login`.
 */
export declare function registerLoginRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
