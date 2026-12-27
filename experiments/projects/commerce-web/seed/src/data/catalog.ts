import 'server-only';

export const stock = [
  {
    sku: 'linen',
    name: '细麻纸',
    size: 'A4 · 20 张',
    priceFen: 1680,
    costFen: 940,
    listed: true,
    available: 2,
    delayMs: 800,
  },
  {
    sku: 'snow',
    name: '雪白棉纸',
    size: 'A5 · 10 张',
    priceFen: 990,
    costFen: 650,
    listed: true,
    available: 9,
    delayMs: 40,
  },
  {
    sku: 'rush',
    name: '芦苇纸',
    size: 'A3 · 5 张',
    priceFen: 2100,
    costFen: 1100,
    listed: false,
    available: 0,
    delayMs: 150,
  },
];
