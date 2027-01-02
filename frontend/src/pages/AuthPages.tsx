import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { get, post } from '../api/client';
import type { Organization, Paginated } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { PortalFooter, PortalHeader } from '../components/Layout';
import { Benefits, Hero, ShieldIcon, Tile } from '../components/Tiles';
import { ErrorBox, Field, Notice, PasswordInput } from '../components/ui';
import { PORTAL } from '../lib/portal';
import { usePageTitle } from '../lib/usePageTitle';
import { useLoad } from '../lib/useLoad';

const DEMO_PASSWORD = 'OpenPermit-Demo-2027';
const DEMO_ACCOUNTS = [
  { email: 'water@openpermit.demo', who: 'Khanepani (applicant)' },
  { email: 'budhanilkantha@openpermit.demo', who: 'Budhanilkantha Municipality (approves)' },
  { email: 'ward3@openpermit.demo', who: 'Ward No. 3 office' },
  { email: 'tokha@openpermit.demo', who: 'Tokha Municipality' },
  { email: 'telecom@openpermit.demo', who: 'Nepal Telecom' },
  { email: 'contractor@openpermit.demo', who: 'Contractor' },
  { email: 'admin@openpermit.demo', who: 'Administrator' },
];

/** How organizations are grouped in the registration list. */
const ORG_GROUPS = [
  { type: 'UTILITY_PROVIDER', label: 'Utilities and service providers' },
  { type: 'AUTHORITY', label: 'Municipalities and ward offices' },
  { type: 'CONTRACTOR', label: 'Contractors' },
] as const;
const NOT_LISTED = 'not-listed';

const BENEFITS = [
  'Apply online and mark the route on a map',
  'See which municipality will approve, before you send',
  'Find clashes with other departments early',
  'Track every application and the road work',
  'Get notices when something needs you',
];

/** The four steps, shown below the sign-in and registration forms. */
function HowItWorks() {
  return (
    <section className="card how" id="how">
      <h2>
        How approval works <span lang="ne">· स्वीकृति कसरी हुन्छ</span>
      </h2>
      <ol className="steps-info">
        <li>
          <span>
            <strong>A utility applies online.</strong> For example, Khanepani marks the route of a
            new water pipe on the map and chooses the dates.
          </span>
        </li>
        <li>
          <span>
            <strong>The system finds who approves:</strong> the <strong>municipality</strong> where
            the road is. If the route crosses into a neighbouring one, both approve. The{' '}
            <strong>ward office</strong> is informed.
          </span>
        </li>
        <li>
          <span>
            <strong>Clashes are found early.</strong> If another department plans to dig at the same
            place and time, everyone is told and can agree to share one trench.
          </span>
        </li>
        <li>
          <span>
            <strong>The municipality decides.</strong> The contractor does the work and the
            municipality checks the road is properly restored.
          </span>
        </li>
      </ol>
    </section>
  );
}

export function LoginPage() {
  usePageTitle('Sign in');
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
    <>
      <PortalHeader right={<a href="#signin" className="topbar-link">Sign in</a>} />
      <Hero title={PORTAL.name} nepali={PORTAL.nameNe}>
        <p className="hero-sub">
          Apply for and track permission to dig up public roads: for utilities, municipalities, ward
          offices and contractors.
        </p>
      </Hero>
      <main className="landing">
        <div className="landing-grid">
          <section className="signin-card" id="signin">
            <div className="signin-head">
              <ShieldIcon glyph="person" />
              <div>
                <h2>Sign in</h2>
                <span lang="ne">साइन इन गर्नुहोस्</span>
              </div>
            </div>
            <div className="signin-body">
              {state?.message && <Notice>{state.message}</Notice>}
              <form onSubmit={submit}>
                <Field label="Email">
                  <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
                </Field>
                <Field label="Password">
                  <PasswordInput autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
                </Field>
                <ErrorBox message={error} />
                <button className="btn btn-primary btn-wide" disabled={busy}>
                  {busy ? 'Signing in…' : 'Sign in'}
                </button>
              </form>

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
          </section>
          <div className="side-tiles">
            <Tile to="/register" title="Register an account" nepali="खाता दर्ता गर्नुहोस्" glyph="document" />
            <Tile
              to="/register-organization"
              title="Register an organization"
              nepali="संस्था दर्ता गर्नुहोस्"
              glyph="apply"
            />
          </div>
        </div>
        <Benefits title="This system lets you:" items={BENEFITS} />
        <HowItWorks />
      </main>
      <PortalFooter />
    </>
  );
}

export function RegisterPage() {
  usePageTitle('Register an account');
  const organizations = useLoad(() =>
    get<Paginated<Organization>>('/auth/organizations?limit=100&sortOrder=asc'),
  );
  const [form, setForm] = useState({ name: '', email: '', password: '', organizationId: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const notListed = form.organizationId === NOT_LISTED;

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
      <>
      <PortalHeader right={<Link to="/login" className="topbar-link">Sign in</Link>} />
      <Hero title="Request sent" nepali="अनुरोध पठाइयो" />
      <main className="landing">
        <div className="card narrow">
          <Notice tone="success">
            Your request to join <strong>{done}</strong> has been sent. An administrator will check it.
            You can sign in as soon as it is approved.
          </Notice>
          <Link to="/login" className="btn btn-primary btn-wide">
            Back to sign in
          </Link>
        </div>
      </main>
      <PortalFooter />
      </>
    );
  }

  return (
    <>
    <PortalHeader right={<Link to="/login" className="topbar-link">Sign in</Link>} />
    <Hero title="Register an account" nepali="खाता दर्ता गर्नुहोस्" />
    <main className="landing">
    <div className="landing-grid">
      <form className="card" onSubmit={submit}>
        <h2>Your details</h2>
        <p className="muted">
          Tell us who you are and which organization you work for. An administrator will confirm
          that you work there before you can sign in.
        </p>
        <Field label="Your full name">
          <input required minLength={2} value={form.name} onChange={set('name')} />
        </Field>
        <Field label="Email">
          <input type="email" required autoComplete="email" value={form.email} onChange={set('email')} />
        </Field>
        <Field label="Choose a password" hint="At least 12 characters. A short sentence works well.">
          <PasswordInput required minLength={12} autoComplete="new-password" value={form.password} onChange={set('password')} />
        </Field>
        <Field label="Which organization do you work for?">
          <select required value={form.organizationId} onChange={set('organizationId')}>
            <option value="">Choose your organization…</option>
            {ORG_GROUPS.map((group) => {
              const members = (organizations.data?.data ?? []).filter((org) => org.type === group.type);
              return members.length > 0 ? (
                <optgroup key={group.type} label={group.label}>
                  {members.map((org) => (
                    <option key={org.id} value={org.id}>
                      {org.name}
                    </option>
                  ))}
                </optgroup>
              ) : null;
            })}
            <option value={NOT_LISTED}>My organization is not in this list</option>
          </select>
        </Field>
        {notListed ? (
          <Notice tone="warning">
            <strong>Your organization needs to be registered first.</strong> If you are authorized to
            represent it, register it with its documents (registration and PAN certificates, an
            authorization letter and your ID). The administrator checks them and, once approved, you
            can sign in straight away.
            <div className="row">
              <Link to="/register-organization" className="btn btn-primary btn-small">
                Register your organization
              </Link>
              <Link to="/registration-status" className="btn btn-ghost btn-small">
                Check a request I sent
              </Link>
            </div>
          </Notice>
        ) : (
          <p className="field-help">
            Only organizations registered in this system are listed. The administrator adds each
            utility, municipality, ward office and contractor, and then confirms that you work there,
            so nobody can sign up pretending to be from another office.
          </p>
        )}
        <ErrorBox message={error ?? organizations.error} />
        <button className="btn btn-primary btn-wide" disabled={busy || notListed}>
          {busy ? 'Sending…' : 'Send my request'}
        </button>
        <p className="center">
          Already have an account? <Link to="/login">Sign in</Link>
        </p>
      </form>
      <Benefits
        title="An account lets you:"
        items={[
          'Apply for permits for your organization',
          'Save applications and finish them later',
          'Respond when other work clashes with yours',
          'Receive notices about decisions and clashes',
        ]}
      />
    </div>
    <HowItWorks />
    </main>
    <PortalFooter />
    </>
  );
}
