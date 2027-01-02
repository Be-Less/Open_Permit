import request from 'supertest';
import { DocumentStorage } from '../src/organization-requests/storage/document-storage';
import { UploadTickets } from '../src/organization-requests/upload-tickets';
import { createAdmin } from './setup/factories';
import { FakeBlobStorage } from './setup/fake-blob-storage';
import { createTestApp, TestApp } from './setup/test-app';
import { truncateAll } from './setup/test-prisma';

const PDF = Buffer.from('%PDF-1.4\n% a test document\n%%EOF\n');
const PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13,
]);

const DETAILS = {
  type: 'UTILITY_PROVIDER',
  name: 'Nepal Water Supply Corporation',
  code: 'NWSC',
  panNumber: '123456789',
  address: 'Tripureshwor, Kathmandu',
  phone: '+977-1-4412345',
  officialEmail: 'info@nwsc.example',
  contactName: 'Rita Karki',
  contactPosition: 'IT Officer',
  contactEmail: 'rita@nwsc.example',
  contactPassword: 'a long enough passphrase',
};

type Doc = { kind: string; originalName: string; bytes: Buffer };
const REQUIRED: Doc[] = [
  {
    kind: 'REGISTRATION_CERTIFICATE',
    originalName: 'registration.pdf',
    bytes: PDF,
  },
  { kind: 'PAN_VAT_CERTIFICATE', originalName: 'pan.pdf', bytes: PDF },
  { kind: 'AUTHORIZATION_LETTER', originalName: 'letter.pdf', bytes: PDF },
  { kind: 'CONTACT_ID', originalName: 'citizenship.png', bytes: PNG },
];

describe('Organization registration with direct uploads (e2e)', () => {
  let t: TestApp;
  let store: FakeBlobStorage;
  let adminId: string;

  const http = () => request(t.app.getHttpServer());
  const slot = async () =>
    (
      await http()
        .post('/api/v1/organization-requests/upload-slots')
        .expect(201)
    ).body as {
      pathname: string;
      clientToken: string;
      ticket: string;
    };
  /** Does what the browser does: take a slot per file, upload it, keep the ticket. */
  const uploadAll = (docs: Doc[]) =>
    Promise.all(
      docs.map(async (doc) => {
        const s = await slot();
        store.upload(s.pathname, doc.bytes);
        return {
          kind: doc.kind,
          originalName: doc.originalName,
          ticket: s.ticket,
          pathname: s.pathname,
        };
      }),
    );
  const send = (
    documents: { kind: string; originalName: string; ticket: string }[],
    details = DETAILS,
  ) =>
    http()
      .post('/api/v1/organization-requests/from-uploads')
      .send({
        ...details,
        documents: documents.map(({ kind, originalName, ticket }) => ({
          kind,
          originalName,
          ticket,
        })),
      });

  beforeAll(async () => {
    store = new FakeBlobStorage();
    t = await createTestApp({
      configure: (b) => b.overrideProvider(DocumentStorage).useValue(store),
    });
  });

  beforeEach(async () => {
    await truncateAll(t.prisma);
    store.objects.clear();
    adminId = (await createAdmin(t.prisma)).user.id;
  });

  afterAll(async () => {
    await t.app.close();
  });

  it('tells the website to upload files directly', async () => {
    const res = await http()
      .get('/api/v1/organization-requests/requirements')
      .expect(200);
    expect(res.body.uploadMode).toBe('direct');
  });

  it('accepts uploaded files after checking each one, and keeps them permanently', async () => {
    const s = await slot();
    expect(s).toEqual({
      pathname: expect.stringMatching(/^incoming\//),
      clientToken: expect.any(String),
      ticket: expect.any(String),
      expiresAt: expect.any(Number),
    });

    const uploads = await uploadAll(REQUIRED);
    const res = await send(uploads).expect(201);
    expect(res.body).toEqual({
      reference: expect.stringMatching(/^OR-/),
      status: 'PENDING',
    });

    const row = await t.prisma.organizationRequest.findUniqueOrThrow({
      where: { reference: res.body.reference },
      include: { documents: true },
    });
    expect(row.documents).toHaveLength(4);
    for (const doc of row.documents) {
      expect(doc.storageKey).toMatch(/^registration\//);
      expect(store.objects.has(doc.storageKey)).toBe(true);
    }
    expect(row.documents.find((d) => d.kind === 'CONTACT_ID')!.mimeType).toBe(
      'image/png',
    );
    // The temporary uploads were moved, not copied and left behind.
    for (const u of uploads) expect(store.objects.has(u.pathname)).toBe(false);

    // The administrator opens a document exactly as uploaded.
    const doc = row.documents.find(
      (d) => d.kind === 'REGISTRATION_CERTIFICATE',
    )!;
    const file = await t
      .as(adminId)
      .get(`/api/v1/organization-requests/${row.id}/documents/${doc.id}`)
      .buffer(true)
      .parse((response, done) => {
        const chunks: Buffer[] = [];
        response.on('data', (c: Buffer) => chunks.push(c));
        response.on('end', () => done(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect((file.body as Buffer).equals(PDF)).toBe(true);
  });

  it('rejects a forged or altered ticket', async () => {
    const uploads = await uploadAll(REQUIRED);
    const [encoded] = uploads[0].ticket.split('.');
    const forged = [
      { ...uploads[0], ticket: `${encoded}.not-the-real-signature` },
      ...uploads.slice(1),
    ];
    const res = await send(forged).expect(400);
    expect(res.body.message).toEqual([
      'Registration certificate (registration.pdf): the upload has expired or is not valid. Upload it again.',
    ]);
  });

  it('rejects an expired ticket', async () => {
    const uploads = await uploadAll(REQUIRED);
    const expired = t.app.get(UploadTickets).issue(uploads[0].pathname, -1);
    const res = await send([
      { ...uploads[0], ticket: expired },
      ...uploads.slice(1),
    ]).expect(400);
    expect(res.body.message[0]).toMatch(
      /the upload has expired or is not valid/,
    );
  });

  it('cannot be pointed at a document that was not uploaded to an upload slot', async () => {
    // A kept document of another request, reached with a genuinely signed ticket.
    const kept = await store.save(PDF);
    const uploads = await uploadAll(REQUIRED.slice(1));
    const sneaky = {
      kind: 'REGISTRATION_CERTIFICATE',
      originalName: 'x.pdf',
      ticket: t.app.get(UploadTickets).issue(kept),
    };
    const res = await send([sneaky, ...uploads]).expect(400);
    expect(res.body.message).toEqual([
      'Registration certificate (x.pdf) was not uploaded. Upload it again.',
    ]);
  });

  it('reports files that were never uploaded, are too large, or are not really PDF / JPG / PNG', async () => {
    const missing = await slot(); // a slot nobody uploaded to
    const big = await slot();
    store.upload(
      big.pathname,
      Buffer.concat([PDF, Buffer.alloc(5 * 1024 * 1024)]),
    );
    const uploads = await uploadAll(REQUIRED.slice(2));
    const res = await send([
      {
        kind: 'REGISTRATION_CERTIFICATE',
        originalName: 'registration.pdf',
        ticket: missing.ticket,
      },
      {
        kind: 'PAN_VAT_CERTIFICATE',
        originalName: 'pan.pdf',
        ticket: big.ticket,
      },
      ...uploads,
    ]).expect(400);
    expect(res.body.message).toEqual([
      'Registration certificate (registration.pdf) was not uploaded. Upload it again.',
      'PAN / VAT certificate (pan.pdf) is larger than 5 MB',
    ]);

    const fake = await uploadAll([
      ...REQUIRED.slice(0, 3),
      {
        kind: 'CONTACT_ID',
        originalName: 'id.png',
        bytes: Buffer.from('MZ not an image'),
      },
    ]);
    const typed = await send(fake).expect(400);
    expect(typed.body.message).toEqual([
      "Contact person's ID (id.png) is not a PDF, JPG or PNG file",
    ]);
    // Rejected uploads are not kept (they expire on their own in the real store).
    await expect(t.prisma.registrationDocument.count()).resolves.toBe(0);
  });

  it('an upload can be used only once', async () => {
    const uploads = await uploadAll(REQUIRED);
    await send(uploads).expect(201);
    const again = await send(uploads, {
      ...DETAILS,
      contactEmail: 'other@nwsc.example',
      code: 'NWSC-2',
    }).expect(400);
    expect(again.body.message).toHaveLength(4);
    expect(again.body.message[0]).toMatch(/was not uploaded/);

    const [one] = await uploadAll(REQUIRED.slice(0, 1));
    const twice = await send(
      [
        one,
        { ...one, kind: 'PAN_VAT_CERTIFICATE' },
        ...(await uploadAll(REQUIRED.slice(2))),
      ],
      {
        ...DETAILS,
        contactEmail: 'third@nwsc.example',
        code: 'NWSC-3',
      },
    ).expect(400);
    expect(twice.body.message).toEqual([
      'The same upload was used for more than one document',
    ]);
  });

  it('applies the same rules as the form upload', async () => {
    const uploads = await uploadAll(REQUIRED.slice(0, 2));
    const res = await send(uploads, { ...DETAILS, panNumber: '' }).expect(400);
    expect(res.body.message).toEqual([
      'PAN number is required for this kind of organization',
      'Authorization letter is required',
      "Contact person's ID is required",
    ]);
  });
});
