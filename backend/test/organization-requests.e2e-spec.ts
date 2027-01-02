import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { OrganizationType } from '../src/generated/prisma/client';
import {
  createAdmin,
  createMember,
  createOrganization,
} from './setup/factories';
import { createTestApp, TestApp } from './setup/test-app';
import { truncateAll } from './setup/test-prisma';

const PDF = Buffer.from('%PDF-1.4\n% a test document\n%%EOF\n');
const PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13,
]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46]);
const PASSWORD = 'a long enough passphrase';

type Upload = { bytes: Buffer; name: string; type?: string };
const pdf = (name: string): Upload => ({ bytes: PDF, name });

const UTILITY_DOCUMENTS: Record<string, Upload> = {
  REGISTRATION_CERTIFICATE: pdf('registration.pdf'),
  PAN_VAT_CERTIFICATE: { bytes: JPEG, name: 'pan.jpg', type: 'image/jpeg' },
  AUTHORIZATION_LETTER: pdf('letter.pdf'),
  CONTACT_ID: { bytes: PNG, name: 'citizenship.png', type: 'image/png' },
};

const VALID: Record<string, string> = {
  type: 'UTILITY_PROVIDER',
  name: 'Nepal Water Supply Corporation',
  code: 'nwsc',
  panNumber: '123456789',
  registrationNumber: '1234/067/068',
  address: 'Tripureshwor, Kathmandu',
  phone: '+977-1-4412345',
  officialEmail: 'Info@NWSC.example',
  contactName: 'Rita Karki',
  contactPosition: 'IT Officer',
  contactEmail: 'Rita@NWSC.example',
  contactPassword: PASSWORD,
};

const uploadDir = () => process.env.UPLOAD_DIR!;
const storedFiles = () => readdirSync(uploadDir()).length;

describe('Organization registration requests (e2e)', () => {
  let t: TestApp;
  let adminId: string;

  const http = () => request(t.app.getHttpServer());
  const submit = (
    fields: Record<string, string | undefined> = {},
    files: Record<string, Upload> = UTILITY_DOCUMENTS,
  ) => {
    let req = http().post('/api/v1/organization-requests');
    for (const [key, value] of Object.entries({ ...VALID, ...fields })) {
      if (value !== undefined) req = req.field(key, value);
    }
    for (const [kind, file] of Object.entries(files)) {
      req = req.attach(kind, file.bytes, {
        filename: file.name,
        contentType: file.type ?? 'application/pdf',
      });
    }
    return req;
  };
  const submitted = async (
    fields: Record<string, string | undefined> = {},
    files?: Record<string, Upload>,
  ) => {
    const res = await submit(fields, files).expect(201);
    return t.prisma.organizationRequest.findUniqueOrThrow({
      where: { reference: res.body.reference },
      include: { documents: true },
    });
  };
  const admin = () => t.as(adminId);

  beforeAll(async () => {
    t = await createTestApp();
  });

  beforeEach(async () => {
    await truncateAll(t.prisma);
    adminId = (await createAdmin(t.prisma)).user.id;
  });

  afterAll(async () => {
    await t.app.close();
  });

  describe('applying', () => {
    it('publishes which documents each kind of organization needs', async () => {
      const res = await http()
        .get('/api/v1/organization-requests/requirements')
        .expect(200);
      expect(res.body.maxFileBytes).toBe(5 * 1024 * 1024);
      expect(res.body.acceptedTypes).toEqual([
        'application/pdf',
        'image/jpeg',
        'image/png',
      ]);
      // A normal server takes the files with the form; direct uploads are refused.
      expect(res.body.uploadMode).toBe('multipart');
      await http()
        .post('/api/v1/organization-requests/upload-slots')
        .expect(400);
      await http()
        .post('/api/v1/organization-requests/from-uploads')
        .send({})
        .expect(400);
      expect(res.body.types.AUTHORITY).toEqual({
        required: [
          {
            kind: 'OFFICIAL_LETTER',
            label: 'Official letter from the head of office',
            maxFiles: 1,
          },
          { kind: 'CONTACT_ID', label: "Contact person's ID", maxFiles: 1 },
        ],
        optional: [
          {
            kind: 'PAN_VAT_CERTIFICATE',
            label: 'PAN / VAT certificate',
            maxFiles: 1,
          },
          { kind: 'OTHER', label: 'Other supporting document', maxFiles: 3 },
        ],
        panRequired: false,
      });
      expect(
        res.body.types.UTILITY_PROVIDER.required.map(
          (d: { kind: string }) => d.kind,
        ),
      ).toEqual(Object.keys(UTILITY_DOCUMENTS));
    });

    it('accepts a complete request, keeps the documents privately and tells the administrators', async () => {
      const res = await submit().expect(201);
      expect(res.body).toEqual({
        reference: expect.stringMatching(/^OR-[A-HJKMNP-Z2-9]{6}$/),
        status: 'PENDING',
      });

      const row = await t.prisma.organizationRequest.findUniqueOrThrow({
        where: { reference: res.body.reference },
        include: { documents: true },
      });
      expect(row).toMatchObject({
        code: 'NWSC',
        officialEmail: 'info@nwsc.example',
        contactEmail: 'rita@nwsc.example',
        contactPasswordHash: expect.stringMatching(/^\$argon2id\$/),
      });
      // The real type comes from the content; the bytes on disk are exactly what was sent.
      const byKind = Object.fromEntries(row.documents.map((d) => [d.kind, d]));
      expect(byKind.PAN_VAT_CERTIFICATE.mimeType).toBe('image/jpeg');
      expect(byKind.CONTACT_ID.mimeType).toBe('image/png');
      for (const [kind, upload] of Object.entries(UTILITY_DOCUMENTS)) {
        const doc = byKind[kind];
        expect(doc.originalName).toBe(upload.name);
        expect(
          readFileSync(join(uploadDir(), doc.storageKey)).equals(upload.bytes),
        ).toBe(true);
        expect(doc.storageKey).not.toContain(upload.name);
      }

      const [notice] = await t.prisma.notification.findMany({
        where: { userId: adminId },
      });
      expect(notice).toMatchObject({
        type: 'ORGANIZATION_REQUESTED',
        title:
          'Nepal Water Supply Corporation asked to register as a utility / service provider',
        payload: { organizationRequestId: row.id },
      });
      const audit = await t.prisma.auditLog.findFirstOrThrow({
        where: { action: 'organization_request.submitted' },
      });
      expect(audit.actorId).toBeNull();
      expect(JSON.stringify([audit.before, audit.after])).not.toContain(
        PASSWORD,
      );
    });

    it('lists every missing or wrong item in plain words, and keeps nothing', async () => {
      const before = storedFiles();
      const res = await submit(
        { panNumber: undefined },
        {
          REGISTRATION_CERTIFICATE: pdf('registration.pdf'),
          OFFICIAL_LETTER: pdf('letter.pdf'),
        },
      ).expect(400);

      expect(res.body.message).toEqual([
        'PAN number is required for this kind of organization',
        'PAN / VAT certificate is required',
        'Authorization letter is required',
        "Contact person's ID is required",
        'Official letter from the head of office is not used for this kind of organization',
      ]);
      expect(storedFiles()).toBe(before);
      await expect(t.prisma.organizationRequest.count()).resolves.toBe(0);
    });

    it('checks each field', async () => {
      const res = await submit({
        panNumber: '12345',
        phone: 'call me',
        contactPassword: 'short',
      }).expect(400);
      expect(res.body.message).toEqual(
        expect.arrayContaining([
          'PAN number must be 9 digits',
          'phone must be a valid phone number',
          expect.stringMatching(
            /contactPassword must be longer than or equal to/,
          ),
        ]),
      );
    });

    it('rejects a file that only pretends to be a PDF', async () => {
      const res = await submit(
        {},
        {
          ...UTILITY_DOCUMENTS,
          AUTHORIZATION_LETTER: {
            bytes: Buffer.from('MZ\x90\x00 a program'),
            name: 'letter.pdf',
          },
        },
      ).expect(400);
      expect(res.body.message).toEqual([
        'Authorization letter (letter.pdf) is not a PDF, JPG or PNG file',
      ]);
    });

    it('refuses files over 5 MB', async () => {
      const big = Buffer.concat([PDF, Buffer.alloc(5 * 1024 * 1024)]);
      await submit(
        {},
        {
          ...UTILITY_DOCUMENTS,
          REGISTRATION_CERTIFICATE: { bytes: big, name: 'huge.pdf' },
        },
      ).expect(413);
    });

    it('needs only an official letter and an ID from a government office, and no PAN', async () => {
      const row = await submitted(
        {
          type: 'AUTHORITY',
          name: 'Kageshwari Manohara Municipality',
          code: 'KMM',
          panNumber: undefined,
        },
        { OFFICIAL_LETTER: pdf('letter.pdf'), CONTACT_ID: pdf('id.pdf') },
      );
      expect(row).toMatchObject({ type: 'AUTHORITY', panNumber: null });
      expect(row.documents).toHaveLength(2);
    });

    it('refuses an email that has an account or an open request, and a code already in use', async () => {
      await submitted();
      const before = storedFiles();
      const again = await submit({ code: 'NWSC-2' }).expect(409);
      expect(again.body.message).toMatch(
        /already an open registration request for this contact email/,
      );
      expect(storedFiles()).toBe(before); // the second set of files was not kept

      const { user } = await createMember(
        t.prisma,
        OrganizationType.UTILITY_PROVIDER,
      );
      const taken = await submit({
        contactEmail: user.email,
        code: 'NWSC-3',
      }).expect(409);
      expect(taken.body.message).toMatch(
        /account with this contact email already exists/,
      );

      await createOrganization(t.prisma, OrganizationType.UTILITY_PROVIDER, {
        code: 'KUKL',
      });
      const code = await submit({
        contactEmail: 'other@nwsc.example',
        code: 'kukl',
      }).expect(409);
      expect(code.body.message).toBe(
        'The short code KUKL is already used by another organization. Choose another.',
      );
    });
  });

  describe('reviewing', () => {
    it('only administrators can see requests, and never the stored password', async () => {
      const row = await submitted();
      await t.as().get('/api/v1/organization-requests').expect(401);
      const { user } = await createMember(
        t.prisma,
        OrganizationType.UTILITY_PROVIDER,
      );
      await t.as(user.id).get('/api/v1/organization-requests').expect(403);
      await t
        .as(user.id)
        .get(`/api/v1/organization-requests/${row.id}`)
        .expect(403);
      await t
        .as(user.id)
        .get(
          `/api/v1/organization-requests/${row.id}/documents/${row.documents[0].id}`,
        )
        .expect(403);

      const list = await admin()
        .get('/api/v1/organization-requests?status=PENDING')
        .expect(200);
      expect(list.body.meta.total).toBe(1);
      expect(list.body.data[0]).toMatchObject({
        reference: row.reference,
        contactName: 'Rita Karki',
        documents: expect.arrayContaining([
          expect.objectContaining({
            kind: 'CONTACT_ID',
            label: "Contact person's ID",
            mimeType: 'image/png',
          }),
        ]),
      });
      expect(JSON.stringify(list.body)).not.toMatch(
        /argon2|contactPasswordHash|storageKey/,
      );
    });

    it('administrators can open each document exactly as it was uploaded', async () => {
      const row = await submitted();
      const doc = row.documents.find(
        (d) => d.kind === 'REGISTRATION_CERTIFICATE',
      )!;
      const res = await admin()
        .get(`/api/v1/organization-requests/${row.id}/documents/${doc.id}`)
        .buffer(true)
        .parse((response, done) => {
          const chunks: Buffer[] = [];
          response.on('data', (c: Buffer) => chunks.push(c));
          response.on('end', () => done(null, Buffer.concat(chunks)));
        })
        .expect(200);
      expect(res.headers['content-type']).toBe('application/pdf');
      expect(res.headers['content-disposition']).toMatch(
        /^inline; filename="registration.pdf"/,
      );
      expect(res.headers['cache-control']).toBe('private, no-store');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect((res.body as Buffer).equals(PDF)).toBe(true);

      // A document is only reachable through its own request.
      const other = await submitted({
        contactEmail: 'x@other.example',
        code: 'OTHER',
      });
      await admin()
        .get(`/api/v1/organization-requests/${other.id}/documents/${doc.id}`)
        .expect(404);
    });

    it('approval creates the organization and an account that can sign in straight away', async () => {
      const row = await submitted();
      const res = await admin()
        .post(`/api/v1/organization-requests/${row.id}/approve`)
        .send({})
        .expect(200);
      expect(res.body).toMatchObject({
        status: 'APPROVED',
        organizationId: expect.any(String),
        reviewedBy: { id: adminId },
      });

      const organization = await t.prisma.organization.findUniqueOrThrow({
        where: { id: res.body.organizationId },
      });
      expect(organization).toMatchObject({
        name: 'Nepal Water Supply Corporation',
        code: 'NWSC',
        type: 'UTILITY_PROVIDER',
        contactEmail: 'info@nwsc.example',
        contactPhone: '+977-1-4412345',
      });
      const user = await t.prisma.user.findUniqueOrThrow({
        where: { email: 'rita@nwsc.example' },
        include: { memberships: true },
      });
      expect(user.status).toBe('ACTIVE');
      expect(user.memberships).toEqual([
        expect.objectContaining({
          organizationId: organization.id,
          role: 'UTILITY_PROVIDER',
          status: 'ACTIVE',
          isPrimary: true,
          approvedById: adminId,
        }),
      ]);
      // The password now lives only on the account.
      const after = await t.prisma.organizationRequest.findUniqueOrThrow({
        where: { id: row.id },
      });
      expect(after.contactPasswordHash).toBeNull();

      await http()
        .post('/api/v1/auth/login')
        .send({ email: 'rita@nwsc.example', password: PASSWORD })
        .expect(200);
      const open = await http()
        .get('/api/v1/auth/organizations?limit=100')
        .expect(200);
      expect(open.body.data.map((o: { code: string }) => o.code)).toContain(
        'NWSC',
      );

      const actions = (
        await t.prisma.auditLog.findMany({ where: { actorId: adminId } })
      ).map((a) => a.action);
      expect(actions).toEqual(
        expect.arrayContaining([
          'organization.created',
          'organization_request.approved',
        ]),
      );

      await admin()
        .post(`/api/v1/organization-requests/${row.id}/approve`)
        .send({})
        .expect(409);
    });

    it('a code taken in the meantime can be replaced when approving', async () => {
      const row = await submitted();
      await createOrganization(t.prisma, OrganizationType.UTILITY_PROVIDER, {
        code: 'NWSC',
      });

      const clash = await admin()
        .post(`/api/v1/organization-requests/${row.id}/approve`)
        .send({})
        .expect(409);
      expect(clash.body.message).toBe(
        'The short code NWSC is already in use. Approve with a different code.',
      );
      await expect(
        t.prisma.user.count({ where: { email: 'rita@nwsc.example' } }),
      ).resolves.toBe(0);

      const ok = await admin()
        .post(`/api/v1/organization-requests/${row.id}/approve`)
        .send({ code: 'nwsc-2' })
        .expect(200);
      const organization = await t.prisma.organization.findUniqueOrThrow({
        where: { id: ok.body.organizationId },
      });
      expect(organization.code).toBe('NWSC-2');
    });

    it('declining records why; the applicant reads it with their reference and email', async () => {
      const row = await submitted();
      await admin()
        .post(`/api/v1/organization-requests/${row.id}/decline`)
        .send({ reason: 'No' })
        .expect(400);
      await admin()
        .post(`/api/v1/organization-requests/${row.id}/decline`)
        .send({ reason: 'The authorization letter is not signed.' })
        .expect(200);

      const status = await http()
        .get(
          `/api/v1/organization-requests/status?reference=${row.reference.toLowerCase()}&email=RITA@nwsc.example`,
        )
        .expect(200);
      expect(status.body).toEqual({
        reference: row.reference,
        status: 'DECLINED',
        organizationName: 'Nepal Water Supply Corporation',
        submittedAt: expect.any(String),
        reviewedAt: expect.any(String),
        reviewNote: 'The authorization letter is not signed.',
      });
      await http()
        .get(
          `/api/v1/organization-requests/status?reference=${row.reference}&email=someone@else.example`,
        )
        .expect(404);

      await admin()
        .post(`/api/v1/organization-requests/${row.id}/approve`)
        .send({})
        .expect(409);
      const after = await t.prisma.organizationRequest.findUniqueOrThrow({
        where: { id: row.id },
      });
      expect(after.contactPasswordHash).toBeNull();
      // Declined: the same contact may apply again.
      await submit({ code: 'NWSC' }).expect(201);
    });

    it('the status check shows a pending request without any private details', async () => {
      const row = await submitted();
      const status = await http()
        .get(
          `/api/v1/organization-requests/status?reference=${row.reference}&email=rita@nwsc.example`,
        )
        .expect(200);
      expect(status.body).toMatchObject({
        status: 'PENDING',
        reviewNote: null,
        reviewedAt: null,
      });
      expect(Object.keys(status.body).sort()).toEqual(
        [
          'organizationName',
          'reference',
          'reviewNote',
          'reviewedAt',
          'status',
          'submittedAt',
        ].sort(),
      );
    });

    it('the database refuses a decision that does not record its outcome', async () => {
      const row = await submitted();
      await expect(
        t.prisma.organizationRequest.update({
          where: { id: row.id },
          data: { status: 'APPROVED' },
        }),
      ).rejects.toThrow(/organization_requests_(review|password)_chk/);
      await expect(
        t.prisma.organizationRequest.update({
          where: { id: row.id },
          data: {
            status: 'DECLINED',
            reviewedAt: new Date(),
            reviewedById: adminId,
            contactPasswordHash: null,
          },
        }),
      ).rejects.toThrow(/organization_requests_review_chk/);
    });
  });
});
