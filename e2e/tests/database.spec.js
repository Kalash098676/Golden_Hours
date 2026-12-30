import { expect, test } from '@playwright/test';
import { requireTestDatabase } from '../testDatabase.js';

test('only a database on this computer can be used, because it is emptied first', () => {
  for (const uri of ['mongodb://127.0.0.1:27017', 'mongodb://localhost:27017/']) expect(requireTestDatabase(uri)).toBe(uri);
  for (const uri of [
    'mongodb+srv://user:secret@cluster.example.net/', 'mongodb://db.example.net:27017', 'mongodb://localhost.example.net',
    'mongodb://127.0.0.1,db.example.net:27017', 'mongodb://127.0.0.1@db.example.net', 'mongodb://localhost:27017/?proxyHost=db.example.net',
  ]) expect(() => requireTestDatabase(uri)).toThrow('never uses another computer');
});
