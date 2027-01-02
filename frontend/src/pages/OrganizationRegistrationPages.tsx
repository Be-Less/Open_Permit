import { useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { get, post } from '../api/client';
import type {
  RegistrationDocumentKind,
  RegistrationRequirements,
  RequestableType,
  RequestStatus,
  RequirementDocument,
  UploadSlot,
} from '../api/types';
import { Icon, type IconName } from '../components/Icon';
import { PortalFooter, PortalHeader } from '../components/Layout';
import { Hero } from '../components/Tiles';
import { useToast } from '../components/Toasts';
import { ErrorBox, Field, Loading, Notice, PasswordInput, Steps } from '../components/ui';
import { formatDateTime } from '../lib/labels';
import { formatBytes, suggestCode } from '../lib/format';
import { usePageTitle } from '../lib/usePageTitle';
import { useLoad } from '../lib/useLoad';

const TYPES: { type: RequestableType; icon: IconName; title: string; text: string }[] = [
  {
    type: 'UTILITY_PROVIDER',
    icon: 'drop',
    title: 'Utility or service provider',
    text: 'Water, telephone / internet, electricity, gas… Applies for permission to dig.',
  },
  {
    type: 'CONTRACTOR',
    icon: 'cone',
    title: 'Contractor',
    text: 'A company hired by utilities to do the digging and restore the road.',
  },
  {
    type: 'AUTHORITY',
    icon: 'building',
    title: 'Government office',
    text: 'A municipality, ward office or road authority that approves or is informed of work.',
  },
];

/** What each document is, in a sentence, shown beside its upload button. */
const DOCUMENT_HINT: Record<RegistrationDocumentKind, string> = {
  REGISTRATION_CERTIFICATE: 'From the Office of the Company Registrar (or the body your organization is registered with).',
  PAN_VAT_CERTIFICATE: 'Your PAN / VAT registration certificate from the Inland Revenue Department.',
  AUTHORIZATION_LETTER: 'On your letterhead, signed by the head of the organization, naming the contact person below.',
  CONTACT_ID: "The contact person's citizenship certificate or staff ID card.",
  OPERATING_LICENSE: 'Your licence or mandate to operate the service, if you have one.',
  CONTRACTOR_LICENSE: 'Your contractor licence showing its class, if the municipality requires one.',
  OFFICIAL_LETTER: 'Signed by the head of office (for example the Chief Administrative Officer), naming the contact person.',
  OTHER: 'Anything else that helps the administrator check your request.',
};

const STEPS = ['Organization', 'Contact person', 'Documents', 'Check & send'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Files = Partial<Record<RegistrationDocumentKind, File[]>>;

/** One document row: what it is, and the chosen file(s). */
function DocumentPicker({
  doc,
  required,
  files,
  accept,
  maxBytes,
  onChange,
}: {
  doc: RequirementDocument;
  required: boolean;
  files: File[];
  accept: string[];
  maxBytes: number;
  onChange: (files: File[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);

  function add(chosen: FileList | null) {
    setProblem(null);
    const list = [...(chosen ?? [])];
    const wrong = list.find((f) => !accept.includes(f.type));
    const big = list.find((f) => f.size > maxBytes);
    if (wrong) return setProblem(`${wrong.name} is not a PDF, JPG or PNG file.`);
    if (big) return setProblem(`${big.name} is ${formatBytes(big.size)}; the limit is ${formatBytes(maxBytes)}.`);
    onChange([...files, ...list].slice(0, doc.maxFiles));
    if (input.current) input.current.value = '';
  }

  const full = files.length >= doc.maxFiles;
  return (
    <li className={`doc-row${files.length ? ' doc-done' : ''}`}>
      <span className="doc-icon">
        <Icon name={files.length ? 'checkCircle' : 'file'} size={22} />
      </span>
      <div className="doc-main">
        <div className="doc-title">
          {doc.label} {required ? <span className="req">Required</span> : <span className="opt">Optional</span>}
        </div>
        <div className="muted small">{DOCUMENT_HINT[doc.kind]}</div>
        {files.map((file, i) => (
          <div key={`${file.name}-${i}`} className="doc-file">
            <Icon name="file" size={16} /> {file.name} <span className="muted">· {formatBytes(file.size)}</span>
            <button type="button" className="link" onClick={() => onChange(files.filter((_, j) => j !== i))}>
              Remove
            </button>
          </div>
        ))}
        {problem && <div className="doc-problem">{problem}</div>}
      </div>
      <input
        ref={input}
        type="file"
        hidden
        accept={accept.join(',')}
        multiple={doc.maxFiles > 1}
        onChange={(e) => add(e.target.files)}
      />
      {!full && (
        <button type="button" className="btn btn-secondary btn-small" onClick={() => input.current?.click()}>
          <Icon name="plus" size={18} /> {files.length ? 'Add another' : 'Choose file'}
        </button>
      )}
    </li>
  );
}

export function RegisterOrganizationPage() {
  usePageTitle('Register your organization');
  const requirements = useLoad(() => get<RegistrationRequirements>('/organization-requests/requirements'));
  const [step, setStep] = useState(1);
  const [type, setType] = useState<RequestableType | null>(null);
  const [org, setOrg] = useState({
    name: '',
    code: '',
    panNumber: '',
    registrationNumber: '',
    address: '',
    phone: '',
    officialEmail: '',
  });
  const [codeEdited, setCodeEdited] = useState(false);
  const [contact, setContact] = useState({ contactName: '', contactPosition: '', contactEmail: '', contactPassword: '' });
  const [files, setFiles] = useState<Files>({});
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reference, setReference] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const toast = useToast();

  const rules = type && requirements.data ? requirements.data.types[type] : null;
  const setOrgField = (key: keyof typeof org) => (e: { target: { value: string } }) => {
    const value = e.target.value;
    setOrg((now) => ({
      ...now,
      [key]: value,
      ...(key === 'name' && !codeEdited && { code: suggestCode(value) }),
    }));
  };
  const setContactField = (key: keyof typeof contact) => (e: { target: { value: string } }) =>
    setContact((now) => ({ ...now, [key]: e.target.value }));

  const orgProblem = !type
    ? 'Choose what kind of organization you are.'
    : org.name.trim().length < 2
      ? 'Enter the organization’s name.'
      : !/^[A-Z0-9][A-Z0-9-]{1,49}$/.test(org.code)
        ? 'The short code needs 2 or more letters or digits (hyphens allowed).'
        : rules?.panRequired && !org.panNumber
          ? 'Enter your PAN number.'
          : org.panNumber && !/^\d{9}$/.test(org.panNumber)
            ? 'A PAN number has 9 digits.'
            : org.address.trim().length < 5
              ? 'Enter the office address.'
              : !/^\+?[0-9][0-9 ()-]{5,28}$/.test(org.phone.trim())
                ? 'Enter a phone number.'
                : !EMAIL.test(org.officialEmail.trim())
                  ? 'Enter the organization’s official email.'
                  : null;
  const contactProblem =
    contact.contactName.trim().length < 2
      ? 'Enter the contact person’s full name.'
      : contact.contactPosition.trim().length < 2
        ? 'Enter their position, for example “IT Officer”.'
        : !EMAIL.test(contact.contactEmail.trim())
          ? 'Enter the email they will sign in with.'
          : contact.contactPassword.length < 12
            ? 'Choose a password of at least 12 characters.'
            : null;
  const missing = (rules?.required ?? []).filter((d) => !files[d.kind]?.length);

  async function send(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const fields = Object.fromEntries(
      Object.entries({ ...org, ...contact }).map(([key, value]) => [key, key === 'contactPassword' ? value : value.trim()]),
    );
    const chosen = Object.entries(files).flatMap(([kind, list]) => (list ?? []).map((file) => ({ kind, file })));
    try {
      let result: { reference: string };
      if (requirements.data?.uploadMode === 'direct') {
        // Each file goes straight to private storage with a one-file credential;
        // the form then sends only the tickets, and the server checks every file.
        const { put } = await import('@vercel/blob/client');
        const documents = [];
        for (const [i, { kind, file }] of chosen.entries()) {
          setProgress(`Uploading document ${i + 1} of ${chosen.length}…`);
          const slot = await post<UploadSlot>('/organization-requests/upload-slots');
          await put(slot.pathname, file, { access: 'private', token: slot.clientToken, contentType: file.type });
          documents.push({ kind, originalName: file.name, ticket: slot.ticket });
        }
        setProgress('Sending your request…');
        result = await post('/organization-requests/from-uploads', { type, ...fields, documents });
      } else {
        const form = new FormData();
        form.append('type', type!);
        for (const [key, value] of Object.entries(fields)) if (value) form.append(key, value);
        for (const { kind, file } of chosen) form.append(kind, file, file.name);
        setProgress('Sending your request…');
        result = await post<{ reference: string }>('/organization-requests', form);
      }
      setReference(result.reference);
      window.scrollTo({ top: 0 });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  if (reference) {
    return (
      <>
        <PortalHeader right={<Link to="/login" className="topbar-link">Sign in</Link>} />
        <Hero title="Request sent" nepali="अनुरोध पठाइयो" />
        <main className="landing">
          <section className="card narrow center">
            <span className="page-message-icon">
              <Icon name="checkCircle" size={40} />
            </span>
            <h2>Thank you. We have your request.</h2>
            <p>Your reference number is</p>
            <p className="reference">{reference}</p>
            <button
              type="button"
              className="btn btn-ghost btn-small"
              onClick={() => navigator.clipboard?.writeText(reference).then(() => toast({ title: 'Reference copied' }))}
            >
              Copy reference
            </button>
            <ol className="next-steps">
              <li>The administrator checks your documents, usually within a few working days.</li>
              <li>They may contact you at {org.officialEmail.trim()} or {org.phone.trim()}.</li>
              <li>
                Once approved, {contact.contactName.trim()} can sign in straight away with{' '}
                <strong>{contact.contactEmail.trim().toLowerCase()}</strong>.
              </li>
            </ol>
            <div className="row center-row">
              <Link to={`/registration-status?reference=${reference}`} className="btn btn-primary">
                Check the status
              </Link>
              <Link to="/login" className="btn btn-ghost">
                Back to sign in
              </Link>
            </div>
          </section>
        </main>
        <PortalFooter />
      </>
    );
  }

  return (
    <>
      <PortalHeader right={<Link to="/login" className="topbar-link">Sign in</Link>} />
      <Hero title="Register your organization" nepali="संस्था दर्ता गर्नुहोस्">
        <p className="hero-sub">
          For utilities, contractors and government offices that are not yet in the system. The
          administrator checks your documents before your organization is added.
        </p>
      </Hero>
      <main className="landing">
        <Steps names={STEPS} step={step} />
        {requirements.loading && !requirements.data ? (
          <section className="card">
            <Loading />
          </section>
        ) : (
          <form className="card" onSubmit={send}>
            <ErrorBox message={requirements.error} />

            {step === 1 && (
              <>
                <h2>Your organization</h2>
                <p className="field-label">What kind of organization is it?</p>
                <div className="type-cards" role="radiogroup">
                  {TYPES.map((t) => (
                    <button
                      key={t.type}
                      type="button"
                      role="radio"
                      aria-checked={type === t.type}
                      className={`type-card${type === t.type ? ' type-on' : ''}`}
                      onClick={() => setType(t.type)}
                    >
                      <Icon name={t.icon} size={26} />
                      <strong>{t.title}</strong>
                      <span>{t.text}</span>
                    </button>
                  ))}
                </div>
                <Field label="Full registered name">
                  <input value={org.name} onChange={setOrgField('name')} maxLength={150} placeholder="e.g. Nepal Water Supply Corporation" />
                </Field>
                <div className="grid-2">
                  <Field label="Short code" hint="How your organization appears in lists. Suggested from the name; you can change it.">
                    <input
                      value={org.code}
                      maxLength={50}
                      onChange={(e) => {
                        setCodeEdited(true);
                        setOrg((now) => ({ ...now, code: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '') }));
                      }}
                    />
                  </Field>
                  <Field
                    label={`PAN number${rules && !rules.panRequired ? ' (optional)' : ''}`}
                    hint="9 digits, as on your PAN certificate."
                  >
                    <input
                      inputMode="numeric"
                      value={org.panNumber}
                      maxLength={9}
                      onChange={(e) => setOrg((now) => ({ ...now, panNumber: e.target.value.replace(/\D/g, '') }))}
                    />
                  </Field>
                </div>
                <div className="grid-2">
                  <Field label="Registration number (optional)">
                    <input value={org.registrationNumber} onChange={setOrgField('registrationNumber')} maxLength={60} />
                  </Field>
                  <Field label="Office phone">
                    <input type="tel" value={org.phone} onChange={setOrgField('phone')} placeholder="+977-1-4412345" />
                  </Field>
                </div>
                <Field label="Office address">
                  <input value={org.address} onChange={setOrgField('address')} maxLength={300} placeholder="e.g. Tripureshwor, Kathmandu" />
                </Field>
                <Field label="Official email" hint="The organization’s general email, used to contact you about this request.">
                  <input type="email" value={org.officialEmail} onChange={setOrgField('officialEmail')} />
                </Field>
                <div className="row">
                  <button type="button" className="btn btn-primary" disabled={Boolean(orgProblem)} onClick={() => setStep(2)}>
                    Next: contact person <Icon name="arrowRight" size={18} />
                  </button>
                  <Link to="/register" className="btn btn-ghost">
                    Cancel
                  </Link>
                </div>
                {orgProblem && <p className="muted small">{orgProblem}</p>}
              </>
            )}

            {step === 2 && (
              <>
                <h2>Contact person</h2>
                <Notice>
                  This person gets the organization’s first account and can later ask colleagues to join.
                  The authorization letter must name them.
                </Notice>
                <div className="grid-2">
                  <Field label="Full name">
                    <input value={contact.contactName} onChange={setContactField('contactName')} maxLength={100} />
                  </Field>
                  <Field label="Position">
                    <input value={contact.contactPosition} onChange={setContactField('contactPosition')} maxLength={100} placeholder="e.g. IT Officer" />
                  </Field>
                </div>
                <Field label="Email to sign in with">
                  <input type="email" autoComplete="email" value={contact.contactEmail} onChange={setContactField('contactEmail')} />
                </Field>
                <Field label="Choose a password" hint="At least 12 characters. A short sentence works well.">
                  <PasswordInput
                    autoComplete="new-password"
                    minLength={12}
                    value={contact.contactPassword}
                    onChange={setContactField('contactPassword')}
                  />
                </Field>
                <div className="row">
                  <button type="button" className="btn btn-ghost" onClick={() => setStep(1)}>
                    ← Back
                  </button>
                  <button type="button" className="btn btn-primary" disabled={Boolean(contactProblem)} onClick={() => setStep(3)}>
                    Next: documents <Icon name="arrowRight" size={18} />
                  </button>
                </div>
                {contactProblem && <p className="muted small">{contactProblem}</p>}
              </>
            )}

            {step === 3 && rules && requirements.data && (
              <>
                <h2>Documents</h2>
                <p className="muted">
                  Upload a clear scan or photo of each. PDF, JPG or PNG, up to{' '}
                  {formatBytes(requirements.data.maxFileBytes)} each. Only the administrator can see them.
                </p>
                <ul className="doc-list">
                  {[...rules.required.map((d) => ({ d, required: true })), ...rules.optional.map((d) => ({ d, required: false }))].map(
                    ({ d, required }) => (
                      <DocumentPicker
                        key={d.kind}
                        doc={d}
                        required={required}
                        files={files[d.kind] ?? []}
                        accept={requirements.data!.acceptedTypes}
                        maxBytes={requirements.data!.maxFileBytes}
                        onChange={(list) => setFiles((now) => ({ ...now, [d.kind]: list }))}
                      />
                    ),
                  )}
                </ul>
                <div className="row">
                  <button type="button" className="btn btn-ghost" onClick={() => setStep(2)}>
                    ← Back
                  </button>
                  <button type="button" className="btn btn-primary" disabled={missing.length > 0} onClick={() => setStep(4)}>
                    Next: check &amp; send <Icon name="arrowRight" size={18} />
                  </button>
                </div>
                {missing.length > 0 && (
                  <p className="muted small">Still needed: {missing.map((d) => d.label).join(', ')}.</p>
                )}
              </>
            )}

            {step === 4 && rules && (
              <>
                <h2>Check and send</h2>
                <dl className="facts">
                  <dt>Organization</dt>
                  <dd>
                    {org.name.trim()} ({org.code}) · {TYPES.find((t) => t.type === type)?.title}
                  </dd>
                  {org.panNumber && (
                    <>
                      <dt>PAN</dt>
                      <dd>{org.panNumber}</dd>
                    </>
                  )}
                  <dt>Office</dt>
                  <dd>
                    {org.address.trim()} · {org.phone.trim()} · {org.officialEmail.trim()}
                  </dd>
                  <dt>Contact person</dt>
                  <dd>
                    {contact.contactName.trim()}, {contact.contactPosition.trim()} · {contact.contactEmail.trim()}
                  </dd>
                  <dt>Documents</dt>
                  <dd>
                    {Object.values(files)
                      .flat()
                      .map((f) => f!.name)
                      .join(', ')}
                  </dd>
                </dl>
                <label className="check-row">
                  <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
                  <span>
                    I confirm that I am authorized to register this organization and that the documents are
                    genuine. I understand the administrator may contact the organization to check them.
                  </span>
                </label>
                <ErrorBox message={error} />
                <div className="row">
                  <button type="button" className="btn btn-ghost" onClick={() => setStep(3)} disabled={busy}>
                    ← Back
                  </button>
                  <button className="btn btn-primary" disabled={!confirmed || busy}>
                    {busy ? (progress ?? 'Sending…') : 'Send for review'}
                  </button>
                </div>
              </>
            )}
          </form>
        )}
        <p className="center muted">
          Already sent a request? <Link to="/registration-status">Check its status</Link>
        </p>
      </main>
      <PortalFooter />
    </>
  );
}

const STATUS_VIEW = {
  PENDING: { icon: 'clock', title: 'Waiting for review', tone: 'info' },
  APPROVED: { icon: 'checkCircle', title: 'Approved', tone: 'success' },
  DECLINED: { icon: 'stop', title: 'Not approved', tone: 'warning' },
} as const;

/** Lets someone without an account follow their organization's request. */
export function RegistrationStatusPage() {
  usePageTitle('Registration status');
  const [params] = useSearchParams();
  const [reference, setReference] = useState(params.get('reference') ?? '');
  const [email, setEmail] = useState('');
  const [result, setResult] = useState<RequestStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function check(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      setResult(
        await get<RequestStatus>(
          `/organization-requests/status?reference=${encodeURIComponent(reference.trim())}&email=${encodeURIComponent(email.trim())}`,
        ),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const view = result ? STATUS_VIEW[result.status] : null;
  return (
    <>
      <PortalHeader right={<Link to="/login" className="topbar-link">Sign in</Link>} />
      <Hero title="Check a registration request" nepali="दर्ता अनुरोधको स्थिति" />
      <main className="landing">
        <div className="landing-grid">
          <form className="card" onSubmit={check}>
            <h2>Your request</h2>
            <Field label="Reference number" hint="Shown when you sent the request, e.g. OR-7KQ2XM.">
              <input required value={reference} onChange={(e) => setReference(e.target.value.toUpperCase())} />
            </Field>
            <Field label="Contact person’s email">
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <ErrorBox message={error} />
            <button className="btn btn-primary btn-wide" disabled={busy}>
              {busy ? 'Checking…' : 'Check status'}
            </button>
          </form>
          {result && view ? (
            <section className={`card status-result status-${result.status.toLowerCase()}`} aria-live="polite">
              <span className="page-message-icon">
                <Icon name={view.icon} size={36} />
              </span>
              <h2>{view.title}</h2>
              <p>
                <strong>{result.organizationName}</strong> · {result.reference}
                <br />
                <span className="muted">Sent {formatDateTime(result.submittedAt)}</span>
              </p>
              {result.status === 'PENDING' && <Notice>The administrator has not decided yet. Please check again later.</Notice>}
              {result.status === 'APPROVED' && (
                <>
                  <Notice tone="success">Your organization has been added. The contact person can sign in now.</Notice>
                  <Link to="/login" className="btn btn-primary">
                    Sign in
                  </Link>
                </>
              )}
              {result.status === 'DECLINED' && (
                <>
                  <Notice tone="warning">
                    <strong>Reason:</strong> {result.reviewNote}
                  </Notice>
                  <Link to="/register-organization" className="btn btn-primary">
                    Send a new request
                  </Link>
                </>
              )}
            </section>
          ) : (
            <section className="card">
              <h2>What happens after you apply</h2>
              <ol className="steps-info">
                <li>
                  <span>The administrator checks your documents and may contact your office.</span>
                </li>
                <li>
                  <span>If everything is in order, your organization is added and its contact person can sign in.</span>
                </li>
                <li>
                  <span>If something is missing, you will see the reason here and can send a new request.</span>
                </li>
              </ol>
            </section>
          )}
        </div>
      </main>
      <PortalFooter />
    </>
  );
}
