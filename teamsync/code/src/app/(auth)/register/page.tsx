import { redirect } from 'next/navigation';

/**
 * /register: the v1 email-and-password sign-up, retired. New members sign in
 * with GitHub at /login and a team admin approves them, so an old link or
 * bookmark goes there. (The proxy already sends a signed-out visitor to
 * /login; this covers a signed-in one, who used to see the old form.)
 */
export default function RegisterPage(): never {
  redirect('/login');
}
