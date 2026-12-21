import { IsString, Length } from 'class-validator';

export class ResetPasswordDto {
  @IsString()
  @Length(12, 200, { message: 'password minimal 12 karakter' })
  newPassword: string;
}
