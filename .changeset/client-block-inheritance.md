---
'@redocly/openapi-core': minor
'@redocly/cli': minor
---

Changed the `generate-client` command so that an API's own `client` block overrides the top-level `client` block key by key, instead of replacing it.
Keys that the API block does not set keep their top-level values.
