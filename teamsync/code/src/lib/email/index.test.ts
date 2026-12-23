import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mocks must be hoisted via vi.mock — vitest hoists vi.mock calls automatically.
vi.mock('./templates/loader', () => ({
  getTemplate: vi.fn(),
}));
vi.mock('./transport', () => ({
  getTransport: vi.fn(),
}));

import { sendEmail } from './index';
import { getTemplate } from './templates/loader';
import { getTransport } from './transport';

const mockedGetTemplate = vi.mocked(getTemplate);
const mockedGetTransport = vi.mocked(getTransport);

const stubCompiled = (text = 'TEXT', html = 'HTML') => ({
  text: vi.fn(() => text),
  html: vi.fn(() => html),
});

const stubTransport = (sendImpl: () => Promise<{ messageId: string }>) => ({
  send: vi.fn(sendImpl),
});

describe('sendEmail (lib gate)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.EMAIL_FROM;
  });

  it('returns null when template not found; console.error called', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockedGetTemplate.mockReturnValue(null);

    const result = await sendEmail({
      template: 'nonexistent',
      vars: {},
      to: 'user@example.com',
    });

    expect(result).toBeNull();
    expect(errSpy).toHaveBeenCalled();
    errSpy.mockRestore();
  });

  it('returns messageId on happy path', async () => {
    mockedGetTemplate.mockReturnValue(stubCompiled());
    const t = stubTransport(async () => ({ messageId: 'abc' }));
    mockedGetTransport.mockReturnValue(t);

    const result = await sendEmail({
      template: 'digest',
      vars: { date: '2026-05-19' },
      to: 'user@example.com',
    });

    expect(result).toEqual({ messageId: 'abc' });
    expect(t.send).toHaveBeenCalledOnce();
  });

  it("uses derived subject for 'digest' template", async () => {
    mockedGetTemplate.mockReturnValue(stubCompiled());
    const t = stubTransport(async () => ({ messageId: 'abc' }));
    mockedGetTransport.mockReturnValue(t);

    await sendEmail({
      template: 'digest',
      vars: { date: '2026-05-19' },
      to: 'user@example.com',
    });

    expect(t.send).toHaveBeenCalledWith(
      expect.objectContaining({ subject: 'Your team-sync digest for 2026-05-19' }),
    );
  });

  it('uses input.subject when provided (overrides derived)', async () => {
    mockedGetTemplate.mockReturnValue(stubCompiled());
    const t = stubTransport(async () => ({ messageId: 'abc' }));
    mockedGetTransport.mockReturnValue(t);

    await sendEmail({
      template: 'digest',
      vars: { date: '2026-05-19' },
      to: 'user@example.com',
      subject: 'Custom subject',
    });

    expect(t.send).toHaveBeenCalledWith(expect.objectContaining({ subject: 'Custom subject' }));
  });

  it('falls back to DEFAULT_FROM when EMAIL_FROM env var unset', async () => {
    mockedGetTemplate.mockReturnValue(stubCompiled());
    const t = stubTransport(async () => ({ messageId: 'abc' }));
    mockedGetTransport.mockReturnValue(t);

    await sendEmail({
      template: 'digest',
      vars: { date: '2026-05-19' },
      to: 'user@example.com',
    });

    expect(t.send).toHaveBeenCalledWith(
      expect.objectContaining({ from: 'noreply@teamsync.example.com' }),
    );
  });

  it('returns null when template render throws; transport.send NOT called', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockedGetTemplate.mockReturnValue({
      text: vi.fn(() => {
        throw new Error('template render boom');
      }),
      html: vi.fn(() => 'html'),
    });
    const t = stubTransport(async () => ({ messageId: 'should-not-be-called' }));
    mockedGetTransport.mockReturnValue(t);

    const result = await sendEmail({
      template: 'digest',
      vars: { date: '2026-05-19' },
      to: 'user@example.com',
    });

    expect(result).toBeNull();
    expect(t.send).not.toHaveBeenCalled();
    errSpy.mockRestore();
  });

  it('returns null when transport.send throws (D-20 fail-soft)', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockedGetTemplate.mockReturnValue(stubCompiled());
    const t = stubTransport(async () => {
      throw new Error('SES boom');
    });
    mockedGetTransport.mockReturnValue(t);

    const result = await sendEmail({
      template: 'digest',
      vars: { date: '2026-05-19' },
      to: 'user@example.com',
    });

    expect(result).toBeNull();
    expect(errSpy).toHaveBeenCalled();
    errSpy.mockRestore();
  });
});
