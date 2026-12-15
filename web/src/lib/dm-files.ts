// 私聊图片文件清理：删除图片消息记录时，同步清掉媒体目录里的文件
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { MEDIA_DIR } from '@/lib/ai';

const DM_DIR = path.join(MEDIA_DIR, 'dm');

/** 只删「纯文件名」的文件，且始终落在 dm 目录内，防止异常的 content 指向别处 */
export async function removeDmImages(filenames: string[]): Promise<void> {
  for (const name of filenames) {
    if (!/^[a-z0-9_-]+\.[a-z0-9]{2,5}$/i.test(name)) continue;
    await fs.rm(path.join(DM_DIR, name), { force: true }).catch(() => {});
  }
}
