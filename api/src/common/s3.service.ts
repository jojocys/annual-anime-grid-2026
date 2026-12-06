import { Inject, Injectable } from '@nestjs/common';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'crypto';

@Injectable()
export class S3Service {
  client: S3Client;
  bucket: string;
  publicBase: string;

  constructor(@Inject('CONFIG') private readonly cfg: Record<string, string>) {
    this.client = new S3Client({
      endpoint: cfg.S3_ENDPOINT,
      region: cfg.S3_REGION,
      credentials: { accessKeyId: cfg.S3_ACCESS_KEY, secretAccessKey: cfg.S3_SECRET_KEY },
      forcePathStyle: true,
    });
    this.bucket = cfg.S3_BUCKET;
    this.publicBase = cfg.S3_PUBLIC_BASE;
  }

  /** Returns a presigned PUT URL for direct browser upload. */
  async presignUpload(prefix: string, contentType: string, ttl = 300) {
    const key = `${prefix}/${randomUUID()}`;
    const url = await getSignedUrl(
      this.client,
      new PutObjectCommand({ Bucket: this.bucket, Key: key, ContentType: contentType }),
      { expiresIn: ttl },
    );
    return { url, key, public_url: `${this.publicBase}/${key}` };
  }

  async presignDownload(key: string, ttl = 300) {
    return getSignedUrl(this.client, new GetObjectCommand({ Bucket: this.bucket, Key: key }), { expiresIn: ttl });
  }

  async delete(key: string) {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}
