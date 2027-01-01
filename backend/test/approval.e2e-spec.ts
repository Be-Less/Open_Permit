import { OrganizationType, PermitStatus } from '../src/generated/prisma/client';
import {
  addMembership,
  createAdmin,
  createMember,
  createPermitRecord,
} from './setup/factories';
import { lineGeoJson, lineWkt } from './setup/geometry';
import { createTestApp, TestApp } from './setup/test-app';
import { truncateAll } from './setup/test-prisma';

// "Today" for every test in this file.
const TODAY = '2027-02-15';

const TRENCH = lineGeoJson([0, 0], [100, 0]);
const CROSSING_WKT = lineWkt([50, -20], [50, 20]);

describe('Approval workflow (e2e)', () => {
  let t: TestApp;
  let applicant: Awaited<ReturnType<typeof createMember>>;
  let otherUtility: Awaited<ReturnType<typeof createMember>>;
  let authority: Awaited<ReturnType<typeof createMember>>;
  let secondReviewerId: string;
  let adminId: string;

  beforeAll(async () => {
    t = await createTestApp({ today: TODAY });
  });

  afterAll(async () => {
    await t.app.close();
  });

  beforeEach(async () => {
    await truncateAll(t.prisma);
    adminId = (await createAdmin(t.prisma)).user.id;
    applicant = await createMember(t.prisma, OrganizationType.UTILITY_PROVIDER);
    otherUtility = await createMember(
      t.prisma,
      OrganizationType.UTILITY_PROVIDER,
    );
    authority = await createMember(t.prisma, OrganizationType.AUTHORITY);
    const second = await createMember(
      t.prisma,
      OrganizationType.UTILITY_PROVIDER,
    );
    await addMembership(t.prisma, second.user.id, authority.organization.id);
    secondReviewerId = second.user.id;
  });

  /** A draft created through the API (so it has its creation history entry). */
  async function createDraft(
    overrides: { startDate?: string; endDate?: string } = {},
  ) {
    const res = await t
      .as(applicant.user.id)
      .post('/api/v1/permits')
      .send({
        projectName: 'Ring Road water main',
        workType: 'WATER_SUPPLY',
        roadName: 'Ring Road',
        startDate: overrides.startDate ?? '2027-03-01',
        endDate: overrides.endDate ?? '2027-03-15',
        geometries: [{ geometry: TRENCH }],
      })
      .expect(201);
    return res.body.id as string;
  }

  /** Another organization's approved permit crossing the trench, same dates. */
  const crossingApprovedPermit = () =>
    createPermitRecord(t.prisma, {
      applicantOrganizationId: otherUtility.organization.id,
      createdById: otherUtility.user.id,
      status: PermitStatus.APPROVED,
      wkt: CROSSING_WKT,
      startDate: '2027-03-10',
      endDate: '2027-03-20',
    });

  const act = (userId: string, id: string, action: string, body: object = {}) =>
    t.as(userId).post(`/api/v1/permits/${id}/${action}`).send(body);

  async function toUnderReview(id: string) {
    await act(applicant.user.id, id, 'submit').expect(200);
    await act(authority.user.id, id, 'start-review').expect(200);
  }

  describe('submit', () => {
    it('DRAFT -> SUBMITTED, records submission time, and detects conflicts in the same step', async () => {
      const other = await crossingApprovedPermit();
      const id = await createDraft();

      const res = await act(applicant.user.id, id, 'submit').expect(200);

      expect(res.body.permit).toMatchObject({
        status: 'SUBMITTED',
        submittedAt: expect.any(String),
        version: 2,
        availableActions: ['cancel'],
      });
      expect(res.body.detection).toMatchObject({ created: 1 });
      expect(res.body.conflicts).toEqual([
        expect.objectContaining({
          severity: 'CRITICAL',
          otherPermit: expect.objectContaining({ id: other.id }),
        }),
      ]);
    });

    it('refuses a start date in the past', async () => {
      const id = await createDraft({
        startDate: '2027-02-14',
        endDate: '2027-03-01',
      });
      const res = await act(applicant.user.id, id, 'submit').expect(400);
      expect(res.body.message).toMatch(/startDate 2027-02-14 is in the past/);

      // Today itself is fine.
      await t
        .as(applicant.user.id)
        .patch(`/api/v1/permits/${id}`)
        .send({ version: 1, startDate: TODAY })
        .expect(200);
      await act(applicant.user.id, id, 'submit').expect(200);
    });

    it('only the applicant organization can submit, and only once', async () => {
      const id = await createDraft();
      await act(otherUtility.user.id, id, 'submit').expect(404); // cannot even see the draft
      await act(authority.user.id, id, 'submit').expect(403);

      await act(applicant.user.id, id, 'submit').expect(200);
      const again = await act(applicant.user.id, id, 'submit').expect(409);
      expect(again.body.message).toBe(
        'Cannot submit a permit that is SUBMITTED',
      );
    });

    it('locks the permit against edits once submitted', async () => {
      const id = await createDraft();
      await act(applicant.user.id, id, 'submit').expect(200);
      await t
        .as(applicant.user.id)
        .patch(`/api/v1/permits/${id}`)
        .send({ version: 2, projectName: 'Changed after submission' })
        .expect(409);
    });
  });

  describe('review', () => {
    it('SUBMITTED -> UNDER_REVIEW by an authority; applicants cannot review', async () => {
      const id = await createDraft();
      await act(applicant.user.id, id, 'submit').expect(200);

      await act(applicant.user.id, id, 'start-review').expect(403);
      const res = await act(authority.user.id, id, 'start-review').expect(200);
      expect(res.body.permit).toMatchObject({
        status: 'UNDER_REVIEW',
        availableActions: ['approve', 'reject', 'requestModification'],
      });
    });

    it('cannot approve before review starts', async () => {
      const id = await createDraft();
      await act(applicant.user.id, id, 'submit').expect(200);
      await act(authority.user.id, id, 'approve').expect(409);
    });
  });

  describe('approve', () => {
    it('approves a conflict-free permit, records the review and creates the project', async () => {
      const id = await createDraft();
      await toUnderReview(id);

      const res = await act(authority.user.id, id, 'approve', {
        comments: 'All documents in order.',
        conditions: 'Night work only; restore within 7 days.',
      }).expect(200);

      expect(res.body.permit.status).toBe('APPROVED');
      expect(res.body.conflicts).toEqual([]);
      const review = await t.prisma.permitReview.findFirstOrThrow({
        where: { permitId: id },
      });
      expect(review).toMatchObject({
        decision: 'APPROVED',
        reviewerId: authority.user.id,
        conditions: 'Night work only; restore within 7 days.',
        conflictOverrideReason: null,
      });
      await expect(
        t.prisma.project.count({ where: { permitId: id } }),
      ).resolves.toBe(1);
    });

    it('re-runs detection: a conflict that appeared after submission blocks approval', async () => {
      const id = await createDraft();
      await toUnderReview(id);
      // Appears after submission, without its own detection having run.
      await crossingApprovedPermit();

      const res = await act(authority.user.id, id, 'approve').expect(409);
      expect(res.body.message).toMatch(
        /1 CRITICAL conflict\(s\) are still OPEN/,
      );

      // Still under review, no project; the new conflict is stored for inspection.
      const permit = await t
        .as(authority.user.id)
        .get(`/api/v1/permits/${id}`)
        .expect(200);
      expect(permit.body.status).toBe('UNDER_REVIEW');
      await expect(t.prisma.project.count()).resolves.toBe(0);
      const conflicts = await t
        .as(authority.user.id)
        .get(`/api/v1/permits/${id}/conflicts`)
        .expect(200);
      expect(conflicts.body).toHaveLength(1);
    });

    it('allows approval once the critical conflict is acknowledged', async () => {
      await crossingApprovedPermit();
      const id = await createDraft();
      await toUnderReview(id);
      const [conflict] = (
        await t.as(authority.user.id).get(`/api/v1/permits/${id}/conflicts`)
      ).body;

      await act(authority.user.id, id, 'approve').expect(409);
      await t
        .as(authority.user.id)
        .patch(`/api/v1/conflicts/${conflict.id}`)
        .send({ status: 'ACKNOWLEDGED' })
        .expect(200);
      await act(authority.user.id, id, 'approve').expect(200);
    });

    it('allows approval with a written override reason, stored and audited', async () => {
      await crossingApprovedPermit();
      const id = await createDraft();
      await toUnderReview(id);
      const reason =
        'Emergency water supply repair; work coordinated on site with the other utility.';

      await act(authority.user.id, id, 'approve', {
        conflictOverrideReason: 'too short',
      }).expect(400);
      await act(authority.user.id, id, 'approve', {
        conflictOverrideReason: reason,
      }).expect(200);

      const review = await t.prisma.permitReview.findFirstOrThrow({
        where: { permitId: id },
      });
      expect(review.conflictOverrideReason).toBe(reason);
      const override = await t.prisma.auditLog.findFirstOrThrow({
        where: { entityId: id, action: 'permit.conflict_override' },
      });
      expect(override).toMatchObject({
        actorId: authority.user.id,
        metadata: { openCriticalConflicts: 1, reason },
      });
    });

    it('refuses to approve a permit whose work period has already ended', async () => {
      const id = (
        await createPermitRecord(t.prisma, {
          applicantOrganizationId: applicant.organization.id,
          createdById: applicant.user.id,
          status: PermitStatus.UNDER_REVIEW,
          startDate: '2027-01-10',
          endDate: '2027-02-10',
        })
      ).id;
      const res = await act(authority.user.id, id, 'approve').expect(409);
      expect(res.body.message).toMatch(/work period ended on 2027-02-10/);
    });

    it('lets exactly one of two simultaneous decisions win', async () => {
      const id = await createDraft();
      await toUnderReview(id);

      const results = await Promise.all([
        act(authority.user.id, id, 'approve'),
        act(secondReviewerId, id, 'reject', {
          comments: 'Duplicate of an existing permit.',
        }),
      ]);

      expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
        200, 409,
      ]);
      await expect(
        t.prisma.permitReview.count({ where: { permitId: id } }),
      ).resolves.toBe(1);
    });
  });

  describe('reject and request modification', () => {
    it('reject requires comments, is final, and releases the road (clears open conflicts)', async () => {
      await crossingApprovedPermit();
      const id = await createDraft();
      await toUnderReview(id);
      await expect(t.prisma.conflict.count()).resolves.toBe(1);

      await act(authority.user.id, id, 'reject').expect(400);
      const res = await act(authority.user.id, id, 'reject', {
        comments: 'Road was resurfaced last month; moratorium applies.',
      }).expect(200);

      expect(res.body.permit).toMatchObject({
        status: 'REJECTED',
        availableActions: [],
      });
      await expect(t.prisma.conflict.count()).resolves.toBe(0);
      await act(applicant.user.id, id, 'submit').expect(409);
      await act(applicant.user.id, id, 'cancel', {
        reason: 'Too late to cancel.',
      }).expect(409);
    });

    it('modification loop: request changes -> applicant edits -> resubmits -> conflicts re-evaluated', async () => {
      await crossingApprovedPermit();
      const id = await createDraft();
      await toUnderReview(id);

      await act(authority.user.id, id, 'request-modification', {
        comments: 'Move the trench 20 m north to avoid the crossing.',
      }).expect(200);

      // The applicant can edit again: move the trench away from the other permit.
      const current = (
        await t.as(applicant.user.id).get(`/api/v1/permits/${id}`)
      ).body;
      expect(current.availableActions).toEqual(['submit', 'cancel']);
      await t
        .as(applicant.user.id)
        .patch(`/api/v1/permits/${id}`)
        .send({
          version: current.version,
          geometries: [{ geometry: lineGeoJson([0, 40], [100, 40]) }],
        })
        .expect(200);

      const res = await act(applicant.user.id, id, 'submit').expect(200);
      expect(res.body.permit.status).toBe('SUBMITTED');
      expect(res.body.detection).toMatchObject({ cleared: 1 });
      expect(res.body.conflicts).toEqual([]);
    });
  });

  describe('cancel', () => {
    it('the applicant can cancel, with a reason, up to approval; open conflicts are cleared', async () => {
      await crossingApprovedPermit();
      const id = await createDraft();
      await toUnderReview(id);
      await act(authority.user.id, id, 'approve', {
        conflictOverrideReason:
          'Approved for the test of cancellation after approval.',
      }).expect(200);

      await act(applicant.user.id, id, 'cancel').expect(400);
      const res = await act(applicant.user.id, id, 'cancel', {
        reason: 'Project postponed to next year.',
      }).expect(200);

      expect(res.body.permit.status).toBe('CANCELLED');
      await expect(
        t.prisma.conflict.count({ where: { status: 'OPEN' } }),
      ).resolves.toBe(0);
    });

    it('authorities cannot cancel; admins can', async () => {
      const id = await createDraft();
      await act(applicant.user.id, id, 'submit').expect(200);
      await act(authority.user.id, id, 'cancel', {
        reason: 'Not my permit to cancel.',
      }).expect(403);
      await act(adminId, id, 'cancel', {
        reason: 'Duplicate permit entered twice.',
      }).expect(200);
    });
  });

  it('records the complete history with actors and reasons', async () => {
    const id = await createDraft();
    await toUnderReview(id);
    await act(authority.user.id, id, 'request-modification', {
      comments: 'Please add the valve pit location.',
    }).expect(200);
    await act(applicant.user.id, id, 'submit').expect(200);
    await act(authority.user.id, id, 'start-review').expect(200);
    await act(authority.user.id, id, 'approve', {
      comments: 'Thanks for the update.',
    }).expect(200);

    const res = await t
      .as(applicant.user.id)
      .get(`/api/v1/permits/${id}/history`)
      .expect(200);

    expect(
      res.body.statusHistory.map(
        (h: { fromStatus: string | null; toStatus: string }) =>
          `${h.fromStatus ?? '-'} -> ${h.toStatus}`,
      ),
    ).toEqual([
      '- -> DRAFT',
      'DRAFT -> SUBMITTED',
      'SUBMITTED -> UNDER_REVIEW',
      'UNDER_REVIEW -> REQUESTED_MODIFICATION',
      'REQUESTED_MODIFICATION -> SUBMITTED',
      'SUBMITTED -> UNDER_REVIEW',
      'UNDER_REVIEW -> APPROVED',
    ]);
    expect(res.body.statusHistory[3]).toMatchObject({
      actor: { id: authority.user.id },
      reason: 'Please add the valve pit location.',
    });
    expect(
      res.body.reviews.map((r: { decision: string }) => r.decision),
    ).toEqual(['MODIFICATION_REQUESTED', 'APPROVED']);

    const audited = await t.prisma.auditLog.count({
      where: { entityId: id, action: 'permit.status_changed' },
    });
    expect(audited).toBe(6);

    await t
      .as(otherUtility.user.id)
      .get(`/api/v1/permits/${id}/history`)
      .expect(404);
  });
});
