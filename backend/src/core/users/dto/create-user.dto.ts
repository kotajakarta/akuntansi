import { Transform } from 'class-transformer';
import { ArrayMinSize, ArrayUnique, IsArray, IsEmail, IsEnum, IsString, Length, Matches, MaxLength } from 'class-validator';
import { Role } from '../../../generated/prisma/enums';

const trim = ({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim() : value);
const trimLower = ({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim().toLowerCase() : value);

export class CreateUserDto {
  @Transform(trimLower)
  @IsString()
  @Length(3, 50)
  @Matches(/^[a-z0-9._-]+$/, { message: 'username hanya boleh huruf kecil, angka, titik, garis bawah, atau strip' })
  username: string;

  @Transform(trimLower)
  @IsEmail({}, { message: 'email tidak valid' })
  @MaxLength(150)
  email: string;

  @Transform(trim)
  @IsString()
  @Length(1, 150)
  fullName: string;

  @IsString()
  @Length(12, 200, { message: 'password minimal 12 karakter' })
  password: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsEnum(Role, { each: true, message: 'role tidak dikenal' })
  roles: Role[];
}
