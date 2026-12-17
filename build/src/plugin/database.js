import fp from 'fastify-plugin';
import { createDatabaseClient } from '../lib/database/client.js';
export default fp(async (fastify) => {
    const dbConfig = fastify.appConfig.infrastructure.database;
    const dbInstance = createDatabaseClient({
        engine: dbConfig.engine,
        url: dbConfig.connection.url,
        timeout: dbConfig.timeout,
        allowDdl: false,
        models: fastify.appConfig.data?.models,
    });
    fastify.decorate('db', dbInstance);
    fastify.addHook('onClose', async () => {
        fastify.log.info('Closing database connection...');
        await dbInstance.close();
        fastify.log.info('Database connection closed.');
    });
});
//# sourceMappingURL=database.js.map