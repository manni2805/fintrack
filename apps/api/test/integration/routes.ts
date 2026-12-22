import { RequestMethod, type Type } from '@nestjs/common';
import {
  GUARDS_METADATA,
  HEADERS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants.js';
import { ModulesContainer, Reflector } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AdminGuard } from '../../src/admin/admin.guard.js';
import { IS_PUBLIC } from '../../src/auth/session/public.decorator.js';
import { HOUSEHOLD_ACTION } from '../../src/households/access/household-access.js';
import { RECORD_ACTION } from '../../src/households/access/record-access.js';

/** A route of the API with the marks that decide who may use it. */
export interface Route {
  /** `GET /api/households/:hid` */
  name: string;
  isPublic: boolean;
  hasHouseholdAction: boolean;
  hasRecordAction: boolean;
  /** `@AdminOnly()`, on the controller or on the handler. */
  isAdminOnly: boolean;
  /**
   * Below `/api/admin` without the guard, or with a `Cache-Control` of its own that replaces the
   * `no-store` of the guard.
   */
  isOpenAdminRoute: boolean;
}

const pathsOf = (target: object): string[] =>
  [Reflect.getMetadata(PATH_METADATA, target) as string | string[] | undefined].flat().map(String);

const hasAdminGuard = (target: object) =>
  ((Reflect.getMetadata(GUARDS_METADATA, target) as unknown[] | undefined) ?? []).includes(
    AdminGuard,
  );
const setsCacheControl = (handler: object) =>
  (
    (Reflect.getMetadata(HEADERS_METADATA, handler) as { name: string; value: unknown }[]) ?? []
  ).some(({ name, value }) => name.toLowerCase() === 'cache-control' && value !== 'no-store');

/** Every handler of every controller in the running app. */
export function controllerRoutes(app: NestExpressApplication): Route[] {
  const reflector = app.get(Reflector);
  const controllers = new Set<Type>();
  for (const module of app.get(ModulesContainer).values()) {
    for (const { metatype } of module.controllers.values()) {
      if (typeof metatype === 'function') controllers.add(metatype as Type);
    }
  }
  const routes: Route[] = [];
  for (const controller of controllers) {
    const prototype = controller.prototype as Record<string, unknown>;
    for (const key of Object.getOwnPropertyNames(prototype)) {
      const handler = prototype[key];
      if (typeof handler !== 'function') continue;
      const method = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
      if (method === undefined) continue;
      const marked = (metadata: string) =>
        reflector.getAllAndOverride<unknown>(metadata, [handler as Type, controller]) !== undefined;
      for (const base of pathsOf(controller)) {
        for (const path of pathsOf(handler)) {
          const segments = [...base.split('/'), ...path.split('/')].filter((part) => part !== '');
          const isAdminOnly = hasAdminGuard(controller) || hasAdminGuard(handler);
          routes.push({
            name: `${RequestMethod[method]} /api/${segments.join('/')}`,
            isPublic: marked(IS_PUBLIC),
            hasHouseholdAction: marked(HOUSEHOLD_ACTION),
            hasRecordAction: marked(RECORD_ACTION),
            isAdminOnly,
            isOpenAdminRoute:
              segments[0] === 'admin' && (!isAdminOnly || setsCacheControl(handler)),
          });
        }
      }
    }
  }
  return routes;
}

/** Every route Express answers, also one that no Nest controller declares. */
export function expressRoutes(app: NestExpressApplication): string[] {
  const { router } = app.getHttpAdapter().getInstance() as unknown as {
    router: { stack: { route?: { path: string; methods: Record<string, boolean> } }[] };
  };
  return router.stack.flatMap(({ route }) =>
    route === undefined
      ? []
      : Object.keys(route.methods).map((method) => `${method.toUpperCase()} ${route.path}`),
  );
}
