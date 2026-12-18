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
import { DOCUMENT_MAX_BYTES, DOCUMENT_MIME_TYPES, canDoAny } from '@realvilla/shared';
import type { Response } from 'express';
import { createHash } from 'node:crypto';
import { FileStore } from '../files/file-store.service';
import { Repository } from 'typeorm';
import { Auth, AuthState } from '../../common/request-context';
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

const DOCUMENT_TYPES = DOCUMENT_MIME_TYPES;
const HEIC_BRANDS = ['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1'];

/** Works out a document's type from its bytes; Office files also need a matching file name. */
export const sniffDocument = (b: Buffer, name = ''): string | null => {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  if (b.length > 4 && b.subarray(0, 5).toString() === '%PDF-') return 'application/pdf';
  if (b.length > 12 && b.subarray(4, 8).toString() === 'ftyp' && HEIC_BRANDS.includes(b.subarray(8, 12).toString())) return 'image/heic';
  if (b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) {
    // Word and Excel files are zip files; their entry names show which one it is.
    if (ext === 'docx' && b.includes('word/')) return DOCX;
    if (ext === 'xlsx' && b.includes('xl/')) return XLSX;
    return null;
  }
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))) {
    if (ext === 'doc') return 'application/msword';
    if (ext === 'xls') return 'application/vnd.ms-excel';
    return null;
  }
  return sniff(b);
};
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export const isDocumentPath = (path: string) => /^(documents|whatsapp)[/\\]/.test(path);

@Injectable()
export class MediaService {
  constructor(
    @InjectRepository(MediaFile) private readonly files: Repository<MediaFile>,
    private readonly store: FileStore,
  ) {}

  /** A stored file's bytes; a 404 FILE_GONE when it is no longer there. */
  read(f: { path: string }) {
    return this.store.read(f.path);
  }

  /** Same file uploaded again: keep the row, and put the bytes back if they went missing. */
  private async reuse(existing: MediaFile, buffer: Buffer) {
    if (!(await this.store.exists(existing.path))) await this.store.write(existing.path, buffer);
    return existing;
  }

  async saveImage(file: Upload, userId: string) {
    const type = sniff(file.buffer);
    if (!type || !IMAGE_TYPES[type]) {
      throw new BadRequestException({ code: 'BAD_FILE', message: 'Upload a JPG, PNG or WebP photo.' });
    }
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const existing = await this.files.findOne({ where: { sha256 } });
    if (existing) return this.reuse(existing, file.buffer);
    const path = `photos/${sha256.slice(0, 2)}/${sha256}.${IMAGE_TYPES[type]}`;
    await this.store.write(path, file.buffer);
    const name = file.originalname.replace(/[^\w.\- ]+/g, '_').slice(0, 120) || `photo.${IMAGE_TYPES[type]}`;
    return this.files.save(this.files.create({ sha256, fileName: name, mimeType: type, size: file.size, path, uploadedById: userId }));
  }

  /**
   * Stores a document: PDF, Word, Excel, JPG, PNG, WebP or HEIC up to 25 MB.
   * Served only through the record it belongs to, never at /media/:id.
   */
  async saveDocument(buffer: Buffer, originalName: string, uploadedById: string | null) {
    if (buffer.length > DOCUMENT_MAX_BYTES) throw new BadRequestException({ code: 'BAD_FILE', message: 'Documents can be up to 25 MB.' });
    const type = sniffDocument(buffer, originalName);
    if (!type) throw new BadRequestException({ code: 'BAD_FILE', message: 'Send a PDF, Word, Excel, JPG, PNG or HEIC file.' });
    const sha256 = createHash('sha256').update(buffer).digest('hex');
    const ext = DOCUMENT_TYPES[type];
    const path = `documents/${sha256.slice(0, 2)}/${sha256}.${ext}`;
    await this.store.write(path, buffer);
    const name = originalName.replace(/[^\w.\- ]+/g, '_').slice(0, 120) || `document.${ext}`;
    return this.files.save(this.files.create({ sha256, fileName: name, mimeType: type, size: buffer.length, path, uploadedById }));
  }

  /**
   * Keeps a photo, voice note, video or file someone sent on WhatsApp, up to 25 MB. Served only through the
   * conversation it belongs to, never at /media/:id.
   */
  async saveChatFile(buffer: Buffer, mimeType: string, originalName: string) {
    if (buffer.length > DOCUMENT_MAX_BYTES) throw new BadRequestException({ code: 'BAD_FILE', message: 'Files can be up to 25 MB.' });
    const mime = /^[\w.+-]+\/[\w.+-]+$/.test(mimeType) ? mimeType.toLowerCase() : 'application/octet-stream';
    const sha256 = createHash('sha256').update(buffer).digest('hex');
    const ext = (mime.split('/')[1] ?? 'bin').replace(/[^a-z0-9]/g, '').slice(0, 8) || 'bin';
    const path = `whatsapp/${sha256.slice(0, 2)}/${sha256}.${ext}`;
    await this.store.write(path, buffer);
    const name = originalName.replace(/[^\w.\- ]+/g, '_').slice(0, 120) || `file.${ext}`;
    return this.files.save(this.files.create({ sha256, fileName: name, mimeType: mime, size: buffer.length, path, uploadedById: null }));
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
    // Documents (IDs, receipts, offers) are served only through the record they belong to.
    if (isDocumentPath(f.path)) throw new NotFoundException({ code: 'NOT_FOUND', message: 'File not found.' });
    const data = await this.media.read(f);
    res.setHeader('Content-Type', f.mimeType);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(data);
  }
}
