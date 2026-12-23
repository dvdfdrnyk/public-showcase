import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

/**
 * Login request body (Plan 10-04). class-validator constraints; the global
 * ValidationPipe (main.ts, whitelist+transform) strips unknown keys and maps a
 * malformed body to 422. A missing/empty field never reaches AuthService.
 */
export class LoginDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  // bcrypt reads at most 72 bytes; the cap keeps an oversized body from reaching it.
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  password!: string;
}
