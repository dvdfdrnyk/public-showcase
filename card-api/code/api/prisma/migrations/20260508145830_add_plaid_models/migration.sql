-- CreateTable
CREATE TABLE "plaid_items" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "item_id" TEXT NOT NULL,
    "institution_id" TEXT,
    "institution_name" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "error_code" TEXT,
    "last_refresh_error" TEXT,
    "linked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_refreshed_at" TIMESTAMP(3),

    CONSTRAINT "plaid_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "securities" (
    "id" TEXT NOT NULL,
    "plaid_security_id" TEXT NOT NULL,
    "ticker_symbol" TEXT,
    "cusip" TEXT,
    "isin" TEXT,
    "name" TEXT,
    "type" TEXT,
    "close_price" DECIMAL(20,8),
    "close_price_as_of" TIMESTAMP(3),
    "iso_currency_code" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "securities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "portfolio_holdings" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "plaid_item_id" TEXT NOT NULL,
    "plaid_account_id" TEXT NOT NULL,
    "security_id" TEXT NOT NULL,
    "quantity" DECIMAL(20,8) NOT NULL,
    "institution_value" DECIMAL(20,4),
    "institution_price" DECIMAL(20,8),
    "cost_basis" DECIMAL(20,4),
    "vested_quantity" DECIMAL(20,8),
    "iso_currency_code" TEXT,
    "price_as_of" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "portfolio_holdings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plaid_acats_auth" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "plaid_item_id" TEXT NOT NULL,
    "plaid_account_id" TEXT NOT NULL,
    "account_number_cipher" TEXT NOT NULL,
    "dtc_numbers" TEXT[],
    "holder_name" TEXT,
    "data_source" TEXT,
    "collected_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plaid_acats_auth_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "plaid_items_item_id_key" ON "plaid_items"("item_id");

-- CreateIndex
CREATE INDEX "plaid_items_user_id_idx" ON "plaid_items"("user_id");

-- CreateIndex
CREATE INDEX "plaid_items_status_idx" ON "plaid_items"("status");

-- CreateIndex
CREATE UNIQUE INDEX "securities_plaid_security_id_key" ON "securities"("plaid_security_id");

-- CreateIndex
CREATE INDEX "securities_ticker_symbol_idx" ON "securities"("ticker_symbol");

-- CreateIndex
CREATE INDEX "portfolio_holdings_user_id_idx" ON "portfolio_holdings"("user_id");

-- CreateIndex
CREATE INDEX "portfolio_holdings_plaid_item_id_idx" ON "portfolio_holdings"("plaid_item_id");

-- CreateIndex
CREATE INDEX "portfolio_holdings_security_id_idx" ON "portfolio_holdings"("security_id");

-- CreateIndex
CREATE UNIQUE INDEX "plaid_acats_auth_plaid_item_id_key" ON "plaid_acats_auth"("plaid_item_id");

-- CreateIndex
CREATE INDEX "plaid_acats_auth_user_id_idx" ON "plaid_acats_auth"("user_id");

-- AddForeignKey
ALTER TABLE "plaid_items" ADD CONSTRAINT "plaid_items_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portfolio_holdings" ADD CONSTRAINT "portfolio_holdings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portfolio_holdings" ADD CONSTRAINT "portfolio_holdings_plaid_item_id_fkey" FOREIGN KEY ("plaid_item_id") REFERENCES "plaid_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portfolio_holdings" ADD CONSTRAINT "portfolio_holdings_security_id_fkey" FOREIGN KEY ("security_id") REFERENCES "securities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plaid_acats_auth" ADD CONSTRAINT "plaid_acats_auth_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plaid_acats_auth" ADD CONSTRAINT "plaid_acats_auth_plaid_item_id_fkey" FOREIGN KEY ("plaid_item_id") REFERENCES "plaid_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;
