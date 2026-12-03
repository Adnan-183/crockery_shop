import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { MAIL_TEMPLATES } from './mail-templates';
import { renderMailTemplate } from './mail.services';

describe('embedded mail templates', () => {
  const dir = join(process.cwd(), 'templates');

  it('match templates/*.hbs exactly (run `npm run build` or scripts/embed-mail-templates.mjs after editing)', () => {
    const files = readdirSync(dir).filter((f) => f.endsWith('.hbs')).sort();
    expect(Object.keys(MAIL_TEMPLATES).sort()).toEqual(files.map((f) => f.replace(/\.hbs$/, '')));
    for (const f of files) {
      expect(MAIL_TEMPLATES[f.replace(/\.hbs$/, '') as keyof typeof MAIL_TEMPLATES]).toBe(readFileSync(join(dir, f), 'utf8'));
    }
  });

  it('render the values each email depends on', () => {
    const invite = renderMailTemplate('store-owner-invitation', {
      storeName: 'Basant 2027',
      invitationUrl: 'https://admin.example.com/accept-store-invitation?token=abc',
      expiresInDays: 7,
      roleLabel: 'Staff',
      invitedBy: 'The store owner',
    });
    expect(invite).toContain('The store owner has added you as Staff');
    expect(invite).toContain('Basant 2027');
    // Handlebars HTML-escapes "=" inside the href; browsers decode it back.
    expect(invite.replace(/&#x3D;/g, '=')).toContain('https://admin.example.com/accept-store-invitation?token=abc');
    expect(renderMailTemplate('otp', { otp: '482913' })).toContain('482913');
  });
});
