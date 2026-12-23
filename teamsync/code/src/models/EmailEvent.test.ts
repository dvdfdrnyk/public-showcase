import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import EmailEvent, { type EmailEventDocument } from './EmailEvent';

let mongod: MongoMemoryServer;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

beforeEach(async () => {
  await EmailEvent.deleteMany({});
});

describe('EmailEvent model — D-13 schema', () => {
  it('creates a send-event document with required fields only', async () => {
    const doc = await EmailEvent.create({
      event_type: 'send',
      recipient: 'user@example.com',
      expires_at: new Date(Date.now() + 90 * 86_400_000),
    });
    expect(doc.event_type).toBe('send');
    expect(doc.recipient).toBe('user@example.com');
    expect(doc.timestamp).toBeInstanceOf(Date);
  });

  it('creates a bounce document with bounce_type + bounce_subtype + diagnostic_code', async () => {
    const doc = await EmailEvent.create({
      event_type: 'bounce',
      recipient: 'bounced@example.com',
      bounce_type: 'Permanent',
      bounce_subtype: 'General',
      diagnostic_code: 'smtp; 550 5.1.1 user unknown',
      expires_at: new Date(Date.now() + 90 * 86_400_000),
    });
    expect(doc.bounce_type).toBe('Permanent');
    expect(doc.bounce_subtype).toBe('General');
    expect(doc.diagnostic_code).toContain('550');
  });

  it('creates a complaint document with complaint_feedback_type', async () => {
    const doc = await EmailEvent.create({
      event_type: 'complaint',
      recipient: 'complaining@example.com',
      complaint_feedback_type: 'abuse',
      expires_at: new Date(Date.now() + 90 * 86_400_000),
    });
    expect(doc.event_type).toBe('complaint');
    expect(doc.complaint_feedback_type).toBe('abuse');
  });

  it('rejects invalid event_type via enum validation', async () => {
    await expect(
      EmailEvent.create({
        event_type: 'invalid_type' as 'send', // intentional cast for negative test
        recipient: 'user@example.com',
        expires_at: new Date(Date.now() + 90 * 86_400_000),
      }),
    ).rejects.toThrow();
  });

  it('rejects missing required field recipient', async () => {
    await expect(
      EmailEvent.create({
        event_type: 'send',
        expires_at: new Date(Date.now() + 90 * 86_400_000),
      } as Partial<EmailEventDocument>),
    ).rejects.toThrow();
  });

  it('has 3 indexes: recipient+timestamp, event_type+timestamp, expires_at TTL', () => {
    const indexes = EmailEvent.schema.indexes() as [Record<string, unknown>, Record<string, unknown>][];
    const recipientTs = indexes.find((i) => i[0].recipient === 1 && i[0].timestamp === -1);
    const eventTypeTs = indexes.find((i) => i[0].event_type === 1 && i[0].timestamp === -1);
    const ttl = indexes.find((i) => i[0].expires_at === 1 && i[1]?.expireAfterSeconds === 0);
    expect(recipientTs).toBeDefined();
    expect(eventTypeTs).toBeDefined();
    expect(ttl).toBeDefined();
  });
});
