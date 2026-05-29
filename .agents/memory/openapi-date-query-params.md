---
name: OpenAPI date query params generate zod.date()
description: Why query params with format:date break server-side validation in this contract-first repo
---

# OpenAPI `format: date` query params reject Express query strings

A query parameter declared as `type: string` + `format: date` in `lib/api-spec/openapi.yaml`
makes Orval generate `zod.date()` (a non-coercing Date validator) in `lib/api-zod`.

**Why this breaks:** Express `req.query.*` values are always strings. Passing a string
into `zod.date()` fails `safeParse`, so the route returns HTTP 400 for every otherwise-valid
request. (Integer params avoid this because Orval emits `zod.coerce.number()`.)

**How to apply:** For date query params, use `type: string` with a `pattern`
(e.g. `'^\d{4}-\d{2}-\d{2}$'`) instead of `format: date`. That generates
`zod.coerce.string().regex(...)`, which accepts the query string. Re-run
`pnpm --filter @workspace/api-spec run codegen` after changing the spec.
