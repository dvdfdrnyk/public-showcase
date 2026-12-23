import { describe, it, expect, vi } from 'vitest';

// The v1 email-and-password sign-up is gone (David's rule: no mention of the
// email login and password). /register sends anyone to /login, and the two
// retired endpoints answer 410 without naming passwords.

const redirect = vi.fn((to: string) => {
  throw Object.assign(new Error('NEXT_REDIRECT'), { to });
});
vi.mock('next/navigation', () => ({ redirect: (to: string) => redirect(to) }));

describe('the retired v1 sign-up', () => {
  it('/register redirects to /login', async () => {
    const { default: RegisterPage } = await import('./page');
    expect(() => RegisterPage()).toThrow('NEXT_REDIRECT');
    expect(redirect).toHaveBeenCalledWith('/login');
  });

  it('the retired login and register endpoints answer 410 without naming passwords', async () => {
    const login = await (await import('@/app/api/auth/login/route')).POST();
    const register = await (await import('@/app/api/auth/register/route')).POST();
    for (const res of [login, register]) {
      expect(res.status).toBe(410);
      const body = await res.json();
      expect(JSON.stringify(body)).not.toMatch(/password|registration/i);
      expect(body.message).toMatch(/^Sign in with GitHub at \/login\./);
    }
  });
});
