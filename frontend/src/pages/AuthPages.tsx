import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { get, post } from '../api/client';
import type { Organization, Paginated } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { ErrorBox, Field, Notice } from '../components/ui';
import { ORG_TYPE } from '../lib/labels';
import { useLoad } from '../lib/useLoad';

const DEMO_PASSWORD = 'OpenPermit-Demo-2027';
const DEMO_ACCOUNTS = [
  { email: 'water@openpermit.demo', who: 'Water company' },
  { email: 'telecom@openpermit.demo', who: 'Telephone company' },
  { email: 'reviewer@openpermit.demo', who: 'City reviewer' },
  { email: 'contractor@openpermit.demo', who: 'Contractor' },
  { email: 'admin@openpermit.demo', who: 'Administrator' },
];

export function LoginPage() {
  const { user, signIn } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state as { message?: string; from?: string } | null;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/" replace />;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await signIn(email, password);
      navigate(state?.from ?? '/', { replace: true });
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <div className="auth-card card">
        <div className="auth-title">
          <img src="/favicon.svg" alt="" width={44} height={44} />
          <div>
            <h1>OpenPermit</h1>
            <p className="muted">Permits for road work. Dig once, restore once.</p>
          </div>
        </div>

        {state?.message && <Notice>{state.message}</Notice>}

        <form onSubmit={submit}>
          <Field label="Email">
            <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Password">
            <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <ErrorBox message={error} />
          <button className="btn btn-primary btn-wide" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        <p className="center">
          New here? <Link to="/register">Create an account</Link>
        </p>

        {import.meta.env.DEV && (
          <details className="demo">
            <summary>Try it with a demo account</summary>
            <p className="muted small">Fills in the form for you (password: {DEMO_PASSWORD}).</p>
            <div className="demo-grid">
              {DEMO_ACCOUNTS.map((account) => (
                <button
                  key={account.email}
                  type="button"
                  className="btn btn-ghost btn-small"
                  onClick={() => {
                    setEmail(account.email);
                    setPassword(DEMO_PASSWORD);
                  }}
                >
                  {account.who}
                </button>
              ))}
            </div>
          </details>
        )}
      </div>
    </main>
  );
}

export function RegisterPage() {
  const organizations = useLoad(() =>
    get<Paginated<Organization>>('/auth/organizations?limit=100&sortOrder=asc'),
  );
  const [form, setForm] = useState({ name: '', email: '', password: '', organizationId: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm({ ...form, [key]: e.target.value });

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await post('/auth/register', form);
      const org = organizations.data?.data.find((o) => o.id === form.organizationId);
      setDone(org?.name ?? 'the organization');
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  if (done) {
    return (
      <main className="auth-page">
        <div className="auth-card card">
          <h1>Thank you!</h1>
          <Notice tone="success">
            Your request to join <strong>{done}</strong> has been sent. An administrator will check it.
            You can sign in as soon as it is approved.
          </Notice>
          <Link to="/login" className="btn btn-primary btn-wide">
            Back to sign in
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="auth-page">
      <form className="auth-card card" onSubmit={submit}>
        <h1>Create an account</h1>
        <p className="muted">Tell us who you are and which organization you work for.</p>
        <Field label="Your full name">
          <input required minLength={2} value={form.name} onChange={set('name')} />
        </Field>
        <Field label="Email">
          <input type="email" required autoComplete="email" value={form.email} onChange={set('email')} />
        </Field>
        <Field label="Choose a password" hint="At least 12 characters. A short sentence works well.">
          <input type="password" required minLength={12} autoComplete="new-password" value={form.password} onChange={set('password')} />
        </Field>
        <Field label="Your organization">
          <select required value={form.organizationId} onChange={set('organizationId')}>
            <option value="">Select your organization…</option>
            {organizations.data?.data.map((org) => (
              <option key={org.id} value={org.id}>
                {org.name} ({ORG_TYPE[org.type]})
              </option>
            ))}
          </select>
        </Field>
        <ErrorBox message={error ?? organizations.error} />
        <button className="btn btn-primary btn-wide" disabled={busy}>
          {busy ? 'Sending…' : 'Send my request'}
        </button>
        <p className="center">
          Already have an account? <Link to="/login">Sign in</Link>
        </p>
      </form>
    </main>
  );
}
