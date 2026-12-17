import * as path from 'path';
import chalk from 'chalk';
import migrateDatabase from '../../migrator/index.js';
import { parseHintsOption } from '../../migrator/hints.js';
import { resolveAndValidateConfig } from '../../lib/config/pipeline.js';
import { loadConfigFile, resolveConfigPath } from '../config-finder.js';
/**
 * Handles 'ross migrate' command execution.
 */
export async function handleMigrate(options) {
    let migrationFailed = false;
    try {
        const mode = options.mode ?? 'dev';
        const configPath = resolveConfigPath(options.config);
        const configDir = path.dirname(path.resolve(configPath));
        const loadedConfig = loadConfigFile(configPath);
        if (mode === 'dev' && !loadedConfig.infrastructure?.database) {
            console.warn(chalk.gray('No infrastructure.database configured; using the dev default (./database.db).'));
        }
        const resolved = resolveAndValidateConfig(loadedConfig, mode, configDir, options);
        const hints = parseHintsOption(options.hints);
        console.log(chalk.blue(`Running database migrations in ${mode} mode...`));
        await migrateDatabase(resolved, {
            hints,
            force: Boolean(options.force),
        });
        console.log(chalk.green('Database migrations completed successfully.'));
    }
    catch (err) {
        migrationFailed = true;
        console.error(chalk.red('Migration failed:'), err instanceof Error ? err.message : String(err));
    }
    process.exit(migrationFailed ? 1 : 0);
}
//# sourceMappingURL=migrate.js.map