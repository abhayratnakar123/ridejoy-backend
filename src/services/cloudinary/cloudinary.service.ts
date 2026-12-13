import { Injectable, Logger } from '@nestjs/common';
import { v2 as cloudinary } from 'cloudinary';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class CloudinaryService {
  private readonly logger = new Logger(CloudinaryService.name);

  constructor(private configService: ConfigService) {
    cloudinary.config({
      cloud_name: this.configService.get<string>('CLOUDINARY_CLOUD_NAME'),
      api_key: this.configService.get<string>('CLOUDINARY_API_KEY'),
      api_secret: this.configService.get<string>('CLOUDINARY_API_SECRET'),
    });
  }

  async uploadImage(
    fileBuffer: Buffer,
    folder: string = 'ridejoy/forms',
    options?: {
      transformation?: string;
      resourceType?: 'image' | 'video' | 'raw' | 'auto';
      allowedFormats?: string[];
    },
  ): Promise<{
    url: string;
    publicId: string;
    secureUrl: string;
    width?: number;
    height?: number;
    format: string;
    bytes: number;
  }> {
    const uploadOptions: any = {
      folder,
      resource_type: options?.resourceType || 'auto',
      quality: 'auto:best',
    };

    if (options?.transformation) {
      uploadOptions.transformation = options.transformation;
    }

    const upload = new Promise<any>((resolve, reject) => {
      cloudinary.uploader
        .upload_chunked_stream(uploadOptions, (error, result) => {
          if (error) {
            this.logger.error(`Cloudinary upload error: ${error.message}`);
            return reject(error);
          }
          if (!result) {
            return reject(new Error('Upload failed - no result returned'));
          }
          resolve(result);
        })
        .end(fileBuffer);
    });

    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Cloudinary upload timed out after 25s')), 25000),
    );

    const result = await Promise.race([upload, timeout]);

    this.logger.log(
      `Uploaded to Cloudinary: publicId=${result.public_id}, url=${result.secure_url}, size=${result.bytes} bytes`,
    );

    return {
      url: result.url,
      publicId: result.public_id,
      secureUrl: result.secure_url,
      width: result.width,
      height: result.height,
      format: result.format,
      bytes: result.bytes,
    };
  }

  async uploadMultipleImages(
    files: Buffer[],
    folder: string = 'ridejoy/forms',
    options?: {
      transformation?: string;
      resourceType?: 'image' | 'video' | 'raw' | 'auto';
      allowedFormats?: string[];
    },
  ): Promise<
    Array<{
      url: string;
      publicId: string;
      secureUrl: string;
      width?: number;
      height?: number;
      format: string;
      bytes: number;
    }>
  > {
    const uploadPromises = files.map((file) =>
      this.uploadImage(file, folder, options),
    );

    return Promise.all(uploadPromises);
  }

  async deleteImage(publicId: string): Promise<void> {
    return new Promise((resolve, reject) => {
      cloudinary.uploader.destroy(publicId, (error, result) => {
        if (error) {
          this.logger.error(`Cloudinary delete error: ${error.message}`);
          return reject(error);
        }

        this.logger.log(`Deleted from Cloudinary: publicId=${publicId}`);
        resolve();
      });
    });
  }

  async deleteMultipleImages(publicIds: string[]): Promise<void> {
    const deletePromises = publicIds.map((publicId) =>
      this.deleteImage(publicId),
    );

    await Promise.all(deletePromises);
  }

  async getImageInfo(publicId: string): Promise<any> {
    return new Promise((resolve, reject) => {
      cloudinary.api.resource(publicId, (error, result) => {
        if (error) {
          this.logger.error(`Cloudinary fetch error: ${error.message}`);
          return reject(error);
        }

        resolve(result);
      });
    });
  }

  getOptimizedUrl(
    publicId: string,
    options?: {
      width?: number;
      height?: number;
      quality?: number;
      format?: string;
    },
  ): string {
    const transformations: string[] = [];

    if (options?.width) transformations.push(`w_${options.width}`);
    if (options?.height) transformations.push(`h_${options.height}`);
    if (options?.quality) transformations.push(`q_${options.quality}`);
    if (options?.format) transformations.push(`f_${options.format}`);

    const transformationString =
      transformations.length > 0 ? transformations.join(',') : undefined;

    return cloudinary.url(publicId, {
      transformation: transformationString,
      secure: true,
    });
  }
}
