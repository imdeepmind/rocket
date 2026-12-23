import {FastifyInstance} from 'fastify';
import fp from 'fastify-plugin';

import {createS3Storage} from '@/lib/storage/s3';

export default fp(
  async (app: FastifyInstance) => {
    const storage = app.appConfig.infrastructure.storage
      ? createS3Storage(app.appConfig.infrastructure.storage)
      : null;

    app.decorate('storage', storage);

    if (storage) {
      app.addHook('onClose', async () => {
        await storage.destroy();
      });
    }
  },
  {name: 'storage'},
);
