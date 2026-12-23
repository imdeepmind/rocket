export interface PresignedPostResult {
  url: string;
  fields: Record<string, string>;
}

export interface HeadObjectResult {
  contentLength?: number;
  contentType?: string;
}

export interface IStorage {
  createPresignedPost(params: {
    key: string;
    contentType: string;
    maxSize: number;
    expiresIn: string;
  }): Promise<PresignedPostResult>;

  createPresignedGetUrl(key: string, expiresIn: string): Promise<string>;

  headObject(key: string): Promise<HeadObjectResult | null>;

  deleteObjects(keys: string[]): Promise<void>;

  buildPublicUrl(key: string): string;

  destroy(): Promise<void>;
}
