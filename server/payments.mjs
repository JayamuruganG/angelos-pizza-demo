import { createHmac, timingSafeEqual } from 'node:crypto';

export const demoPayments = {
  async authorize({ orderId, outcome }) {
    if (outcome !== 'approved') return null;
    return { state: 'demo_paid', reference: `demo_${orderId}` };
  },
};

export function verifyWorldlineWebhook(body, headers, config) {
  if (!Buffer.isBuffer(body) || headers['x-gcs-keyid'] !== config.keyId ||
      typeof headers['x-gcs-signature'] !== 'string') return false;

  const actual = Buffer.from(headers['x-gcs-signature'], 'base64');
  const expected = createHmac('sha256', config.secret).update(body).digest();
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
