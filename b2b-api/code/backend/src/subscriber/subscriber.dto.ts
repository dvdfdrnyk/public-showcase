// Request bodies for the dashboard routes (/subscriber/*).
//
// Each body is a class so the global ValidationPipe checks it: an unknown env or
// tier, or a value of the wrong type, gets 422 before the handler runs, and
// fields the route doesn't define are stripped (whitelist). The account is never
// read from a body: it comes from the signed session.

import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  Length,
} from 'class-validator';
import type { KeyEnv, Tier } from '../auth/api-key.decorator';

const TIERS: Tier[] = ['base', 'standard', 'full'];
const ENVS: KeyEnv[] = ['sandbox', 'live'];

/** POST /subscriber/keys */
export class GenerateKeyDto {
  @IsOptional()
  @IsIn(ENVS)
  env?: KeyEnv;

  @IsOptional()
  @IsIn(TIERS)
  outputTier?: Tier;

  @IsOptional()
  @IsIn(TIERS)
  rateTier?: Tier;
}

/** PUT /subscriber/tier */
export class SetTierDto {
  @IsIn(TIERS)
  tier!: Tier;
}

/** POST /subscriber/keys/active-set */
export class ActiveSetDto {
  @IsString()
  @Length(1, 64)
  promote!: string;
}

/** POST /subscriber/access-groups */
export class CreateAccessGroupDto {
  @IsString()
  @Length(1, 100)
  name!: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @Length(1, 64, { each: true })
  keyIds?: string[];
}
