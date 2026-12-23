-- AlterTable
ALTER TABLE "securities" ADD COLUMN     "cfi_code" TEXT,
ADD COLUMN     "fixed_income" JSONB,
ADD COLUMN     "is_cash_equivalent" BOOLEAN,
ADD COLUMN     "market_identifier_code" TEXT,
ADD COLUMN     "option_contract" JSONB,
ADD COLUMN     "subtype" TEXT;
