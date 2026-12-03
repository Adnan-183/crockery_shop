import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ResetPasswordDto } from './reset-password.dto';
import { SigninDto } from './signin.dto';
import { SignupDto } from './signup.dto';

const OPTIONS = { whitelist: true, forbidNonWhitelisted: true };
const failed = async (cls: any, body: object) =>
  (await validate(plainToInstance(cls, body), OPTIONS)).map((e) => e.property);

describe('auth DTOs reject non-string passwords as a 400, never a crash', () => {
  it.each([12345678, true, { $gt: '' }, ['Str0ng-pass']])(
    'password %p',
    async (password) => {
      expect(
        await failed(ResetPasswordDto, { otpId: 'x', password }),
      ).toContain('password');
      expect(
        await failed(SignupDto, {
          email: 'a@example.test',
          firstName: 'A',
          lastName: 'B',
          password,
        }),
      ).toContain('password');
      expect(
        await failed(SigninDto, { email: 'a@example.test', password }),
      ).toContain('password');
    },
  );

  it('still trims a string password and accepts it', async () => {
    const dto = plainToInstance(ResetPasswordDto, {
      otpId: 'x',
      password: '  Str0ng-pass  ',
    });
    expect(dto.password).toBe('Str0ng-pass');
    expect(await validate(dto, OPTIONS)).toHaveLength(0);
  });
});
