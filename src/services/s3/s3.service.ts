import { Injectable, Logger } from '@nestjs/common';
import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class S3Service {
  private readonly logger = new Logger(S3Service.name);
  private readonly client: S3Client;
  private readonly region: string;
  private readonly endpoint?: string;
  private readonly forcePathStyle: boolean;
  private readonly kmsKeyId?: string;

  constructor(private configService: ConfigService) {
    this.region = this.configService.get<string>('AWS_REGION') || 'us-east-1';
    this.endpoint = this.configService.get<string>('S3_ENDPOINT');
    this.forcePathStyle =
      this.configService.get<string>('S3_FORCE_PATH_STYLE') === 'true';
    this.kmsKeyId = this.configService.get<string>('S3_KMS_KEY_ID');

    const clientConfig: any = {
      region: this.region,
      credentials: {
        accessKeyId: this.configService.get<string>('AWS_ACCESS_KEY_ID') || '',
        secretAccessKey:
          this.configService.get<string>('AWS_SECRET_ACCESS_KEY') || '',
      },
    };

    if (this.endpoint) {
      clientConfig.endpoint = this.endpoint;
      clientConfig.forcePathStyle = this.forcePathStyle;
    }

    this.client = new S3Client(clientConfig);
  }

  async uploadPrivate(params: {
    bucket: string;
    key: string;
    body: Buffer;
    contentType: string;
    metadata?: Record<string, string>;
  }): Promise<{ key: string; etag: string }> {
    const { bucket, key, body, contentType, metadata = {} } = params;

    const serverSideEncryption = this.kmsKeyId ? 'aws:kms' : 'AES256';
    const sseKmsKeyId = this.kmsKeyId;

    const command = new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
      Metadata: metadata,
      ServerSideEncryption: serverSideEncryption,
      SSEKMSKeyId: sseKmsKeyId,
    });

    const response = await this.client.send(command);

    this.logger.log(
      `Uploaded to S3: bucket=${bucket}, key=${key}, size=${body.length} bytes, etag=${response.ETag}`,
    );

    return { key, etag: response.ETag || '' };
  }

  async deleteObject(bucket: string, key: string): Promise<void> {
    const command = new DeleteObjectCommand({
      Bucket: bucket,
      Key: key,
    });

    await this.client.send(command);

    this.logger.log(`Deleted from S3: bucket=${bucket}, key=${key}`);
  }

  async getPresignedGetUrl(
    bucket: string,
    key: string,
    expiresInSeconds: number,
  ): Promise<string> {
    const command = new GetObjectCommand({
      Bucket: bucket,
      Key: key,
    });

    const url = await getSignedUrl(this.client, command, {
      expiresIn: expiresInSeconds,
    });

    return url;
  }

  async headObject(
    bucket: string,
    key: string,
  ): Promise<{ exists: boolean; size?: number; contentType?: string }> {
    try {
      const command = new HeadObjectCommand({
        Bucket: bucket,
        Key: key,
      });

      const response = await this.client.send(command);

      return {
        exists: true,
        size: response.ContentLength,
        contentType: response.ContentType,
      };
    } catch (error: any) {
      if (
        error.name === 'NotFound' ||
        error.$metadata?.httpStatusCode === 404
      ) {
        return { exists: false };
      }
      throw error;
    }
  }
}
