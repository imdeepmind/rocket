import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `POST /auth/register`.
 */
export declare function registerRegisterRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
