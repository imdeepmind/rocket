import { ResolvedAppConfig } from '../interfaces/config.js';
import { MigrateDatabaseOptions } from '../interfaces/migrations.js';
declare const migrateDatabase: (config: ResolvedAppConfig, options?: MigrateDatabaseOptions) => Promise<void>;
export default migrateDatabase;
