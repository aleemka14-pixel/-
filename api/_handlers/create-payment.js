import createDepositHandler from './create-deposit.js';

/**
 * Vercel Serverless Function Handler: create-payment (Alias for create-deposit)
 * Consolidates duplicate payment creation routes into the single authoritative deposit pipeline.
 */
export default async function handler(req, res) {
  return await createDepositHandler(req, res);
}

