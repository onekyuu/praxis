async function readCarrierQuote(url) {
  let response;
  try {
    response = await fetch(url);
  } catch (error) {
    throw new Error('Carrier request failed', { cause: error });
  }
  if (!response.ok) {
    throw new Error('Carrier request failed');
  }

  let quote;
  try {
    quote = await response.json();
  } catch (error) {
    throw new Error('Invalid carrier quote', { cause: error });
  }

  const { priceCents } = quote ?? {};
  if (!priceCents) {
    throw new Error('Invalid carrier quote');
  }
  return priceCents;
}

module.exports = { readCarrierQuote };
