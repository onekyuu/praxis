This fixture mounts InvenTree's SalesOrderTable with the real API, table, and UI
providers. From src/frontend, run `node pilot/smoke.mjs` after installing the
locked packages and Playwright Chromium. The smoke check serves a local fixture
at `/pilot/sales.html` and intercepts the sales API via Playwright.

To simulate a background invalidation in that browser page, dispatch
`new Event('pilot:orders-changed')` on `window`. The browser then uses the existing
React Query client to refetch the active orders query.
