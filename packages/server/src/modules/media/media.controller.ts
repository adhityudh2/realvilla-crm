import {
  BadRequestException,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { InjectRepository } from '@nestjs/typeorm';
import { canDoAny } from '@realvilla/shared';
import type { Response } from 'express';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Repository } from 'typeorm';
import { Auth, AuthState } from '../../common/request-context';
import { env } from '../../config/env';
import { MediaFile } from '../../entities';

const IMAGE_TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const MAX_BYTES = 25 * 1024 * 1024;

interface Upload {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

/** Checks the file's first bytes, so a renamed file cannot pass as a photo. */
const sniff = (b: Buffer): string | null => {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length > 12 && b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  return null;
};

@Injectable()
export class MediaService {
  constructor(@InjectRepository(MediaFile) private readonly files: Repository<MediaFile>) {}

  async saveImage(file: Upload, userId: string) {
    const type = sniff(file.buffer);
    if (!type || !IMAGE_TYPES[type]) {
      throw new BadRequestException({ code: 'BAD_FILE', message: 'Upload a JPG, PNG or WebP photo.' });
    }
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const existing = await this.files.findOne({ where: { sha256 } });
    if (existing) return existing;
    const dir = join('photos', sha256.slice(0, 2));
    const path = join(dir, `${sha256}.${IMAGE_TYPES[type]}`);
    await mkdir(join(env.STORAGE_DIR, dir), { recursive: true });
    await writeFile(join(env.STORAGE_DIR, path), file.buffer);
    const name = file.originalname.replace(/[^\w.\- ]+/g, '_').slice(0, 120) || `photo.${IMAGE_TYPES[type]}`;
    return this.files.save(this.files.create({ sha256, fileName: name, mimeType: type, size: file.size, path, uploadedById: userId }));
  }

  async find(id: string) {
    const f = await this.files.findOne({ where: { id } });
    if (!f) throw new NotFoundException({ code: 'NOT_FOUND', message: 'File not found.' });
    return f;
  }
}

@Controller('media')
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @Post('images')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_BYTES, files: 1 } }))
  async upload(@Auth() auth: AuthState, @UploadedFile() file: Upload | undefined) {
    if (!canDoAny(auth.access, 'property', 'edit') && !canDoAny(auth.access, 'property', 'create')) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Your role cannot add photos.' });
    }
    if (!file) throw new BadRequestException({ code: 'BAD_FILE', message: 'No file received.' });
    const saved = await this.media.saveImage(file, auth.user.id);
    return { id: saved.id, fileName: saved.fileName, sanityAssetId: saved.sanityAssetId };
  }

  /** Photos are served only to signed-in users; files never sit at a public address. */
  @Get(':id')
  async get(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const f = await this.media.find(id);
    res.setHeader('Content-Type', f.mimeType);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(resolve(env.STORAGE_DIR, f.path));
  }
}
