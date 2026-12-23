import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { promises as fs } from 'fs';
import { dirname, resolve } from 'path';
import { encrypt, decrypt } from '../crypto/aes-gcm';

interface SecretBlob {
  // map of `${userId}:${itemId}` -> encrypted access_token
  tokens: Record<string, string>;
}

/**
 * Local stand-in for the AWS Secrets Manager pattern in Phase 4 D-03.
 *
 * Persists Plaid access_tokens to a gitignored encrypted JSON file. The public
 * surface (getAccessToken / putAccessToken / invalidate) matches the planned
 * AWS variant so the only swap when we move to AWS is the implementation body.
 *
 * Encryption: AES-256-GCM with key from LOCAL_SECRET_ENCRYPTION_KEY env.
 * Storage path: LOCAL_SECRET_STORE_PATH (default `.plaid-secrets.json`).
 */
@Injectable()
export class PlaidSecretsService {
  private readonly logger = new Logger(PlaidSecretsService.name);
  private readonly cache = new Map<string, { token: string; cachedAt: number }>();
  private readonly TTL_MS = 60 * 60 * 1000;
  private readonly storePath: string;
  private readonly encKey: string;

  constructor(config: ConfigService) {
    const key = config.get<string>('LOCAL_SECRET_ENCRYPTION_KEY');
    if (!key) {
      throw new Error('LOCAL_SECRET_ENCRYPTION_KEY missing — generate with `openssl rand -hex 32`');
    }
    this.encKey = key;
    this.storePath = resolve(
      process.cwd(),
      config.get<string>('LOCAL_SECRET_STORE_PATH') ?? '.plaid-secrets.json',
    );
  }

  async getAccessToken(userId: string, itemId: string): Promise<string> {
    const key = `${userId}:${itemId}`;
    const cached = this.cache.get(key);
    if (cached && Date.now() - cached.cachedAt < this.TTL_MS) return cached.token;

    const blob = await this.read();
    const cipher = blob.tokens[key];
    if (!cipher) {
      throw new Error(`no access_token for user=${userId} item=${itemId}`);
    }
    const token = decrypt(cipher, this.encKey);
    this.cache.set(key, { token, cachedAt: Date.now() });
    return token;
  }

  async putAccessToken(userId: string, itemId: string, accessToken: string): Promise<void> {
    const key = `${userId}:${itemId}`;
    const blob = await this.read();
    blob.tokens[key] = encrypt(accessToken, this.encKey);
    await this.write(blob);
    this.cache.set(key, { token: accessToken, cachedAt: Date.now() });
  }

  async invalidate(userId: string, itemId: string): Promise<void> {
    const key = `${userId}:${itemId}`;
    this.cache.delete(key);
    const blob = await this.read();
    delete blob.tokens[key];
    await this.write(blob);
  }

  private async read(): Promise<SecretBlob> {
    try {
      const raw = await fs.readFile(this.storePath, 'utf8');
      return JSON.parse(raw) as SecretBlob;
    } catch (err: any) {
      if (err.code === 'ENOENT') return { tokens: {} };
      throw err;
    }
  }

  private async write(blob: SecretBlob): Promise<void> {
    await fs.mkdir(dirname(this.storePath), { recursive: true });
    await fs.writeFile(this.storePath, JSON.stringify(blob, null, 2), { mode: 0o600 });
  }
}
