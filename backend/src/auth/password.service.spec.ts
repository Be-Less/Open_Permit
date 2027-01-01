import { PasswordService } from './password.service';

describe('PasswordService', () => {
  const passwords = new PasswordService();

  it('hashes with Argon2id and OWASP parameters, salted per hash', async () => {
    const a = await passwords.hash('correct horse battery staple');
    const b = await passwords.hash('correct horse battery staple');

    expect(a).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(a).not.toBe(b);
  });

  it('verifies the right password and rejects a wrong one', async () => {
    const hash = await passwords.hash('correct horse battery staple');

    await expect(
      passwords.verify(hash, 'correct horse battery staple'),
    ).resolves.toBe(true);
    await expect(
      passwords.verify(hash, 'Correct horse battery staple'),
    ).resolves.toBe(false);
  });

  it('returns false instead of throwing for a malformed hash', async () => {
    await expect(passwords.verify('not-a-hash', 'anything')).resolves.toBe(
      false,
    );
  });

  it('runs a dummy verification without throwing', async () => {
    await expect(passwords.verifyDummy('whatever')).resolves.toBeUndefined();
  });
});
