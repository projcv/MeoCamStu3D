import type { AddressInfo } from "node:net";
import { createStudioServer, type CreateStudioServerOptions } from "./app.ts";

export const SERVER_DEFAULT_HOST = "127.0.0.1";
export const SERVER_DEFAULT_PORT = 4310;

export * from "./security.ts";
export * from "./studio-service.ts";
export * from "./app.ts";

export interface StartStudioServerOptions extends CreateStudioServerOptions {
  host?: string | undefined;
  port?: number | undefined;
  maxPortRetries?: number | undefined;
}

/**
 * Starts the Fastify server, automatically incrementing port on EADDRINUSE (Section 12).
 */
export async function startStudioServer(opts: StartStudioServerOptions) {
  const host = opts.host ?? SERVER_DEFAULT_HOST;
  const startPort = opts.port ?? SERVER_DEFAULT_PORT;
  const maxRetries = opts.maxPortRetries ?? 15;

  let lastError: unknown;
  for (let offset = 0; offset <= maxRetries; offset += 1) {
    const port = startPort + offset;
    const { app, service } = await createStudioServer(opts);
    try {
      await app.listen({ host, port });
      const addr = app.server.address() as AddressInfo | null;
      const actualPort = addr?.port ?? port;
      const displayHost = host === "0.0.0.0" ? "127.0.0.1" : host;
      const url = `http://${displayHost}:${actualPort}`;
      return { app, service, host, port: actualPort, url };
    } catch (err) {
      await app.close().catch(() => undefined);
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "EADDRINUSE" && offset < maxRetries) {
        lastError = err;
        continue;
      }
      throw err;
    }
  }
  throw lastError ?? new Error("Unable to bind server port");
}
