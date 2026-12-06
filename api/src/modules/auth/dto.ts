import { IsEmail, IsNotEmpty, IsString, Length, Matches, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';

export class RegisterDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail() email!: string;
  @IsString() @MinLength(8)
  @Matches(/[A-Za-z]/) @Matches(/[0-9]/)
  password!: string;
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @Length(2, 24) nickname!: string;
}

export class LoginDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail() email!: string;
  @IsString() @MinLength(8) password!: string;
}

export class ForgotDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail() email!: string;
}

export class ResetDto {
  @IsString() @IsNotEmpty() token!: string;
  @IsString() @MinLength(8) password!: string;
}
