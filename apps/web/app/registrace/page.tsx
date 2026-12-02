import type { Metadata } from 'next';
import { AuthPage, InviteOnlyPage } from '../access';
export const metadata: Metadata = { title: 'Registrace · Softema Hub', robots: { index: false, follow: false } };
// The database version has no public sign-up; the demo keeps its sample registration.
export default function Page() { return process.env.NEXT_PUBLIC_APP_MODE === 'live' ? <InviteOnlyPage /> : <AuthPage mode="register" />; }
