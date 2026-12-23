import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';

// Request bodies of the local-only /dev/* routes. The handlers keep their own
// "userId required" checks; these classes make sure that whatever is sent has
// the right type (a string id, never an object that Prisma would read as a
// filter) and a bounded size.

export class SeedUserDto {
  @IsOptional()
  @IsString()
  @MaxLength(254)
  email?: string;
}

export class DevUserDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  userId?: string;
}

export class DevSpeedDto extends DevUserDto {
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  speed?: number;
}

export class DevAttachDto extends DevUserDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  sessionId?: string;
}

export class SeedHoldingDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  ticker!: string;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  quantity!: number;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  institutionValue!: number;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  costBasis?: number;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  closePrice?: number;
}

export class SeedPortfolioDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  userId!: string;

  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => SeedHoldingDto)
  holdings!: SeedHoldingDto[];
}
