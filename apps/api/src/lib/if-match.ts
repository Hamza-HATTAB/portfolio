import { BadRequestException, HttpException } from '@nestjs/common';

export function requireVersion(header?: string, entity = 'revision') {
  if (!header) throw new HttpException('If-Match is required', 428);
  const match = /^(?:"([1-9]\d{0,9})"|([1-9]\d{0,9}))$/.exec(header);
  const version = Number(match?.[1] ?? match?.[2]);
  if (!match || version > 2_147_483_647) {
    throw new BadRequestException(`If-Match must contain a single strong ${entity} version`);
  }
  return version;
}
