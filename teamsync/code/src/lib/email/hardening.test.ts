import { describe, it, expect, vi, afterEach } from 'vitest';

const createTransport = vi.hoisted(() => vi.fn(() => ({ sendMail: vi.fn() })));
vi.mock('nodemailer', () => ({ default: { createTransport }, createTransport }));

afterEach(() => {
  vi.resetModules();
  createTransport.mockClear();
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_PORT;
});

describe('email hardening', () => {
  it('logs keep only the first letter and the domain of an address', async () => {
    const { maskEmail } = await import('./index');
    expect(maskEmail('jane.doe@example.com')).toBe('j***@example.com');
    expect(maskEmail('not-an-address')).toBe('***');
  });

  it('SMTP requires STARTTLS off port 465, and uses implicit TLS on 465', async () => {
    process.env.SMTP_HOST = 'smtp.example.com';
    process.env.SMTP_PORT = '587';
    const { smtpTransport } = await import('./transports/smtp-transport');
    await smtpTransport.send({ from: 'a@example.com', to: 'b@example.com', subject: 's', text: 't', html: '<p>t</p>' }).catch(() => {});
    expect(createTransport).toHaveBeenCalledWith(expect.objectContaining({ secure: false, requireTLS: true }));

    vi.resetModules();
    createTransport.mockClear();
    process.env.SMTP_PORT = '465';
    const again = await import('./transports/smtp-transport');
    await again.smtpTransport.send({ from: 'a@example.com', to: 'b@example.com', subject: 's', text: 't', html: '<p>t</p>' }).catch(() => {});
    expect(createTransport).toHaveBeenCalledWith(expect.objectContaining({ secure: true, requireTLS: false }));
  });
});
