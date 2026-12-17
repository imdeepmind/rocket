import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `POST /auth/mfa/backup-codes/generate`.
 */
export declare function registerMfaBackupCodesGenerateRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
