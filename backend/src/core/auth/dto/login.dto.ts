import { Transform } from 'class-transformer';
import { IsString, Length } from 'class-validator';

export class LoginDto {
  /** Username atau email. */
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'username wajib berupa teks' })
  @Length(3, 100, { message: 'username harus 3-100 karakter' })
  username: string;

  @IsString({ message: 'password wajib berupa teks' })
  @Length(1, 200, { message: 'password harus 1-200 karakter' })
  password: string;
}
