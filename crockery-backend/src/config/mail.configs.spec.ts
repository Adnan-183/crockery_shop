import { mailFrom, normalizeSmtpPassword } from './mail.configs';

describe('normalizeSmtpPassword', () => {
  it('turns a Gmail App Password as copied (spaces, quotes, newline) into its 16 letters', () => {
    expect(normalizeSmtpPassword('smtp.gmail.com', '"abcd efgh ijkl mnop"\n')).toBe('abcdefghijklmnop');
    expect(normalizeSmtpPassword(' smtp.gmail.com ', "'abcdefghijklmnop'")).toBe('abcdefghijklmnop');
    expect(normalizeSmtpPassword('smtp.gmail.com', 'abcdefghijklmnop')).toBe('abcdefghijklmnop');
  });
  it('keeps inner spaces for other SMTP servers, only trimming the edges', () => {
    expect(normalizeSmtpPassword('smtp.example.com', '  my pass word  ')).toBe('my pass word');
    expect(normalizeSmtpPassword('smtp.example.com', undefined)).toBe('');
  });
});

describe('mailFrom', () => {
  it('uses MAIL_FROM when set, else the SMTP user, else the placeholder', () => {
    expect(mailFrom('adnanmoeen183@gmail.com', 'Basant Store', '8a1b2c@smtp-brevo.com')).toBe('"Basant Store" <adnanmoeen183@gmail.com>');
    expect(mailFrom(undefined, undefined, 'adnanmoeen183@gmail.com')).toBe('"E-Commerce" <adnanmoeen183@gmail.com>');
    expect(mailFrom('', '', 'resend')).toBe('"E-Commerce" <no-reply@e-commerce.com>');
    expect(mailFrom('"a@b.com"', 'My "Shop"', 'x')).toBe('"My Shop" <a@b.com>');
  });
});
