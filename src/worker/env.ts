export interface WorkersAiBinding {
  run(model: string, input: Record<string, unknown>): Promise<{ text?: string }>;
}

export interface Env {
  DB: D1Database;
  MEDIA: R2Bucket;
  ASSETS?: Fetcher;
  AI?: WorkersAiBinding;
  APP_NAME?: string;
  APP_URL?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
}
