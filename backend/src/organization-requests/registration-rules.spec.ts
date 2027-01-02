import { RegistrationDocumentKind as Kind } from '../generated/prisma/client';
import {
  DOCUMENT_RULES,
  detectDocumentType,
  documentProblems,
} from './registration-rules';

describe('registration rules', () => {
  describe('detectDocumentType', () => {
    it('recognises PDF, JPEG and PNG from their first bytes', () => {
      expect(detectDocumentType(Buffer.from('%PDF-1.7\n...'))).toBe(
        'application/pdf',
      );
      expect(detectDocumentType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe(
        'image/jpeg',
      );
      expect(
        detectDocumentType(
          Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]),
        ),
      ).toBe('image/png');
    });

    it('rejects anything else, whatever its name claims', () => {
      expect(detectDocumentType(Buffer.from('MZ\x90\x00'))).toBeNull(); // a Windows program
      expect(detectDocumentType(Buffer.from('<html>'))).toBeNull();
      expect(detectDocumentType(Buffer.from('%PD'))).toBeNull(); // too short
      expect(detectDocumentType(Buffer.alloc(0))).toBeNull();
    });
  });

  describe('documentProblems', () => {
    it('accepts a complete set for a utility', () => {
      expect(
        documentProblems('UTILITY_PROVIDER', [
          ...DOCUMENT_RULES.UTILITY_PROVIDER.required,
          Kind.OPERATING_LICENSE,
        ]),
      ).toEqual([]);
    });

    it('names each missing document', () => {
      expect(
        documentProblems('CONTRACTOR', [Kind.REGISTRATION_CERTIFICATE]),
      ).toEqual([
        'PAN / VAT certificate is required',
        'Authorization letter is required',
        "Contact person's ID is required",
      ]);
    });

    it('needs only an official letter and an ID from a government office', () => {
      expect(
        documentProblems('AUTHORITY', [Kind.OFFICIAL_LETTER, Kind.CONTACT_ID]),
      ).toEqual([]);
    });

    it('refuses documents that do not apply to the kind of organization', () => {
      expect(
        documentProblems('AUTHORITY', [
          Kind.OFFICIAL_LETTER,
          Kind.CONTACT_ID,
          Kind.CONTRACTOR_LICENSE,
        ]),
      ).toEqual([
        'Contractor licence is not used for this kind of organization',
      ]);
    });
  });
});
