import AuthGuard from '@/components/AuthGuard';

export default function SignedInLayout({ children }) {
  return <AuthGuard>{children}</AuthGuard>;
}
