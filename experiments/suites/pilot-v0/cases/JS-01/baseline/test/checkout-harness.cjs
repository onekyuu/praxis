const { once } = require('node:events');
const { createServer } = require('node:http');
const { createRequire, registerHooks } = require('node:module');
const { resolve } = require('node:path');

const stateKey = 'praxis.checkout.fixture';
const current = `globalThis[Symbol.for('${stateKey}')]`;
const upstreamAliases = new Map([
  [
    '@evershop/evershop/src/lib/postgres/connection',
    'export const pool = Symbol("checkout fixture pool");',
  ],
  ['@evershop/postgres-query-builder', `export const select = () => ${current}.select();`],
  [
    '@evershop/evershop/bin/lib/normalizePort',
    `const normalizePort = () => ${current}.port; export { normalizePort as "module.exports" };`,
  ],
  [
    '@evershop/evershop/src/lib/router/buildUrl',
    'export const buildUrl = (route, { cart_id, method_id }) => `/${route}/${cart_id}/${method_id}`;',
  ],
  [
    '@evershop/evershop/src/lib/util/httpStatus',
    'export const OK = 200, INVALID_PAYLOAD = 400, INTERNAL_SERVER_ERROR = 500;',
  ],
  [
    '@evershop/evershop/src/lib/util/getConfig',
    'export const getConfig = (_path, fallback) => fallback;',
  ],
]);

const middleware = 'packages/evershop/src/modules/checkout/api/getShippingMethods/sendMethods.js';

async function quoteCheckout(
  t,
  repository,
  { carrierBody = {}, httpStatus = 200, fixedCost } = {},
) {
  const state = {
    port: undefined,
    select() {
      let table;
      const query = {
        from(name) {
          table = name;
          return query;
        },
        leftJoin: () => query,
        on: () => query,
        where: () => query,
        and: () => query,
        or: () => query,
        andWhere: () => query,
        async load() {
          if (table === 'cart') return { sub_total: 20, total_weight: 2 };
          if (table === 'shipping_zone') return { shipping_zone_id: 1 };
          throw new Error(`Unexpected checkout lookup ${table}`);
        },
        async execute() {
          if (table !== 'shipping_method') throw new Error(`Unexpected checkout query ${table}`);
          return [
            {
              uuid: 'ground',
              name: 'Ground',
              calculate_api: fixedCost === undefined ? 'quote' : null,
              cost: fixedCost,
            },
          ];
        },
      };
      return query;
    },
  };

  const requests = [];
  const server = createServer((request, response) => {
    requests.push(request.url);
    response.writeHead(httpStatus, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(carrierBody));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  state.port = server.address().port;
  t.after(() => new Promise((done) => server.close(done)));

  globalThis[Symbol.for(stateKey)] = state;
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const source = upstreamAliases.get(specifier);
      if (!source) return nextResolve(specifier, context);
      return {
        url: `data:text/javascript,${encodeURIComponent(source)}`,
        format: 'module',
        shortCircuit: true,
      };
    },
    load(url, context, nextLoad) {
      const prefix = 'data:text/javascript,';
      if (!url.startsWith(prefix)) return nextLoad(url, context);
      return {
        format: 'module',
        source: decodeURIComponent(url.slice(prefix.length)),
        shortCircuit: true,
      };
    },
  });

  try {
    const projectRequire = createRequire(resolve(repository, 'package.json'));
    const handler = projectRequire(resolve(repository, middleware));

    let status;
    let error;
    let nextCalled = false;
    const response = {
      status(value) {
        status = value;
      },
      json(value) {
        error = value;
      },
    };
    const request = { params: { cart_id: 'cart-1' }, query: { country: 'US' } };
    await handler(request, response, undefined, () => {
      nextCalled = true;
    });
    return { status, body: response.$body, error, nextCalled, requests };
  } finally {
    hooks.deregister();
    delete globalThis[Symbol.for(stateKey)];
  }
}

module.exports = { quoteCheckout };
