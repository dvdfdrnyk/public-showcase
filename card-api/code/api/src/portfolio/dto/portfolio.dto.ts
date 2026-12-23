import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

/** POST /portfolio/exchange-token: the public token Plaid Link returned. */
export class ExchangeTokenDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(256)
  publicToken!: string;
}

/** POST /portfolio/refresh: one of the caller's own linked items. */
export class RefreshHoldingsDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  itemId!: string;
}
