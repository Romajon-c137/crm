import assert from "node:assert/strict";
import { test } from "node:test";
import {
  workspaceDestination,
  workspaceRequestScope,
  workspaceSelectionPath,
} from "./workspace-routing.ts";

test("a workspace choice can return only to CRM routes", () => {
  assert.equal(workspaceDestination("/pipeline/abc-123?view=history#activity"), "/pipeline/abc-123?view=history#activity");
  assert.equal(workspaceDestination("/contacts/1"), "/contacts/1");
  assert.equal(workspaceDestination("/chat?channel=abc"), "/chat?channel=abc");
  assert.equal(workspaceDestination("/settings/"), "/settings");
  assert.equal(workspaceDestination("/campaigns"), "/campaigns");
  for (const path of [
    null, "https://other.example/pipeline", "//other.example", "/\\other.example",
    "/workspaces", "/login", "/platform-admin", "/pipeline/../invite", "/pipeline/%2e%2e/invite",
    "/pipeline/%2f%2fother.example", "/en/pipeline",
  ]) assert.equal(workspaceDestination(path), null, String(path));
});

test("selection paths preserve the deep link and available context notices", () => {
  assert.equal(
    workspaceSelectionPath("/contacts/123?view=history", true),
    "/workspaces?next=%2Fcontacts%2F123%3Fview%3Dhistory&changed=1",
  );
  assert.equal(workspaceSelectionPath("//other.example"), "/workspaces");
});

test("account lifecycle requests can run without a workspace", () => {
  assert.equal(workspaceRequestScope("GET", "/auth/workspaces"), "account");
  assert.equal(workspaceRequestScope("GET", "invitations/verify/token"), "account");
  assert.equal(workspaceRequestScope("POST", "invitations/accept-existing"), "account");
  assert.equal(workspaceRequestScope("POST", "auth/logout"), "account");
  assert.equal(workspaceRequestScope("POST", "auth/workspaces"), "selection");
  assert.equal(workspaceRequestScope("POST", "auth/workspaces/select"), "selection");
  assert.equal(workspaceRequestScope("GET", "auth/me"), "workspace");
  assert.equal(workspaceRequestScope("GET", "campaigns/options"), "workspace");
  assert.equal(workspaceRequestScope("POST", "campaigns/preview"), "workspace");
  assert.equal(workspaceRequestScope("PATCH", "auth/password"), "workspace");
  assert.equal(workspaceRequestScope("POST", "invitations"), "workspace");
  assert.equal(workspaceRequestScope("DELETE", "contacts/123"), "workspace");
});

test("phone enrollment uses account requests but invitation management is scoped", () => {
  for (const route of ["preview", "code", "verify", "accept", "google", "reset"]) {
    assert.equal(workspaceRequestScope("POST", "phone/" + route), "account");
  }
  for (const method of ["GET", "POST", "DELETE"]) {
    assert.equal(workspaceRequestScope(method, "phone/invites"), "workspace");
  }
});

test("only the account owns sign-in methods and sessions", () => {
  assert.equal(workspaceRequestScope("GET", "/auth/security"), "account");
  assert.equal(workspaceRequestScope("DELETE", "auth/sessions/01234567-89ab-4def-8123-0123456789ab"), "account");
  assert.equal(workspaceRequestScope("DELETE", "auth/sessions/all"), "workspace");
});
