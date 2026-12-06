import { Inject, Injectable } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';

const ALGO = 'aes-256-gcm';

@Injectable()
export class EncryptionService {
  private key: Buffer;

  constructor(@Inject('CONFIG') cfg: Record<string, string>) {
    const hex = cfg.ENC_KEY_HEX;
    if (!hex || hex.length !== 64) {
      // 32 bytes = 64 hex chars
      throw new Error('ENC_KEY_HEX must be 64 hex chars (32 bytes)');
    }
    this.key = Buffer.from(hex, 'hex');
  }

  /** Encrypts a UTF-8 plaintext, returns { ciphertext, iv, tag } as Buffers. */
  encrypt(plaintext: string): { ciphertext: Buffer; iv: Buffer; tag: Buffer } {
    const iv = randomBytes(12);
    const cipher = createCipheriv(ALGO, this.key, iv);
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return { ciphertext, iv, tag };
  }

  decrypt(ciphertext: Buffer, iv: Buffer, tag: Buffer): string {
    const decipher = createDecipheriv(ALGO, this.key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  }

  /** sha256(value + pepper) — for IP/device fingerprint hashing (anti-abuse). */
  hash(value: string, pepper = ''): string {
    return createHash('sha256').update(value + pepper).digest('hex');
  }
}
