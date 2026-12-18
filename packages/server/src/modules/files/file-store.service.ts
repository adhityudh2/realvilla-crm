import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { env } from '../../config/env';
import { StoredBlob } from '../../entities';

/**
 * Where uploaded files (photos, documents, lead attachments, marketing exports) live.
 *
 * "fs" keeps them in STORAGE_DIR, fine for a server with a disk. "db" keeps them in Postgres, for serverless
 * hosts where the disk is wiped between requests (Vercel's /tmp), so a file saved once stays readable from
 * every instance. Reading looks in both places, so moving from one to the other loses nothing.
 */
@Injectable()
export class FileStore {
  private readonly log = new Logger('Files');
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  get driver(): 'fs' | 'db' {
    return env.STORAGE_DRIVER ?? (process.env.VERCEL ? 'db' : 'fs');
  }

  private abs(path: string) {
    const root = resolve(env.STORAGE_DIR);
    const full = resolve(root, path);
    if (!full.startsWith(root)) throw new NotFoundException({ code: 'FILE_GONE', message: 'This file is no longer available.' });
    return full;
  }

  async write(path: string, data: Buffer) {
    const key = path.replace(/\\/g, '/');
    if (this.driver === 'db') {
      await this.db
        .createQueryBuilder()
        .insert()
        .into(StoredBlob)
        .values({ path: key, data, size: data.length })
        .orIgnore()
        .execute();
      return;
    }
    const full = this.abs(key);
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, data);
  }

  async exists(path: string) {
    try {
      await this.read(path);
      return true;
    } catch {
      return false;
    }
  }

  /** The file's bytes, or a 404 with code FILE_GONE that the app shows as "this file is no longer available". */
  async read(path: string): Promise<Buffer> {
    const key = path.replace(/\\/g, '/');
    const fromDb = async () => {
      const row = await this.db.getRepository(StoredBlob).findOne({ where: { path: key } });
      return row ? Buffer.from(row.data) : null;
    };
    if (this.driver === 'db') {
      const b = await fromDb();
      if (b) return b;
    }
    try {
      return await readFile(this.abs(key));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
    if (this.driver === 'fs') {
      const b = await fromDb();
      if (b) return b;
    }
    this.log.warn(`Missing file ${key}`);
    throw new NotFoundException({ code: 'FILE_GONE', message: 'This file is no longer available. Upload it again.' });
  }
}
