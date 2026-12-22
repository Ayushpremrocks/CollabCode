import { AuthPageLayout } from '../components/auth/AuthPageLayout';

/**
 * CollabCode Sign In Page.
 * Uses built-in email/password authentication backed by Spring Security + JWT.
 */
export function LoginPage() {
  return <AuthPageLayout initialMode="signin" />;
}
