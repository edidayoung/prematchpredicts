/** Error codes the server sends; the sign-in pages turn each into the right page. */
export const AUTH_ERRORS = {
  notSignedIn: "auth:not-signed-in",
  needsTwoStep: "auth:needs-two-step",
  noAccess: "auth:no-access",
  forbidden: "auth:forbidden",
} as const;
