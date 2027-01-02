// The road maps of the areas, compressed. In GridFS, because one document may have 16 MB at most, and because the disk of
// a rented server is empty again after a restart.

import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { GridFSBucket, ObjectId } from 'mongodb';

const BUCKET = 'areaGraphs'; // the collections areaGraphs.files and areaGraphs.chunks

export function createAreaGraphRepository(db) {
  const bucket = new GridFSBucket(db, { bucketName: BUCKET });
  return {
    /** @returns {Promise<string>}  the id of the file */
    save(areaId, file) {
      return new Promise((resolve, reject) => {
        const stream = bucket.openUploadStream(areaId, { metadata: { areaId } });
        stream.once('error', reject).once('finish', () => resolve(String(stream.id)));
        stream.end(file);
      });
    },
    /** Still compressed. */
    async loadFile(fileId) {
      const parts = [];
      for await (const part of bucket.openDownloadStream(new ObjectId(fileId))) parts.push(part);
      return Buffer.concat(parts);
    },
    async load(fileId) {
      return JSON.parse((await promisify(gunzip)(await this.loadFile(fileId))).toString('utf8'));
    },
    /** Only for a map that a newer one has replaced. */
    remove: (fileId) => bucket.delete(new ObjectId(fileId)),
  };
}
