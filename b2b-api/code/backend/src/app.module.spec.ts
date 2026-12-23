// Wave-0 smoke spec — proves the Jest harness runs in @23-street/b2b-api-backend.
// The AppModule is trivial enough to compile without a live DB: PrismaService
// only connects in onModuleInit, which createTestingModule().compile() does NOT
// invoke (no .init()), so no DATABASE_URL is required here.
import { Test } from '@nestjs/testing';
import { AppModule } from './app.module';

describe('AppModule (Wave-0 smoke)', () => {
  it('compiles the application module', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    expect(moduleRef).toBeDefined();
    await moduleRef.close();
  });
});
