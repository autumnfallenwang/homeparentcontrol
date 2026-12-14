// A stand-in for homeportal in route tests (ADR 0016). The request's cookie says who is asking:
//
//   const parent = signedIn({ email: "a@hpc.test" });
//   app.request("/api/parent/v1/me", { headers: { cookie: parent.cookie } });
//
// No cookie is someone signed out. The real check, with the portal's answers, is covered by portal.test.ts.

import { randomUUID } from "node:crypto";
import type { PortalEnv, PortalPerson } from "@homeportal/client";
import type { MiddlewareHandler } from "hono";
import type { Portal } from "../portal.js";

const people = new Map<string, PortalPerson>();
const COOKIE = "homeportal.session_token";

/** A person signed in to the portal with parent access (unless given another role). */
export function signedIn(person: Partial<PortalPerson> = {}): PortalPerson & { cookie: string } {
  const id = person.id ?? randomUUID();
  const full: PortalPerson = {
    id,
    name: person.name ?? "A Parent",
    email: person.email ?? `parent+${id}@hpc.test`,
    role: person.role === undefined ? "parent" : person.role,
  };
  people.set(id, full);
  return { ...full, cookie: `${COOKIE}=${id}` };
}

const check: MiddlewareHandler<PortalEnv> = async (c, next) => {
  const id = /homeportal\.session_token=([^;]+)/.exec(c.req.header("cookie") ?? "")?.[1];
  const person = id ? people.get(id) : undefined;
  if (!person) return c.json({ error: "signed_out", signInUrl: "http://portal.test/sign-in" }, 401);
  c.set("person", person);
  return next();
};

/** The portal as route tests see it. `locked` lists the cookies the Lock button sent. */
export function testPortal(): Portal & { locked: Array<string | undefined> } {
  const locked: Array<string | undefined> = [];
  return {
    check,
    lock: async (cookie) => {
      locked.push(cookie);
    },
    webUrl: "http://portal.test",
    locked,
  };
}
