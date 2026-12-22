import { AuthPageLayout } from '../components/auth/AuthPageLayout';

/**
 * CollabCode Register / Sign Up Page.
 * Uses built-in email/username/password registration backed by Spring Security + BCrypt + JWT.
 */
export function RegisterPage() {
  return <AuthPageLayout initialMode="signup" />;
}
