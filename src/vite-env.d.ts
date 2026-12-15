/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

// Minimal node:fs shim for Vitest node-environment tests (no @types/node needed).
declare module 'node:fs' {
  export function readFileSync(path: string): Uint8Array;
}

declare module 'sql.js' {
  export interface SqlValue {
    run(sql: string, params?: unknown[]): SqlValue;
    exec(sql: string, params?: unknown[]): { columns: string[]; values: unknown[][] }[];
    prepare(sql: string): {
      bind(values?: unknown[]): boolean;
      step(): boolean;
      getAsObject(): Record<string, unknown>;
      reset(): void;
      free(): boolean;
    };
    close(): void;
  }
  export interface SqlJsStatic {
    Database: new (data?: ArrayLike<number>) => SqlValue;
  }
  const initSqlJs: (config?: { locateFile?: (file: string) => string }) => Promise<SqlJsStatic>;
  export default initSqlJs;
}
