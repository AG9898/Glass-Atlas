import type { IncomingMessage } from 'node:http';
import type { Session } from '@auth/core/types';

declare global {
  namespace App {
    interface Locals {
      auth: () => Promise<Session | null>;
    }
    interface PageData {}
    interface PageState {}
    interface Platform {
      /** Set by adapter-node, so only on the built server. */
      req?: IncomingMessage;
    }
    interface Error {}
  }

  /** Left by the script in app.html, and read by `$lib/components/chat/arrival.ts`. */
  var arrival: { code: string | null; question: string | null } | undefined;
}

export {};
