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
}

export {};
