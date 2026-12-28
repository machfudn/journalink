export interface Env {
  DB: D1Database;
  JWT_SECRET: string;
  ALLOWED_ORIGINS: string;
  COOKIE_SAME_SITE?: string;
}

export interface AuthContext {
  userId: string;
  email: string;
}

export type AppVariables = {
  auth: AuthContext;
  requestOrigin: string | null;
  selfOrigin: string | null;
  allowedOrigins: Set<string>;
};

export type AppEnv = {
  Bindings: Env;
  Variables: AppVariables;
};
