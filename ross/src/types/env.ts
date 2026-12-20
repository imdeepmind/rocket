import type {Mode} from '@/interfaces';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace NodeJS {
    interface ProcessEnv {
      NODE_ENV?: Mode;
    }
  }
}

export {};
