import {
  OrganizationType,
  RegistrationDocumentKind as Kind,
} from '../generated/prisma/client';

/** The organization kinds that may ask to join (not the platform itself). */
export const REQUESTABLE_TYPES = [
  OrganizationType.UTILITY_PROVIDER,
  OrganizationType.AUTHORITY,
  OrganizationType.CONTRACTOR,
] as const;
export type RequestableType = (typeof REQUESTABLE_TYPES)[number];

/**
 * Which documents each kind of organization must upload, and which it may.
 * Change this table to match what the adopting municipality requires.
 */
export const DOCUMENT_RULES: Record<
  RequestableType,
  { required: Kind[]; optional: Kind[] }
> = {
  UTILITY_PROVIDER: {
    required: [
      Kind.REGISTRATION_CERTIFICATE,
      Kind.PAN_VAT_CERTIFICATE,
      Kind.AUTHORIZATION_LETTER,
      Kind.CONTACT_ID,
    ],
    optional: [Kind.OPERATING_LICENSE, Kind.OTHER],
  },
  CONTRACTOR: {
    required: [
      Kind.REGISTRATION_CERTIFICATE,
      Kind.PAN_VAT_CERTIFICATE,
      Kind.AUTHORIZATION_LETTER,
      Kind.CONTACT_ID,
    ],
    optional: [Kind.CONTRACTOR_LICENSE, Kind.OTHER],
  },
  AUTHORITY: {
    required: [Kind.OFFICIAL_LETTER, Kind.CONTACT_ID],
    optional: [Kind.PAN_VAT_CERTIFICATE, Kind.OTHER],
  },
};

/** A PAN number is required from companies; government offices may omit it. */
export const PAN_REQUIRED: Record<RequestableType, boolean> = {
  UTILITY_PROVIDER: true,
  CONTRACTOR: true,
  AUTHORITY: false,
};

export const DOCUMENT_LABEL: Record<Kind, string> = {
  REGISTRATION_CERTIFICATE: 'Registration certificate',
  PAN_VAT_CERTIFICATE: 'PAN / VAT certificate',
  AUTHORIZATION_LETTER: 'Authorization letter',
  CONTACT_ID: "Contact person's ID",
  OPERATING_LICENSE: 'Operating licence',
  CONTRACTOR_LICENSE: 'Contractor licence',
  OFFICIAL_LETTER: 'Official letter from the head of office',
  OTHER: 'Other supporting document',
};

export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;
/** How many files of each kind may be sent (extra "other" documents allowed). */
export const MAX_FILES_PER_KIND: Record<Kind, number> = Object.fromEntries(
  Object.values(Kind).map((kind) => [kind, kind === Kind.OTHER ? 3 : 1]),
) as Record<Kind, number>;

export const ACCEPTED_DOCUMENT_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
] as const;
export type DocumentType = (typeof ACCEPTED_DOCUMENT_TYPES)[number];

/**
 * The file's real type, read from its first bytes. The name and the type the
 * browser claims are ignored: they are easy to fake.
 */
export function detectDocumentType(bytes: Buffer): DocumentType | null {
  const starts = (...sig: number[]) =>
    bytes.length >= sig.length && sig.every((b, i) => bytes[i] === b);
  if (starts(0x25, 0x50, 0x44, 0x46, 0x2d)) return 'application/pdf'; // %PDF-
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))
    return 'image/png';
  return null;
}

/** The rules above, in the shape the website uses to build its form. */
export function requirements() {
  const describe = (kind: Kind) => ({
    kind,
    label: DOCUMENT_LABEL[kind],
    maxFiles: MAX_FILES_PER_KIND[kind],
  });
  return {
    types: Object.fromEntries(
      REQUESTABLE_TYPES.map((type) => [
        type,
        {
          required: DOCUMENT_RULES[type].required.map(describe),
          optional: DOCUMENT_RULES[type].optional.map(describe),
          panRequired: PAN_REQUIRED[type],
        },
      ]),
    ) as Record<RequestableType, ReturnType<typeof typeRequirements>>,
    maxFileBytes: MAX_DOCUMENT_BYTES,
    acceptedTypes: [...ACCEPTED_DOCUMENT_TYPES],
  };
}
function typeRequirements() {
  return {
    required: [] as { kind: Kind; label: string; maxFiles: number }[],
    optional: [] as { kind: Kind; label: string; maxFiles: number }[],
    panRequired: false,
  };
}

/** Problems with the set of documents sent, in plain words (empty if none). */
export function documentProblems(
  type: RequestableType,
  sent: Kind[],
): string[] {
  const rules = DOCUMENT_RULES[type];
  const allowed = new Set([...rules.required, ...rules.optional]);
  const notUsed = [...new Set(sent.filter((kind) => !allowed.has(kind)))];
  const missing = rules.required.filter((kind) => !sent.includes(kind));
  return [
    ...missing.map((kind) => `${DOCUMENT_LABEL[kind]} is required`),
    ...notUsed.map(
      (kind) =>
        `${DOCUMENT_LABEL[kind]} is not used for this kind of organization`,
    ),
  ];
}
